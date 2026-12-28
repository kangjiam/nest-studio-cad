"""Single-use native engine process. JSON records only, no filesystem paths in requests."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import os
from pathlib import Path
import queue
import sys
import threading
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))


def dumps(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def send(value):
    sys.stdout.write(dumps(value) + "\n")
    sys.stdout.flush()


def pack(mode, instance, seconds, report):
    from packingsolver import irregular, box, boxstacks, onedimensional
    module = {"box": box, "boxstacks": boxstacks, "irregular": irregular,
              "linear": onedimensional}[mode]
    builder = module.InstanceBuilder()
    builder.read(io.StringIO(instance))
    problem = builder.build()
    options = module.OptimizeParameters()
    options.time_limit = max(0.015, seconds)
    options.verbosity_level = 0
    last = None

    def note(output):
        nonlocal last
        cert = io.StringIO()
        output.solution.write(cert)
        text = cert.getvalue()
        if text and text != last:
            last = text
            report(text)

    options.new_solution_callback = note
    note(module.optimize(problem, options))


class BoxStream:
    """Drain native improvements on the QuickJS owner thread, not the C++ callback."""
    def __init__(self):
        self.pending = None

    def start(self, mode, text, seconds):
        events = self.pending = queue.Queue(maxsize=8)

        def search():
            try:
                pack(mode, text, seconds, events.put)
            except Exception:
                events.put(False)
            finally:
                events.put(None)

        threading.Thread(target=search, daemon=True).start()

    def next(self):
        value = self.pending.get()
        if value is False:
            return dumps({"error": "本机 PackingSolver 无法处理这组箱体参数。"})
        return dumps({"csv": value}) if value is not None else ""


def linear_candidate(data, original):
    """Run the C++ cutting-stock optimizer in addition to the shared heuristic."""
    stocks, parts = data["stocks"], data["parts"]
    trim = data["trimStart"] + data["trimEnd"]
    kerf = data["kerf"]
    demand = sum(p["quantity"] for p in parts)
    ids = [i for i, s in enumerate(stocks) if s["length"] > trim and s["quantity"] != 0]
    if not ids or not demand:
        return original
    maximum = max(stocks[i]["length"] for i in ids) - trim
    if any(p["length"] > maximum or not p["quantity"] for p in parts):
        return original
    # Adding one kerf to each stock and each part accounts for between-piece
    # kerfs; compute the actual last cut separately, including a short end.
    spec = {
        "objective": "variable-sized-bin-packing",
        "bin_types": [{"length": stocks[i]["length"] - trim + kerf,
                       "cost": stocks[i]["length"] if data["goal"] == "length" else 1,
                       "copies": min(demand, stocks[i]["quantity"] or demand)} for i in ids],
        "item_types": [{"length": p["length"] + kerf, "copies": p["quantity"]} for p in parts],
    }

    def score(plan):
        bars = plan["bars"]
        length = sum(stocks[b["stock"]]["length"] for b in bars)
        missing = plan["unplaced"]
        goals = (length, len(bars)) if data["goal"] == "length" else (len(bars), length)
        return (sum(missing), sum(p["length"] * q for p, q in zip(parts, missing)), *goals,
                sum(b["cuts"] for b in bars), sum(b["kerfLoss"] for b in bars),
                -max((b["remainder"] for b in bars), default=0))

    best = original

    def receive(text):
        nonlocal best
        bins = {}
        for row in csv.DictReader(io.StringIO(text)):
            code = int(row["BIN"])
            if row["TYPE"] == "BIN":
                bins[code] = (ids[int(row["ID"])], int(row["COPIES"]), [])
            elif row["TYPE"] == "ITEM":
                bins[code][2].append(int(row["ID"]))
        ans = {"bars": [], "unplaced": [p["quantity"] for p in parts]}
        for index, copies, pattern in bins.values():
            if not 1 <= copies <= demand or not pattern:
                return
            between = kerf * (len(pattern) - 1)
            rest = stocks[index]["length"] - trim - between
            for i in pattern:
                ans["unplaced"][i] -= copies
                if ans["unplaced"][i] < 0:
                    return
                rest -= parts[i]["length"]
            if rest < 0:
                return
            final = min(kerf, rest)
            ans["bars"].extend({"stock": index, "pieces": pattern, "cuts": len(pattern) - int(rest == 0),
                                "kerfLoss": between + final, "remainder": rest - final} for _ in range(copies))
        if score(ans) < score(best):
            best = ans

    try:
        pack("linear", dumps(spec), 0.6, receive)
    except (ValueError, KeyError, IndexError, RuntimeError, OverflowError):
        return original
    return best


def run_sparrow(job, threads, accept, preset):
    import spyrrow
    s = job["settings"]
    items = []
    for i, p in enumerate(job["parts"]):
        r = p["rotations"]
        angles = None if r["kind"] == "continuous" else r["degrees"]
        items.append(spyrrow.Item(str(i), [tuple(v) for v in p["outer"]], p["quantity"], angles))
    problem = spyrrow.StripPackingInstance("Nest Studio CAD", s["materialWidthMm"], items)
    settings = dict(total_computation_time=s["timeLimitSeconds"], early_termination=False,
                    num_workers=threads, seed=int(job["seed"]), min_items_separation=s["clearanceMm"] or None)
    if preset == "fast":
        settings.update(n_container_samples=24, n_focussed_samples=12)
    def start(instance, config, warm=None):
        progress = spyrrow.ProgressQueue()
        result = []

        def solve():
            try:
                result.append(instance.solve(config, progress=progress, initial_solution=warm))
            except BaseException as error:
                result.append(error)

        thread = threading.Thread(target=solve, daemon=True)
        thread.start()
        return thread, progress, result

    jump = threading.Event()

    def commands():
        try:
            if os.read(sys.stdin.fileno(), 32).strip() == b"compress":
                jump.set()
        except OSError:
            pass

    def deliver(sol):
        counters = [0] * len(items)
        placements = []
        for p in sol.placed_items:
            k = int(p.id)
            x, y = p.translation
            placements.append({"partId": str(k), "copyIndex": counters[k], "xMm": x, "yMm": y,
                               "angleDeg": p.rotation})
            counters[k] += 1
        return accept(dumps({"usedLengthMm": sol.width, "placements": placements}))

    if not job["comparison"]:
        threading.Thread(target=commands, daemon=True).start()
    deadline = time.monotonic() + s["timeLimitSeconds"]
    worker, progress, result = start(problem, spyrrow.StripPackingConfig(**settings))
    current = None
    compressing = False
    feasible = (spyrrow.ReportType.ExplFeas, spyrrow.ReportType.CmprFeas, spyrrow.ReportType.Final)
    phase = ""
    while True:
        worker.join(0.055)
        finished = not worker.is_alive()
        # Coalesce superseded intermediate states while validating a layout.
        updates = [(k, s) for k, s in progress.drain() if k in feasible]
        for kind, solution in updates[-2:]:
            new_phase = "Compression" if compressing or kind == spyrrow.ReportType.CmprFeas else "Exploration"
            if kind != spyrrow.ReportType.Final and new_phase != phase:
                phase = new_phase
                send({"phase": phase, "workers": threads})
            if deliver(solution):
                current = solution
        if not finished and jump.is_set() and current is not None and phase == "Exploration":
            # The native binding has a warm-start API but no in-place phase
            # switch. Only accept results from a new compression pass. Both
            # threads have the original deadline and share this disposable process.
            remaining = math.floor(deadline - time.monotonic())
            if remaining > 0:
                settings.update(exploration_time=0, compression_time=remaining, total_computation_time=None)
                other = spyrrow.StripPackingInstance("Nest Studio CAD", s["materialWidthMm"], items)
                worker, progress, result = start(other, spyrrow.StripPackingConfig(**settings), current)
                compressing, phase = True, "Compression"
                send({"phase": phase, "workers": threads})
                continue
        if finished:
            break
    if not result or isinstance(result[0], BaseException):
        raise ValueError("Sparrow 无法生成排样，请检查幅宽和允许的角度。")
    deliver(result[0])


def run_packing(job, accept):
    # C++ may call back on its own threads. QuickJS stays on the original thread.
    pending = queue.Queue(maxsize=4)
    errors = []

    def report(cert):
        doc = json.loads(cert)
        if not isinstance(doc, dict) or len(doc.get("bins", ())) != 1:
            return
        b = doc["bins"][0]
        compact = {"bins": [{"copies": b["copies"], "items": [
            {k: row.get(k) for k in ("id", "x", "y", "angle", "mirror")} for row in b["items"]]}]}
        pending.put(dumps(compact))

    def solve():
        try:
            pack("irregular", dumps(job["packing"]), job["settings"]["timeLimitSeconds"], report)
        except BaseException as error:
            errors.append(error)
        finally:
            pending.put(None)

    worker = threading.Thread(target=solve, daemon=True)
    worker.start()
    while (item := pending.get()) is not None:
        accept(item)
    worker.join()
    if errors:
        raise errors[0]
def sheet_worker(raw, engine, revision, req, solve):
    from native.engine_env import init_v8
    with init_v8().mini_racer() as js:
        js.set_hard_memory_limit(512 * 1024 * 1024)
        js.eval("globalThis.window=globalThis.self=globalThis;"
                "globalThis.performance={timeOrigin:0,now:Date.now};"
                "globalThis.structuredClone=x=>JSON.parse(JSON.stringify(x));"
                "globalThis.last=null;globalThis.nativeEmit=s=>{last=s};")
        js.eval((HERE / "shared.js").read_text(encoding="utf-8"))
        job = json.loads(js.eval("prepare")(raw.decode("utf-8"), engine, revision))
        send({"ready": True, "revision": revision})
        if sys.stdin.buffer.readline(32) != b"go\n":
            return
        js.eval("begin()")
        deliver = js.eval("s=>{last=null;accept(s);return last}")
        packets = 0

        def send_layout(payload):
            nonlocal packets
            if payload:
                send(json.loads(payload))
                packets += 1

        def accept(text):
            layout = deliver(text)
            send_layout(layout)
            return bool(layout)

        if engine == "sparrow":
            threads = req.get("threads") or min(3, os.cpu_count() or 1)
            run_sparrow(job, threads, accept, req["doc"]["settings"].get("solverPreset"))
        elif engine == "packingsolver":
            run_packing(job, accept)
        elif engine == "irregular":
            for layout in solve(job):
                accept(dumps(layout))
        elif engine == "libnest2d":
            accept(dumps(solve(job)))
        else:
            # The generator returns control after each improved layout, so the
            # client can see progress even during a long-running genetic search.
            step = js.eval("()=>{last=null;return advance()?(last||''):null}")
            while (layout := step()) is not None:
                send_layout(layout)
        if not packets:
            raise ValueError(js.eval("rejected()") or "时限内没有有效方案，请增加计算时间或调整参数。")
        send({"done": True})



def main():
    import quickjs
    if os.name == "nt":
        import ctypes
        ctypes.windll.kernel32.SetErrorMode(0x0001 | 0x0002)
    raw = sys.stdin.buffer.readline(13 * 1024 * 1024)
    req = json.loads(raw)
    kind, engine = req["kind"], sys.argv[1]
    solve = None
    packets = 0
    first_plan = None
    revision = "native-" + engine + "-1"
    if engine == "sparrow":
        import spyrrow
        revision = "native-spyrrow-0.10.0"
    elif engine == "libnest2d":
        import pynest2d
        from native.libnest2d.run import solve
        revision = "native-python-libnest2d-0.1.3"
    elif engine == "irregular":
        from native.irregular.run import solve
    elif engine in ("linear", "box", "boxstacks", "packingsolver"):
        import packingsolver
        revision = "native-" + engine + "-" + packingsolver.__version__

    if kind in ("sheet", "sheet-compare"):
        # Project files use a 40-hex build fingerprint and a readable engine suffix.
        digest = hashlib.sha256(Path(__file__).read_bytes() + (HERE / "shared.js").read_bytes())
        revision = digest.hexdigest()[:40] + "+" + revision
        return sheet_worker(raw, engine, revision, req, solve)

    def emit(raw_message):
        nonlocal packets, first_plan
        obj = json.loads(raw_message)
        if "entry" in obj or "result" in obj or "output" in obj:
            packets += 1
        if kind == "linear" and "output" in obj:
            first_plan = obj["output"]["plan"]
            return
        send(obj)

    js = quickjs.Context()
    js.set_memory_limit(384 * 1024 * 1024)
    js.set_max_stack_size(4 * 1024 * 1024)
    js.add_callable("nativeEmit", emit)
    boxes = BoxStream()
    js.add_callable("nativeBox", boxes.start)
    js.add_callable("nativeNext", boxes.next)
    js.eval("globalThis.window=globalThis.self=globalThis;"
            "globalThis.console={log(){},warn(){},error(){},debug(){},info(){}};"
            "globalThis.structuredClone=x=>JSON.parse(JSON.stringify(x));")
    js.eval((HERE / "shared.js").read_text(encoding="utf-8"))
    job = json.loads(js.get("prepare")(raw.decode("utf-8"), engine, revision))
    send({"ready": True, "revision": revision})
    command = sys.stdin.buffer.readline(32)
    if command != b"go\n":
        return
    js.get("begin")()
    js.eval("globalThis.taskError='';globalThis.taskDone=false;"
            "Promise.resolve(runNative()).then(()=>{taskDone=true},e=>{taskError=String(e)});")
    while js.execute_pending_job():
        pass
    if not js.eval("taskDone"):
        raise ValueError(js.eval("taskError") or "本机求解失败")
    if kind == "linear":
        improved = linear_candidate(job, first_plan)
        # Reject a native certificate on any discrepancy with the editor.
        valid = js.get("checkLinear")(dumps(improved))
        send({"output": {"plan": improved if valid else first_plan}})
    if not packets:
        reason = js.get("rejected")()
        raise ValueError(reason or "时限内没有有效方案，请增加计算时间或调整参数。")
    send({"done": True})


if __name__ == "__main__":
    try:
        main()
    except (BrokenPipeError, KeyboardInterrupt):
        sys.exit(1)
    except BaseException as error:
        # Pass only a useful solver message to the local UI, never a traceback or user paths.
        reason = str(error).splitlines()[0][:230] if str(error).strip() else "计算未完成"
        if str(HERE) in reason:
            reason = "本机引擎未能启动，请重新配置依赖。"
        send({"error": reason})
        sys.exit(1)
