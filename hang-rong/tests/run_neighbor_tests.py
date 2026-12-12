#!/usr/bin/env python3
"""Runner Neighbor Pro: Go test + probe browser, lưu log + báo cáo."""
import subprocess, sys, pathlib, datetime
ROOT = pathlib.Path(__file__).resolve().parent.parent
log = []
def run(name, cmd, cwd):
    print(f"== {name}")
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=900)
    log.append(f"## {name}\nexit={p.returncode}\n{p.stdout[-4000:]}\n{p.stderr[-1000:]}")
    print(p.stdout[-2000:])
    return p.returncode
rc = 0
rc |= run("go neighbor", [str(pathlib.Path.home()/"go/bin/go"), "test", "-run", "TestNeighbor", "-v", "./..."], ROOT/"server-go")
rc |= run("probe neighbor", ["node", "tests/probe-neighbor.mjs", "http://127.0.0.1:8084"], ROOT)
report = ROOT/"tests"/"neighbor-test-report.txt"
report.write_text(f"Neighbor Pro test {datetime.datetime.now().isoformat()}\n\n" + "\n\n".join(log))
print("Báo cáo:", report)
sys.exit(1 if rc else 0)
