"""Exercise the shared browser script using Node's built-in DOM test doubles."""
import shutil
import subprocess
from pathlib import Path

import pytest


def test_manual_fetch_ui():
    node = shutil.which('node')
    if not node:
        pytest.skip('Node.js is not installed')
    script = Path(__file__).with_name('test_fetch_ui.js')
    result = subprocess.run([node, '--test', str(script)], capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stdout + result.stderr
