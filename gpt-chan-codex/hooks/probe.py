"""Capture hook stdin in an isolated probe session. Never enable on your daily chats."""
from pathlib import Path
import sys

with Path(sys.argv[1]).open("ab") as output:
    output.write(sys.stdin.buffer.read().strip() + b"\n")
