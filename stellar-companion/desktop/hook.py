"""Record local Antigravity events for the external Gemini companion."""
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import time
from contextlib import closing

DATA = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "stellar-companion"
PHASES = {"SessionStart": "standby", "PreInvocation": "thinking", "PostInvocation": "continue",
          "PreToolUse": "tool", "PostToolUse": "continue", "Stop": "standby"}
LIMITS = {"MAX_INVOCATIONS", "MAX_FORCED_INVOCATIONS", "MAX_TOKEN_BUDGET_EXCEEDED"}
QUOTA = re.compile(
    r"\b(?:out of credits|no (?:ai |usage )?credits remaining|"
    r"(?:quota|credits) (?:is |are |has been )?(?:exhausted|exceeded|depleted)|"
    r"(?:exceeded|exhausted) (?:your |the |current )?(?:usage |monthly |daily )?quota|"
    r"insufficient (?:quota|credits))\b|额度(?:已)?(?:耗尽|用完)|(?:超出|已达)额度",
    re.I,
)


def stop_result(data, previous):
    reason = data.get("terminationReason")
    error = data.get("error")
    if reason == "USER_CANCELED":
        return "interruptTool" if previous == "tool" else "interrupt"
    if isinstance(error, str) and QUOTA.search(error):
        return "quota"
    if reason == "ERROR" or error:
        return "error"
    if isinstance(reason, str) and reason in LIMITS:
        return "limit"
    if reason == "NO_TOOL_CALL" and data.get("fullyIdle") is True:
        return "done"
    return None


def database():
    DATA.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DATA / "panel.sqlite3", timeout=0.12)
    db.execute("CREATE TABLE IF NOT EXISTS states (id TEXT PRIMARY KEY, updated INTEGER, state TEXT)")
    return db


def record(data, event):
    if not isinstance(data, dict) or data.get("hookEventName") != event:
        return
    transcript = data.get("transcriptPath")
    if isinstance(transcript, str) and re.search(r"(?:^|[/\\])antigravity-(?:cli|ide)(?:[/\\]|$)", transcript, re.I):
        return
    session, model = data.get("conversationId"), data.get("modelName")
    if not isinstance(session, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", session):
        return
    if isinstance(model, str) and model and not re.search(r"(?:^|[/_ -])gemini(?:$|[-_ ])", model, re.I):
        return
    with closing(database()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT state FROM states WHERE id = ?", (session,)).fetchone()
        state = json.loads(row[0]) if row else {"status": "standby"}
        now = time.time_ns() // 1_000_000
        status = PHASES[event]
        state.pop("reaction", None)
        state.pop("reactionUntil", None)
        state.pop("errors", None)
        state.pop("result", None)
        if isinstance(model, str) and re.fullmatch(r"[\w./ -]{1,80}", model):
            state["model"] = model
        if event == "PreToolUse":
            tool = data.get("toolCall")
            name = tool.get("name") if isinstance(tool, dict) else None
            state["tool"] = name if isinstance(name, str) and re.fullmatch(r"[\w.-]{1,60}", name) else "工具"
        elif event == "Stop":
            result = stop_result(data, state["status"])
            if result:
                state["result"] = result
            elif data.get("fullyIdle") is False:
                status = "background"
        if status != "tool":
            state.pop("tool", None)
        state.update(status=status, updated=now, event=event)
        db.execute("INSERT OR REPLACE INTO states VALUES (?, ?, ?)", (session, now, json.dumps(state)))
        db.execute("DELETE FROM states WHERE id IN (SELECT id FROM states ORDER BY updated DESC LIMIT -1 OFFSET 100)")


def hook(event):
    try:
        record(json.load(sys.stdin.buffer), event)
    except (ValueError, OSError, sqlite3.Error):
        pass
    output = {"PreToolUse": {"decision": "allow"}, "Stop": {"decision": "stop"}}
    print(json.dumps(output.get(event, {})), flush=True)

if __name__ == "__main__":
    if len(sys.argv) == 2 and sys.argv[1] in PHASES:
        hook(sys.argv[1])
