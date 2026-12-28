"""Local, durable jobs. Only fixed engine names can spawn an isolated child."""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
import queue
import re
import secrets
import subprocess
import sys
import threading
import time

ROOT = Path(__file__).resolve().parents[1]
SHEETS = ("sparrow", "svgnest", "packingsolver", "deepnest-next", "libnest2d", "irregular")
LOADS = ("nest", "box", "boxstacks", "laff", "ebafit", "brkga")
CAPTIONS = {"linear": "一维下料", "sheet": "二维排样", "sheet-compare": "二维六算法对比",
            "load": "三维装载", "load-compare": "三维六算法对比"}
ACTIVE = ("queued", "running")
OUTPUTS = ("entry", "output", "result")
MAX_INPUT = 12 * 1024 * 1024
MAX_OUTPUT = 32 * 1024 * 1024
JOB_ID = re.compile(r"[0-9a-f]{32}")


class JobError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def encode(value):
    return json.dumps(value, allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def write_atomic(path, value):
    data = encode(value)
    temp = path.with_suffix(".tmp")
    if path.is_symlink() or temp.is_symlink() or path.resolve().parent != path.parent:
        raise OSError("无效的任务路径")
    with temp.open("wb") as f:
        f.write(data)
    for i in range(5):
        try:
            os.replace(temp, path)
            return
        except PermissionError:
            if i == 4:
                raise
            time.sleep(0.025)


def read(path, limit=MAX_OUTPUT * 6):
    if path.is_symlink() or path.resolve().parent != path.parent or path.stat().st_size > limit:
        raise OSError("无效的任务文件")
    return json.loads(path.read_bytes())


def integer(n, lo, hi):
    return type(n) is int and lo <= n <= hi


def describe(req):
    # The actual application validators run in every worker before the start barrier.
    if not isinstance(req, dict) or not isinstance(req.get("kind"), str) or req["kind"] not in CAPTIONS:
        raise JobError("未知任务类型。")
    kind = req["kind"]
    title = CAPTIONS[kind]
    if kind.startswith("sheet"):
        doc = req.get("doc")
        seed = req.get("seed")
        if (not isinstance(doc, dict) or not isinstance(doc.get("parts"), list) or
                not isinstance(doc.get("settings"), dict) or not integer(req.get("revision"), 0, 2**53-1)
                or not isinstance(seed, str) or not re.fullmatch(r"[0-9]{1,20}", seed) or int(seed) >= 2**64
                or req.get("threads") is not None and not integer(req["threads"], 1, 128)):
            raise JobError("零件、随机种子或计算参数无效。")
        engine = doc["settings"].get("algorithm") or "sparrow"
        if engine not in SHEETS:
            raise JobError("未知的排样算法。")
        engines = SHEETS if kind == "sheet-compare" else (engine,)
        if not integer(req.get("seconds"), 1, 600):
            raise JobError("排样时限必须是 1 到 600 秒之间的整数。")
        if doc.get("name"):
            title += " · " + str(doc["name"])[:60]
    else:
        if not isinstance(req.get("draft"), dict):
            raise JobError("项目参数不完整。")
        if kind == "load-compare":
            if not isinstance(req.get("initial"), dict) or not integer(req.get("seconds"), 1, 120):
                raise JobError("装载对比时限或初始方案无效。")
            engines = LOADS
        else:
            if kind == "load":
                action = req.get("action")
                if action not in ("run", "local", "repack"):
                    raise JobError("未知的装载操作。")
                if action == "local" and (not isinstance(req.get("plan"), dict) or not integer(req.get("box"), 0, 9999)):
                    raise JobError("请选择需要重排的箱体。")
                if action != "run":
                    title += " · " + ("局部重排" if action == "local" else "全局重排")
            engines = (kind,)
    return title, engines


def complete(row):
    return any(k in row for k in OUTPUTS)


def summary(record):
    return {k: record[k] for k in ("id", "kind", "created", "state", "title", "rev", "seconds")} | {
        "available": sum(complete(row) for row in record["rows"]), "total": len(record["rows"])}


def read_worker(process, index, data, events):
    try:
        process.stdin.write(data + b"\n")
        process.stdin.flush()
        while True:
            raw = process.stdout.readline(MAX_OUTPUT + 1)
            if not raw or len(raw) > MAX_OUTPUT:
                break
            # Some native libraries may also print plain-text information.
            if not raw.startswith(b"{"):
                continue
            try:
                value = json.loads(raw)
            except ValueError:
                continue
            if isinstance(value, dict):
                events.put((index, value))
    except (OSError, ValueError):
        pass
    finally:
        events.put((index, None))


def end_worker(process):
    if process is None:
        return
    try:
        if process.poll() is None:
            process.terminate()
        process.wait(timeout=1)
    except (OSError, subprocess.TimeoutExpired):
        try:
            process.kill()
            process.wait(timeout=1)
        except (OSError, subprocess.TimeoutExpired):
            pass
    for pipe in (process.stdin, process.stdout):
        try:
            pipe.close()
        except (ValueError, OSError):
            pass


class Pool:
    def __init__(self):
        self.directory = ROOT / "jobs"
        if self.directory.is_symlink() or self.directory.resolve().parent != ROOT:
            raise OSError("任务目录必须位于本项目内。")
        self.directory.mkdir(mode=0o700, exist_ok=True)
        lock = self.directory / ".service.lock"
        if lock.is_symlink() or lock.resolve().parent != self.directory:
            raise OSError("任务锁文件无效。")
        self.guard = lock.open("a+b")
        try:
            if os.name == "nt":
                import msvcrt
                self.guard.seek(0)
                msvcrt.locking(self.guard.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.guard.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.guard.close()
            raise OSError("本目录已有本机计算服务。") from None
        self.lock = threading.RLock()
        self.slots = threading.Semaphore(2)
        self.closing = False
        self.live = {}
        self.compress = set()
        self.index = {}
        for path in self.directory.iterdir():
            if not JOB_ID.fullmatch(path.name) or path.is_symlink() or path.resolve().parent != self.directory:
                continue
            try:
                job = read(path / "state.json")
                if job.get("id") != path.name or job["kind"] not in CAPTIONS:
                    continue
                if job["state"] in ACTIVE:
                    job["state"] = "stopped"
                    job["rev"] += 1
                    for row in job["rows"]:
                        if row["state"] in ("starting", "running"):
                            row.update(state="stopped", reason="上次服务已停止。")
                    write_atomic(path / "state.json", job)
                self.index[path.name] = summary(job)
            except (OSError, KeyError, TypeError, ValueError, AttributeError, RecursionError):
                continue

    def submit(self, req):
        title, engines = describe(req)
        if len(encode(req)) > MAX_INPUT:
            raise JobError("单个任务的数据不能超过 12 MB。", 413)
        uid = secrets.token_hex(16)
        record = {
            "id": uid, "kind": req["kind"], "title": title, "state": "queued",
            "created": int(time.time()*1000), "rev": 1,
            "seconds": req["seconds"] if len(engines) > 1 or req["kind"] == "sheet" else None,
            "rows": [dict(engine=n, state="starting", elapsed=0, version=0) for n in engines]}
        cancel = threading.Event()
        thread = threading.Thread(target=self._run, args=(record, req, cancel), daemon=True)
        with self.lock:
            if self.closing or len(self.live) >= 12:
                raise JobError("本机任务队列已满或正在关闭，请稍后重试。", 503)
            folder = self.directory / uid
            folder.mkdir(mode=0o700)
            write_atomic(folder / "request.json", req)
            write_atomic(folder / "state.json", record)
            self.live[uid] = (record, cancel, thread)
            self.index[uid] = summary(record)
            thread.start()
            return {"id": uid}

    def list(self):
        with self.lock:
            return sorted(self.index.values(), key=lambda job: job["created"], reverse=True)

    def _folder(self, uid):
        if not JOB_ID.fullmatch(uid) or uid not in self.index:
            raise JobError("本机任务不存在。", 404)
        path = self.directory / uid
        if path.is_symlink() or path.resolve().parent != self.directory:
            raise JobError("任务目录不可用。", 404)
        return path

    def detail(self, uid, rev, full):
        with self.lock:
            folder = self._folder(uid)
            if not full and str(self.index[uid]["rev"]) == rev:
                return None
            record = self.live[uid][0] if uid in self.live else read(folder / "state.json")
            if full:
                record = dict(record, request=read(folder / "request.json", MAX_INPUT))
            return encode(record)

    def act(self, uid, action):
        with self.lock:
            folder = self._folder(uid)
            if action == "stop":
                if uid in self.live:
                    self.live[uid][1].set()
            elif action == "compress":
                if uid in self.live:
                    record = self.live[uid][0]
                    row = record["rows"][0]
                    if record["kind"] != "sheet" or row["engine"] != "sparrow" or "result" not in row:
                        raise JobError("尚无可压缩的排样方案。", 409)
                    self.compress.add(uid)
            elif action == "delete":
                if uid in self.live:
                    raise JobError("请先停止任务，再删除记录。", 409)
                # Do not remove unknown files or recurse through user directories.
                for name in ("request.json", "state.json", "request.tmp", "state.tmp"):
                    (folder / name).unlink(missing_ok=True)
                try:
                    folder.rmdir()
                except OSError:
                    pass
                del self.index[uid]
            else:
                raise JobError("未知的任务操作。", 404)

    def close(self):
        with self.lock:
            self.closing = True
            entries = list(self.live.values())
            for _, event, _ in entries:
                event.set()
        for _, _, thread in entries:
            thread.join()
        self.guard.close()

    def _run(self, record, req, cancel):
        uid = record["id"]
        path = self.directory / uid / "state.json"
        rows = record["rows"]
        processes = {}
        events = queue.Queue()
        began, saved = None, time.monotonic()
        acquired = False

        def publish(force=False):
            nonlocal saved
            record["rev"] += 1
            self.index[uid] = summary(record)
            if force or time.monotonic() - saved >= 1:
                write_atomic(path, record)
                saved = time.monotonic()

        def duration():
            return 0 if began is None else round(max(0, time.monotonic()-began), 3)

        def finish(row, state, reason=None):
            row.update(state=state, elapsed=duration(), version=row["version"]+1)
            if reason:
                row["reason"] = reason

        try:
            while not cancel.is_set() and not acquired:
                acquired = self.slots.acquire(timeout=0.15)
            if cancel.is_set():
                return
            with self.lock:
                record["state"] = "running"
                publish(True)
            data = encode(req)
            setup = time.monotonic()
            for i, row in enumerate(rows):
                if cancel.is_set():
                    return
                flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
                try:
                    process = subprocess.Popen(
                        [sys.executable, "-I", "-B", "-X", "utf8", str(ROOT / "native" / "run.py"), row["engine"]],
                        cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                        creationflags=flags)
                except OSError:
                    with self.lock:
                        finish(row, "failed", "无法启动该引擎，请重新配置本机环境。")
                        publish()
                    continue
                processes[i] = process
                threading.Thread(target=read_worker, args=(process, i, data, events), daemon=True).start()
            budget = record["seconds"] or 600
            while processes and not cancel.is_set():
                with self.lock:
                    if uid in self.compress and began is not None and 0 in processes:
                        self.compress.discard(uid)
                        try:
                            processes[0].stdin.write(b"compress\n")
                            processes[0].stdin.flush()
                        except OSError:
                            pass
                if began is None:
                    # All six engines prepare their geometry before a common start signal.
                    if time.monotonic() - setup > 45:
                        for i in list(processes):
                            if not rows[i].get("revision"):
                                with self.lock:
                                    finish(rows[i], "failed", "本机引擎准备超时。")
                                    publish()
                                end_worker(processes.pop(i))
                    if all(rows[i].get("revision") for i in processes):
                        began = time.monotonic()
                        with self.lock:
                            record["started"] = int(time.time()*1000)
                            for i, p in processes.items():
                                try:
                                    p.stdin.write(b"go\n")
                                    p.stdin.flush()
                                    rows[i]["state"] = "running"
                                except OSError:
                                    finish(rows[i], "failed", "本机引擎启动中断。")
                            publish()
                elif duration() > budget + 2.5:
                    # Include a short grace period to validate the last candidate.
                    with self.lock:
                        for i in processes:
                            row = rows[i]
                            if row["state"] == "running":
                                finish(row, "limit" if complete(row) else "failed",
                                       "已达时限。" if complete(row) else "时限内未找到可用方案。")
                        publish()
                    break
                try:
                    i, event = events.get(timeout=0.08)
                except queue.Empty:
                    continue
                if i not in processes:
                    continue
                row = rows[i]
                with self.lock:
                    if event is None or event.get("error"):
                        reason = (event or {}).get("error") or "本机引擎意外退出。"
                        finish(row, "limit" if complete(row) else "failed", str(reason)[:280])
                    elif event.get("ready") and began is None:
                        row["revision"] = str(event["revision"])[:100]
                    elif event.get("done"):
                        if complete(row):
                            finish(row, "complete")
                        else:
                            finish(row, "failed", "未得到可用方案。")
                    else:
                        for key in ("phase", "workers", "entry", "output", "result", "progress"):
                            if key in event:
                                row[key] = event[key]
                        row["elapsed"] = duration()
                        row["version"] += 1
                    publish()
                if row["state"] not in ("starting", "running"):
                    end_worker(processes.pop(i))
        except Exception:
            with self.lock:
                for row in rows:
                    if row["state"] in ("starting", "running"):
                        finish(row, "failed", "本机任务中断，请检查目录权限、磁盘空间与引擎配置。")
        finally:
            for process in processes.values():
                end_worker(process)
            if acquired:
                self.slots.release()
            with self.lock:
                for row in rows:
                    if row["state"] in ("starting", "running"):
                        finish(row, "stopped", "已停止。")
                record["state"] = ("stopped" if cancel.is_set() else
                                   "complete" if any(map(complete, rows)) else "failed")
                record["elapsed"] = duration()
                try:
                    publish(True)
                except OSError:
                    self.index.pop(uid, None)
                finally:
                    self.live.pop(uid, None)
                    self.compress.discard(uid)
