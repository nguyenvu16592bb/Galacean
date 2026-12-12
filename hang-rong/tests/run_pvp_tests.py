#!/usr/bin/env python3
"""Runner QA PvP Pro: go test PvP + probe trình duyệt, lưu log + báo cáo.
Chạy: python3 tests/run_pvp_tests.py [baseUrl]
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8084"
log_lines = []


def run(name, cmd, cwd):
    print(f"== {name}: {' '.join(cmd)}")
    proc = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=1800)
    out = proc.stdout + proc.stderr
    print(out)
    log_lines.append(f"## {name} (exit {proc.returncode})\n{out}")
    return proc.returncode


codes = []
codes.append(run("go test PvP", [str(Path.home() / "go/bin/go"), "test", "-run", "TestPvP", "-v", "./..."], ROOT / "server-go"))
codes.append(run("probe PvP", ["node", "tests/probe-pvp.mjs", BASE], ROOT))
report = ROOT / "tests" / "pvp-test-report.txt"
report.write_text("\n".join(log_lines), encoding="utf-8")
print(f"Báo cáo: {report}")
sys.exit(1 if any(codes) else 0)
