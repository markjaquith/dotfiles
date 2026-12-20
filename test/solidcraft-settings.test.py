import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HELPER = Path(__file__).resolve().parents[1] / "bin/solidcraft-settings.py"


def document(payload):
    value = json.dumps(json.dumps(payload, ensure_ascii=False), ensure_ascii=False)
    return '(\n    "solidcraft.prefs": ' + value + ',\n    "window": "keep",\n)\n'


class SolidCraftSettingsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "app.ron"

    def run_helper(self):
        return subprocess.run([sys.executable, str(HELPER), str(self.path)], capture_output=True)

    def test_partial_update_and_idempotence(self):
        payload = {
            "preferences": {"agent_control": False, "show_discord_button": True,
                            "show_donate_button": True, "theme": "café"},
            "settings_profiles": {"saved": {"agent_control": False}},
            "other": [1, {"x": "keep"}],
        }
        self.path.write_text(document(payload), encoding="utf-8")
        os.chmod(self.path, 0o640)
        self.assertEqual(self.run_helper().returncode, 0)
        result = self.path.read_text(encoding="utf-8")
        self.assertTrue(result.endswith('    "window": "keep",\n)\n'))
        outer = result.split('"solidcraft.prefs": ', 1)[1].split(',\n', 1)[0]
        actual = json.loads(json.loads(outer))
        payload["preferences"].update(agent_control=True, show_discord_button=False,
                                      show_donate_button=False)
        self.assertEqual(actual, payload)
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o640)
        self.assertEqual(self.run_helper().returncode, 0)
        self.assertEqual(self.path.read_text(encoding="utf-8"), result)

    def test_bad_format_and_types_leave_file_untouched(self):
        for original in ('(broken)', document({"preferences": {"agent_control": "yes"}})):
            self.path.write_text(original, encoding="utf-8")
            self.assertNotEqual(self.run_helper().returncode, 0)
            self.assertEqual(self.path.read_text(encoding="utf-8"), original)

    def test_missing_file_is_not_created(self):
        self.assertNotEqual(self.run_helper().returncode, 0)
        self.assertFalse(self.path.exists())


if __name__ == "__main__":
    unittest.main()
