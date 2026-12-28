"""Smoke test the installed local server with isolated public example orders."""
from __future__ import annotations

import argparse
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]


def main():
    arg = argparse.ArgumentParser()
    arg.add_argument("--python", default=sys.executable, help="Python with the packages in requirements-lock.txt")
    args = arg.parse_args()
    with tempfile.TemporaryDirectory(prefix="nest-local-test-") as d:
        folder = Path(d)
        for name in ("native", "static"):
            shutil.copytree(ROOT / name, folder / name)
        for name in ("server.py", "release-manifest.json"):
            shutil.copyfile(ROOT / name, folder / name)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        session = ""

        def command(action):
            env = dict(os.environ, LOCALAPPDATA=str(folder / "profile"))
            subprocess.run([args.python, "-I", "-X", "utf8", "-B", str(folder / "server.py"),
                            "--native", "--port", str(port), action], cwd=folder, env=env,
                           timeout=40, check=True)

        def request(url, body=None, *, status=200, **extra):
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
            try:
                headers = {"X-Nest-Session": session, "Content-Type": "application/json", **extra}
                conn.request("GET" if body is None else "POST", url,
                             json.dumps(body).encode() if body is not None else None, headers)
                response = conn.getresponse()
                data = response.read()
                assert response.status == status, (url, response.status, data[:200])
                return data
            finally:
                conn.close()

        def attach():
            return re.search(rb'<meta name="nest-native" content="([0-9a-f]{48})"', request("/"))[1].decode()

        def sample(name):
            return json.loads((ROOT / "docs/examples/jobs" / (name + ".json")).read_bytes())["draft"]

        def wait(url):
            until = time.monotonic() + 65
            while time.monotonic() < until:
                task = json.loads(request(url))
                if task["state"] not in ("queued", "running"):
                    return task
                time.sleep(0.3)
            raise TimeoutError("Local job did not finish")

        jobs = "/_nest/jobs"
        requests = [
            {"kind": "linear", "draft": sample("linear")},
            {"kind": "load", "action": "run", "draft": sample("loading")},
            {"kind": "sheet-compare", "doc": json.loads((ROOT / "static/cad-blades.sparrow-project.json").read_bytes()),
             "seconds": 10, "seed": "42", "threads": 2, "revision": 1},
            {"kind": "load-compare", "draft": sample("loading"), "seconds": 5,
             "initial": {"bins": [], "unplaced": [int(i["quantity"]) for i in sample("loading")["items"]]}},
        ]
        command("--start")
        try:
            request(jobs, status=403)
            session = attach()
            request(jobs, requests[0], status=403, Origin="https://example.net")
            request(jobs, status=403, Host="example.net")
            request("/server.py", status=404)
            request("/native/shared.js", status=404)
            request(jobs, {"kind": "invalid"}, status=400)
            urls = [jobs + "/" + json.loads(request(jobs, req, status=201))["id"] for req in requests]
            for url, req in zip(urls, requests):
                task = wait(url)
                rows = task["rows"]
                print(req["kind"], [(r["engine"], r["state"]) for r in rows])
                assert task["state"] == "complete", task["state"]
                assert len(rows) == (6 if req["kind"].endswith("compare") else 1)
                for row in rows:
                    assert any(key in row for key in ("entry", "result", "output")), row.get("reason")
                    if "result" in row:
                        assert row["result"]["validation"]["status"] == "passed"
                request(url + "?rev=" + str(task["rev"]), status=204)
            target = jobs + "/" + json.loads(request(jobs, requests[2], status=201))["id"]
            request(target + "/stop", {}, status=204)
            assert wait(target)["state"] == "stopped"
            request(target + "/delete", {}, status=204)
            request(target, status=404)
        finally:
            command("--stop")
        command("--start")
        try:
            session = attach()
            assert json.loads(request(urls[2] + "?full=1"))["request"] == requests[2]
            assert len(json.loads(request(jobs))) == len(requests)
        finally:
            command("--stop")
        print("Native jobs, cancellation, persistence and isolation passed.")


if __name__ == "__main__":
    main()
