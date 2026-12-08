"""Lightweight Windows login watcher. Electron only runs while Codex is open."""
import ctypes as c
from ctypes import wintypes as w
import json
import os
from pathlib import Path
import runpy
import subprocess
import time

HERE = Path(__file__).resolve().parent
STATE = Path(os.environ.get("GPT_CHAN_LOCAL") or os.environ["LOCALAPPDATA"]) / "gpt-chan-codex"
ROAMING = Path(os.environ.get("GPT_CHAN_ROAMING") or os.environ["APPDATA"]) / "gpt-chan-codex"


class CodexLifecycle:
    def __init__(self):
        self.seen = set()
        self.launched = False

    def should_start(self, windows, follow):
        self.seen.intersection_update(windows)
        if not self.seen:
            self.launched = False
        shown = {handle for handle, info in windows.items() if info["visible"]}
        self.seen.update(shown)
        return bool(follow and shown and not self.launched)


def read_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def main():
    kernel = c.WinDLL("kernel32", use_last_error=True)
    mutex = kernel.CreateMutexW
    mutex.argtypes = [w.LPVOID, w.BOOL, w.LPCWSTR]
    mutex.restype = w.HANDLE
    lock = mutex(None, False, "Local\\gpt-chan-codex-window-watcher")
    if not lock or c.get_last_error() == 183:
        return

    native = runpy.run_path(str(HERE / "follow-window.py"), run_name="codex_windows")
    lifecycle = CodexLifecycle()
    STATE.mkdir(parents=True, exist_ok=True)
    (STATE / "watcher.pid").write_text(str(os.getpid()), encoding="ascii")
    attempts_after = 0
    check = 0
    runtime_file = STATE / "runtime.json"
    while runtime_file.is_file():
        if check % 20 == 0:
            native["codex_process"].cache_clear()
        check += 1
        windows = native["candidates"]()
        prefs = read_json(ROAMING / "prefs.json")
        if lifecycle.should_start(windows, prefs.get("followWindow", True)) and time.monotonic() >= attempts_after:
            electron = read_json(runtime_file).get("electron")
            if electron and Path(electron).is_file():
                try:
                    subprocess.Popen([electron, str(HERE)], cwd=HERE.parent,
                                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                             stderr=subprocess.DEVNULL,
                                             creationflags=subprocess.DETACHED_PROCESS |
                                                           subprocess.CREATE_NEW_PROCESS_GROUP)
                    # A different running instance (for example from a hook or update) may own the lock.
                    lifecycle.launched = True
                except OSError:
                    attempts_after = time.monotonic() + 5
        time.sleep(0.6)


if __name__ == "__main__":
    main()
