"""Forward only companion metadata. Codex always receives an empty success."""
import json
import os
from pathlib import Path
import socket
import sys
import time

HTTP_TIMEOUT = 0.050
STATE = Path(os.environ.get("GPT_CHAN_LOCAL") or os.environ.get("LOCALAPPDATA", ".")) / "gpt-chan-codex"
ROOT = Path(__file__).resolve().parents[1]
ROAMING = Path(os.environ.get("GPT_CHAN_ROAMING") or os.environ.get("APPDATA", ".")) / "gpt-chan-codex"

QUOTA_CODES = (
    "credit_balance_exhausted", "insufficient_quota", "insufficient_balance", "credits_exhausted",
    "usage_limit_reached", "usage_limit_exceeded", "project_spend_limit_exceeded",
    "organization_spend_limit_exceeded", "api_key_spend_limit_exceeded", "session_budget_exceeded",
    "you have hit your usage limit", "you’ve hit your usage limit", "you've hit your usage limit",
    "you exceeded your current quota", "quota exceeded. check your plan and billing",
    "credit balance is exhausted", "out of codex credits",
    "余额不足", "额度不足", "额度已用完", "额度已耗尽", "达到用量上限",
)


def follows_desktop():
    try:
        return json.loads((ROAMING / "prefs.json").read_text(encoding="utf-8")).get("followWindow", True)
    except (OSError, ValueError):
        return True


def launch(event):
    request = STATE / "launch-request.json"
    try:
        if time.time() - request.stat().st_mtime < 4:
            return
        request.unlink()
    except FileNotFoundError:
        pass
    executable = json.loads((STATE / "runtime.json").read_text(encoding="utf-8"))["electron"]
    if not Path(executable).is_file():
        return
    try:
        with request.open("x", encoding="utf-8") as file:
            json.dump(event, file)
    except FileExistsError:
        return
    # The login watcher opens the desktop companion even before a hook fires.
    if follows_desktop():
        return
    import subprocess

    subprocess.Popen([executable, str(ROOT / "companion")], cwd=ROOT,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP)


def forward(payload):
    name = payload.get("hook_event_name")
    if name is None and payload.get("type") == "agent-turn-complete":
        name = "Stop"
    if not isinstance(name, str):
        return
    event = {"event": name, "timestamp": int(time.time() * 1000)}
    for key in ("tool_name", "session_id", "cwd", "model", "turn_id", "agent_id", "status"):
        if isinstance(payload.get(key), str):
            event[key] = payload[key][:2048]
    if "session_id" not in event and isinstance(payload.get("thread-id"), str):
        event["session_id"] = payload["thread-id"][:128]
    error = payload.get("error")
    if error or payload.get("status") == "failed":
        event["raw_error"] = "failed"
        if error and name in ("PostModelRequest", "Stop"):
            detail = (error if isinstance(error, str) else json.dumps(error, ensure_ascii=False))[:4096].casefold()
            if any(code in detail for code in QUOTA_CODES):
                event["failure_kind"] = "quota"
    try:
        port = int((STATE / "port").read_text())
        token = (STATE / "token").read_text().strip()
        if len(token) != 64 or any(char not in "0123456789abcdef" for char in token):
            raise ValueError("Invalid companion token")
        body = json.dumps(event).encode()
        headers = (f"POST /event HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
                   f"Content-Type: application/json\r\nAuthorization: Bearer {token}\r\n"
                   f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n").encode("ascii")
        deadline = time.monotonic() + HTTP_TIMEOUT
        with socket.socket() as client:
            client.settimeout(HTTP_TIMEOUT)
            client.connect(("127.0.0.1", port))
            client.settimeout(max(0.001, deadline - time.monotonic()))
            client.sendall(headers + body)
            reply = b""
            while b"\r\n" not in reply and len(reply) < 256:
                client.settimeout(max(0.001, deadline - time.monotonic()))
                packet = client.recv(256)
                if not packet:
                    break
                reply += packet
            if reply.startswith(b"HTTP/1.1 204 ") or reply.startswith(b"HTTP/1.0 204 "):
                return
            raise OSError("Companion rejected event")
    except (OSError, ValueError, OverflowError):
        launch(event)


def main():
    try:
        raw = sys.argv[1] if len(sys.argv) > 1 else sys.stdin.buffer.read()
        forward(json.loads(raw))
    except Exception as error:
        try:
            log = STATE / "hook.log"
            if not log.exists() or log.stat().st_size < 128_000:
                with log.open("a", encoding="utf-8") as file:
                    file.write(f"{time.time():.0f} {type(error).__name__}\n")
        except OSError:
            pass


if __name__ == "__main__":
    main()
