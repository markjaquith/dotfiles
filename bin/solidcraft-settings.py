#!/usr/bin/env python3
"""Apply a small set of SolidCraft preferences without replacing other state."""

import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile

PREFS = re.compile(r'(?m)^([ \t]*"solidcraft\.prefs"[ \t]*:[ \t]*)("(?:\\.|[^"\\])*")')
DESIRED = {
    "agent_control": True,
    "show_discord_button": False,
    "show_donate_button": False,
}


def apply(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Open and quit SolidCraft once before applying settings")
    original = path.read_bytes().decode("utf-8")
    matches = list(PREFS.finditer(original))
    if len(matches) != 1:
        raise ValueError("unrecognized SolidCraft app.ron; left unchanged")
    match = matches[0]
    payload = json.loads(json.loads(match.group(2)))
    if not isinstance(payload, dict) or not isinstance(payload.get("preferences"), dict):
        raise ValueError("unrecognized SolidCraft preferences; left unchanged")
    preferences = payload["preferences"]
    if any(key in preferences and type(preferences[key]) is not bool for key in DESIRED):
        raise ValueError("unexpected SolidCraft preference type; left unchanged")
    if all(preferences.get(key) is value for key, value in DESIRED.items()):
        return
    preferences.update(DESIRED)
    encoded = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    quoted = json.dumps(encoded, ensure_ascii=False)
    updated = original[:match.start(2)] + quoted + original[match.end(2):]
    fd, temporary = tempfile.mkstemp(prefix=".app.ron.", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as output:
            os.fchmod(output.fileno(), stat.S_IMODE(path.stat().st_mode))
            output.write(updated)
            output.flush()
            os.fsync(output.fileno())
        if path.read_bytes().decode("utf-8") != original:
            raise ValueError("SolidCraft preferences changed during update; left unchanged")
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


if __name__ == "__main__":
    try:
        apply(Path(sys.argv[1]))
    except (IndexError, OSError, ValueError, TypeError) as error:
        print(f"solidcraft-settings: {error}", file=sys.stderr)
        sys.exit(1)
