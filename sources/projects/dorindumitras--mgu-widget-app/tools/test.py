#!/usr/bin/env python3
"""Run host tests with simulated native APIs and one temporary local socket."""
from pathlib import Path
import subprocess
ROOT=Path(__file__).resolve().parents[1]
tests=['registry-base','native-base','providers','multi-widget','selection-name','status-view','widget-bridge','widget-assets','bridge','details','png','worker-runner','package','recover-startup','ipc']
for name in tests:
    subprocess.run(['node','tests/'+name+'.test.js'],cwd=ROOT,check=True)
print('PASS: all '+str(len(tests))+' local suites; no native MGU execution')
