"""Initialize the pinned V8 build even if Windows' system code page is not UTF-8."""
import os
from pathlib import Path
import sys


def init_v8():
    import py_mini_racer as v8

    base = Path(v8.__file__).resolve().parent.parent
    if os.name != "nt" or str(base).isascii():
        return v8
    # This V8 build opens ICU data using a narrow path. Use its packaged-resource
    # lookup from the package's own directory while the isolated worker starts.
    # Do this before starting any threads and restore both settings immediately.
    cwd = Path.cwd()
    original = getattr(sys, "_MEIPASS", None)
    try:
        os.chdir(base)
        sys._MEIPASS = "."
        v8.init_mini_racer(ignore_duplicate_init=True)
    finally:
        os.chdir(cwd)
        if original is None:
            del sys._MEIPASS
        else:
            sys._MEIPASS = original
    return v8
