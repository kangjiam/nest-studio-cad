"""Regenerate static/ and the native shared bundle from the editor source."""
from __future__ import annotations

from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

from build_site import inventory

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
TOOLS = WEB / "node_modules"
TARGET = ROOT / "static"
MANIFEST = ROOT / "release-manifest.json"


def run(base, *args):
    subprocess.run(["node", *args], cwd=base, check=True)


def build():
    if not (TOOLS / "vite/bin/vite.js").is_file():
        raise SystemExit("请先运行 npm ci --prefix web --ignore-scripts 安装开发依赖。")
    if not TARGET.is_dir() or TARGET.is_symlink() or TARGET.resolve().parent != ROOT:
        raise SystemExit("请保留原始 static 目录。")
    # Verify before replacing a working tree. Refuse to overwrite user content.
    if inventory(TARGET) != json.loads(MANIFEST.read_bytes())["files"]:
        raise SystemExit("static 内容与已知清单不一致，请先备份并恢复原发布文件。")
    run(WEB, TOOLS / "typescript/bin/tsc", "--noEmit")
    with tempfile.TemporaryDirectory(prefix=".editor-", dir=ROOT) as work:
        stage = Path(work)
        built = stage / "site"
        run(WEB, TOOLS / "vite/bin/vite.js", "build", "--outDir", built)
        (built / ".nojekyll").touch()
        files = inventory(built)
        raw = json.dumps(files, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        manifest = {"name": "Nest Studio CAD", "contentSha256": sha256(raw).hexdigest(),
                    "files": files}
        encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        (stage / "manifest.json").write_bytes(encoded)
        run(ROOT, ROOT / "scripts/build-native.mjs", stage / "shared.js")
        if not (stage / "shared.js").is_file():
            raise SystemExit("本机计算模块生成失败。")
        original = stage / "previous"
        shutil.copyfile(MANIFEST, stage / "previous.json")
        TARGET.rename(original)
        try:
            built.rename(TARGET)
            (stage / "manifest.json").replace(MANIFEST)
            (stage / "shared.js").replace(ROOT / "native/shared.js")
        except BaseException:
            if TARGET.exists():
                TARGET.rename(stage / "failed")
            original.rename(TARGET)
            (stage / "previous.json").replace(MANIFEST)
            raise
    print("已更新 static、校验清单和本机共享算法模块。")


if __name__ == "__main__":
    build()
