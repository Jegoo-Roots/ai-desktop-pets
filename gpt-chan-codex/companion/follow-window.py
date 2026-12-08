"""Report the native bounds and visibility of the selected Codex desktop window."""
import ctypes as c
from ctypes import wintypes as w
import functools
import json
from pathlib import PureWindowsPath
import sys
import threading

user = c.WinDLL("user32")
kernel = c.WinDLL("kernel32")
dwm = c.WinDLL("dwmapi")
callback = c.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)


class LastInputInfo(c.Structure):
    _fields_ = [("size", w.UINT), ("tick", w.DWORD)]


def bind(dll, name, params, result):
    fn = getattr(dll, name)
    fn.argtypes = params
    fn.restype = result
    return fn


enum_windows = bind(user, "EnumWindows", [callback, w.LPARAM], w.BOOL)
is_window = bind(user, "IsWindow", [w.HWND], w.BOOL)
foreground = bind(user, "GetForegroundWindow", [], w.HWND)
last_input = bind(user, "GetLastInputInfo", [c.POINTER(LastInputInfo)], w.BOOL)
cursor_pos = bind(user, "GetCursorPos", [c.POINTER(w.POINT)], w.BOOL)
point_window = bind(user, "WindowFromPoint", [w.POINT], w.HWND)
root_window = bind(user, "GetAncestor", [w.HWND, w.UINT], w.HWND)
extended_style = bind(user, "GetWindowLongW", [w.HWND, c.c_int], w.LONG)
set_window_pos = bind(user, "SetWindowPos",
                      [w.HWND, w.HWND, c.c_int, c.c_int, c.c_int, c.c_int, w.UINT], w.BOOL)

owner = bind(user, "GetWindow", [w.HWND, w.UINT], w.HWND)
class_name = bind(user, "GetClassNameW", [w.HWND, w.LPWSTR, c.c_int], c.c_int)
title_length = bind(user, "GetWindowTextLengthW", [w.HWND], c.c_int)
visible = bind(user, "IsWindowVisible", [w.HWND], w.BOOL)
minimized = bind(user, "IsIconic", [w.HWND], w.BOOL)
window_rect = bind(user, "GetWindowRect", [w.HWND, c.POINTER(w.RECT)], w.BOOL)
window_pid = bind(user, "GetWindowThreadProcessId", [w.HWND, c.POINTER(w.DWORD)], w.DWORD)
open_process = bind(kernel, "OpenProcess", [w.DWORD, w.BOOL, w.DWORD], w.HANDLE)
close_handle = bind(kernel, "CloseHandle", [w.HANDLE], w.BOOL)
process_image = bind(kernel, "QueryFullProcessImageNameW", [w.HANDLE, w.DWORD, w.LPWSTR, c.POINTER(w.DWORD)], w.BOOL)
attribute = bind(dwm, "DwmGetWindowAttribute", [w.HWND, w.DWORD, c.c_void_p, w.DWORD], w.LONG)
dpi_awareness = bind(user, "SetThreadDpiAwarenessContext", [w.HANDLE], w.HANDLE)
dpi_awareness(c.c_void_p(-4))


