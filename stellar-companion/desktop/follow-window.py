"""Report the native bounds and exposure of the selected Antigravity window."""
import ctypes as c
from ctypes import wintypes as w
import functools
import json
from pathlib import PureWindowsPath
import sys
import threading
import time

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
owner = bind(user, "GetWindow", [w.HWND, w.UINT], w.HWND)
extended_style = bind(user, "GetWindowLongW", [w.HWND, c.c_int], w.LONG)
set_window_pos = bind(user, "SetWindowPos",
                      [w.HWND, w.HWND, c.c_int, c.c_int, c.c_int, c.c_int, w.UINT], w.BOOL)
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
def antigravity_process(pid):
    handle = open_process(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return False
    try:
        image = c.create_unicode_buffer(2048)
        length = w.DWORD(len(image))
        if not process_image(handle, 0, image, c.byref(length)):
            return False
        path = PureWindowsPath(image.value.lower())
        return path.name in {"antigravity.exe", "antigravity ide.exe"}
    finally:
        close_handle(handle)


def window_info(hwnd, *, main_window=True):
    if not hwnd or not is_window(hwnd):
        return None
    box = w.RECT()
    if attribute(hwnd, 9, c.byref(box), c.sizeof(box)) != 0:
        if not window_rect(hwnd, c.byref(box)):
            return None
    width, height = box.right - box.left, box.bottom - box.top
    iconic = bool(minimized(hwnd))
    if width <= 0 or height <= 0 or (main_window and not iconic and (width < 240 or height < 140)):
        return None
    cloaked = w.DWORD()
    attribute(hwnd, 14, c.byref(cloaked), c.sizeof(cloaked))
    return {"visible": bool(visible(hwnd) and not iconic and not cloaked.value),
            "rect": {"x": box.left, "y": box.top, "width": width, "height": height}}


def subtract_rectangle(rect, cover):
    """Yield the pieces of rect not covered by an opaque rectangle."""
    left, top, right, bottom = rect
    x1, y1 = max(left, cover[0]), max(top, cover[1])
    x2, y2 = min(right, cover[2]), min(bottom, cover[3])
    if x1 >= x2 or y1 >= y2:
        yield rect
        return
    for piece in ((left, top, right, y1), (left, y2, right, bottom),
                  (left, y1, x1, y2), (x2, y1, right, y2)):
        if piece[0] < piece[2] and piece[1] < piece[3]:
            yield piece


def edges(rect):
    return rect["x"], rect["y"], rect["x"] + rect["width"], rect["y"] + rect["height"]


def has_exposed_area(hwnd, rect, pet):
    pieces = [edges(rect)]
    seen = {hwnd}
    above = owner(hwnd, 3)  # GW_HWNDPREV: move upward through the Z order.
    while above and above not in seen:
        seen.add(above)
        # Transparent/layered helper windows cannot be treated as opaque covers.
        if above != pet and not extended_style(above, -20) & (0x20 | 0x80000):
            cover = window_info(above, main_window=False)
            if cover and cover["visible"]:
                bounds = edges(cover["rect"])
                pieces = [piece for rect in pieces for piece in subtract_rectangle(rect, bounds)]
                if not pieces:
                    return False
        above = owner(above, 3)
    return True


def stack_above_host(pet, host):
    """Place the companion immediately above the host in the same Z-order band."""
    if not pet or not visible(pet):
        return False
    topmost = 0x8  # WS_EX_TOPMOST
    host_topmost = bool(extended_style(host, -20) & topmost)
    pet_topmost = bool(extended_style(pet, -20) & topmost)
    flags = 0x0001 | 0x0002 | 0x0010 | 0x0200  # keep size, location, focus and owner order
    if host_topmost != pet_topmost:
        insert_after = w.HWND(-1 if host_topmost else -2)  # HWND_TOPMOST / HWND_NOTOPMOST
        if not set_window_pos(pet, insert_after, 0, 0, 0, 0, flags):
            return False
    previous = owner(host, 3)  # GW_HWNDPREV
    if previous != pet:
        if not previous or bool(extended_style(previous, -20) & topmost) != host_topmost:
            previous = w.HWND(-1) if host_topmost else w.HWND(0)
        set_window_pos(pet, previous, 0, 0, 0, 0, flags)
    return owner(host, 3) == pet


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
        if antigravity_process(pid.value):
            info = window_info(hwnd)
            if info:
                result[hwnd] = info
        return True

    enum_windows(collect, 0)
    return result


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
    if "--once" not in sys.argv:
        def wait_for_parent_exit():
            sys.stdin.buffer.read()
            stopping.set()
        threading.Thread(target=wait_for_parent_exit, daemon=True).start()
    selected = None
    previous = None
    refresh = 0
    last_exposure_check = 0
    exposure_key = None
    exposed = False
    last_foreground = None
    input_info = LastInputInfo(c.sizeof(LastInputInfo), 0)
    last_tick = None
    last_cursor = None
    activity = 0
    windows = {}
    pause, unhook = foreground_wake() if '--once' not in sys.argv else (None, None)
    while not stopping.is_set():
        if refresh % 600 == 0:
            antigravity_process.cache_clear()
        active = foreground()
        active_owner = root_window(active, 3) if active else None  # GA_ROOTOWNER
        if refresh % 15 == 0 or active != last_foreground:
            last_foreground = active
            windows = candidates()
            focus = active if active in windows else active_owner
            if focus in windows and windows[focus]["visible"]:
                selected = focus
            elif not windows.get(selected, {}).get("visible"):
                selected = next((hwnd for hwnd, info in windows.items() if info["visible"]), None)
        refresh += 1
        # Read only the selected HWND at display refresh cadence while it's moving.
        info = window_info(selected)
        current = {"window": selected, **info} if info else {"visible": False}
        if current["visible"]:
            now = time.monotonic()
            key = (selected, active, active_owner, tuple(current["rect"].values()))
            if key != exposure_key or now - last_exposure_check >= 0.1:
                exposed = has_exposed_area(selected, current["rect"], pet)
                exposure_key = key
                last_exposure_check = now
            current["visible"] = exposed
        else:
            exposure_key = None
        if last_input(c.byref(input_info)):
            tick = input_info.tick
            if tick != last_tick:
                cursor = w.POINT()
                if cursor_pos(c.byref(cursor)):
                    position = (cursor.x, cursor.y)
                    pointed = root_window(point_window(cursor), 2) if position != last_cursor else None
                    in_antigravity = pointed in windows if position != last_cursor else active in windows
                    if last_tick is not None and info and info["visible"] and in_antigravity:
                        activity += 1
                    last_cursor = position
                last_tick = tick
        current["activity"] = activity
        stacked = current["visible"] and stack_above_host(pet, selected)
        if "--diagnostics" in sys.argv:
            current["foreground"] = active
            current["matches"] = len(windows)
            current["stacked"] = stacked
        if current != previous:
            print(json.dumps(current), flush=True)
            previous = current
        if "--once" in sys.argv:
            return
        pause(16 if current["visible"] else 60)
    unhook()


if __name__ == "__main__":
    watch()