@functools.lru_cache(maxsize=256)
def codex_process(pid):
    handle = open_process(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return False
    try:
        image = c.create_unicode_buffer(2048)
        length = w.DWORD(len(image))
        if not process_image(handle, 0, image, c.byref(length)):
            return False
        path = PureWindowsPath(image.value.lower())
        if path.name not in {"chatgpt.exe", "codex.exe"}:
            return False
        return any(part.startswith("openai.codex_") for part in path.parts) or (
            path.name == "codex.exe" and "\\openai\\codex\\" in str(path)
        )
    finally:
        close_handle(handle)


def window_info(hwnd):
    if not hwnd or not is_window(hwnd):
        return None
    box = w.RECT()
    if attribute(hwnd, 9, c.byref(box), c.sizeof(box)) != 0:
        if not window_rect(hwnd, c.byref(box)):
            return None
    width, height = box.right - box.left, box.bottom - box.top
    iconic = bool(minimized(hwnd))
    if not iconic and (width < 240 or height < 140):
        return None
    cloaked = w.DWORD()
    attribute(hwnd, 14, c.byref(cloaked), c.sizeof(cloaked))
    return {"visible": bool(visible(hwnd) and not iconic and not cloaked.value),
            "rect": {"x": box.left, "y": box.top, "width": width, "height": height}}


def candidates():
    result = {}
    buffer = c.create_unicode_buffer(120)

    @callback
    def collect(hwnd, _):
        if owner(hwnd, 4) or not title_length(hwnd):
            return True
        class_name(hwnd, buffer, len(buffer))
        if not buffer.value.startswith("Chrome_WidgetWin_"):
            return True
        pid = w.DWORD()
        window_pid(hwnd, c.byref(pid))
        if codex_process(pid.value):
            info = window_info(hwnd)
            if info:
                result[hwnd] = info
        return True

    enum_windows(collect, 0)
    return result


def stack_companion(pet, codex):
    if not (pet and codex and visible(pet)):
        return
    predecessor = owner(codex, 3)  # GW_HWNDPREV
    if predecessor == pet:
        return
    # Insert below any window above Codex, including windows which cover both.
    # A topmost window remains above the ordinary window band.
    if predecessor and extended_style(predecessor, -20) & 0x8:  # WS_EX_TOPMOST
        predecessor = 0  # HWND_TOP in the ordinary window band
    flags = 0x0001 | 0x0002 | 0x0010 | 0x0200  # no sizing, moving, activation or owner reorder
    set_window_pos(pet, predecessor, 0, 0, 0, 0, flags)


def foreground_wake():
    notify_type = c.WINFUNCTYPE(None, w.HANDLE, w.DWORD, w.HWND, w.LONG, w.LONG, w.DWORD, w.DWORD)
    install = bind(user, "SetWinEventHook",
                   [w.DWORD, w.DWORD, w.HMODULE, notify_type, w.DWORD, w.DWORD, w.DWORD], w.HANDLE)
    remove = bind(user, "UnhookWinEvent", [w.HANDLE], w.BOOL)
    wait = bind(user, "MsgWaitForMultipleObjects", [w.DWORD, c.c_void_p, w.BOOL, w.DWORD, w.DWORD], w.DWORD)
    peek = bind(user, "PeekMessageW", [c.POINTER(w.MSG), w.HWND, w.UINT, w.UINT, w.UINT], w.BOOL)
    dispatch = bind(user, "DispatchMessageW", [c.POINTER(w.MSG)], c.c_ssize_t)

    @notify_type
    def activated(*_):
        pass  # The event wakes the tracking loop immediately after activation.

    msg = w.MSG()
    peek(c.byref(msg), None, 0, 0, 0)
    handle = install(3, 3, None, activated, 0, 0, 0)  # EVENT_SYSTEM_FOREGROUND, out-of-context.
    fallback = threading.Event()

    def pause(milliseconds):
        if not handle:
            fallback.wait(milliseconds / 1000)
            return
        wait(0, None, False, milliseconds, 0x04FF)
        while peek(c.byref(msg), None, 0, 0, 1):
            dispatch(c.byref(msg))

    def close():
        if handle:
            remove(handle)
        return activated  # Keep the callback alive until the hook is removed.

    return pause, close


def watch():
    stopping = threading.Event()
    pet = int(sys.argv[sys.argv.index("--pet-hwnd") + 1]) if "--pet-hwnd" in sys.argv else 0
    stacking = False
    if "--once" not in sys.argv:
        def read_parent_commands():
            nonlocal stacking
            for line in sys.stdin.buffer:
                stacking = line.strip() == b"1"
            stopping.set()
        threading.Thread(target=read_parent_commands, daemon=True).start()
    selected = None
    previous = None
    refresh = 0
    last_foreground = None
    input_info = LastInputInfo(c.sizeof(LastInputInfo), 0)
    last_tick = None
    last_cursor = None
    activity = 0
    windows = {}
    pause, unhook = foreground_wake() if '--once' not in sys.argv else (None, None)
    while not stopping.is_set():
        if refresh % 600 == 0:
            codex_process.cache_clear()
        active = foreground()
        if refresh % 15 == 0 or active != last_foreground:
            last_foreground = active
            windows = candidates()
            if active in windows and windows[active]["visible"]:
                selected = active
            elif selected not in windows:
                selected = next((hwnd for hwnd, info in windows.items() if info["visible"]), None)
        refresh += 1
        # Read only the selected HWND at display refresh cadence while it's moving.
        info = window_info(selected)
        current = {"window": selected, "open": True, **info} if info else {"visible": False, "open": False}
        if last_input(c.byref(input_info)):
            tick = input_info.tick
            if tick != last_tick:
                cursor = w.POINT()
                if cursor_pos(c.byref(cursor)):
                    position = (cursor.x, cursor.y)
                    pointed = root_window(point_window(cursor), 2) if position != last_cursor else None
                    in_codex = pointed in windows if position != last_cursor else active in windows
                    if last_tick is not None and info and info["visible"] and in_codex:
                        activity += 1
                    last_cursor = position
                last_tick = tick
        current["activity"] = activity
        if stacking and current["visible"]:
            stack_companion(pet, selected)
        if current != previous:
            print(json.dumps(current), flush=True)
            previous = current
        if "--once" in sys.argv:
            return
        pause(16 if current["visible"] else 60)
    unhook()


if __name__ == "__main__":
    watch()
