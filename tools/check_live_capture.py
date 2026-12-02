"""Check single-run capture against a real PyTorch guard log, then compare a stable run."""

import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def main():
    with tempfile.TemporaryDirectory(prefix="dynamo diff check ") as directory:
        work = Path(directory).resolve()
        script = work / "batch size.py"
        shutil.copyfile(ROOT / "tests/workloads/batch_size.py", script)
        cli = [sys.executable, "-m", "dynamo_diff.cli", "--store", str(work / "store")]

        def run(*args):
            completed = subprocess.run([*cli, *args], cwd=work, capture_output=True, text=True)
            if completed.returncode:
                raise RuntimeError(completed.stderr)
            return json.loads(completed.stdout), completed.stderr

        changed, log = run("record", str(script), "3", "4")
        assert changed["capture_validity"]["workload_completion"] == "declared_completed", changed
        assert changed["counts"]["confirmed_recompilation_identities"] == 1, changed
        finding, = changed["findings"]
        assert finding["function"] == "forward" and finding["file"] == str(script), finding
        assert script.read_text().splitlines()[finding["line"] - 1].startswith(("@torch.compile", "def forward")), finding
        assert "expected 3, actual 4" in finding["reason"] and "expected 3, actual 4" in log, finding
        evidence, _ = run("evidence", changed["capture_id"], finding["evidence_id"])
        assert "expected 3, actual 4" in evidence["text"]
        stable, _ = run("record", str(script), "3", "3")
        assert not stable["findings"] and stable["counts"]["completed"] == 1, stable
        diff, _ = run("compare", changed["capture_id"], stable["capture_id"], "--format", "json")
        assert diff["baseline_counts"]["confirmed_successful_recompilations"] == 1
        assert diff["candidate_counts"]["confirmed_successful_recompilations"] == 0
        print(f"PyTorch {changed['producer']['pytorch_version']}: {finding['reason']} at line {finding['line']}; stable rerun: 0 recompiles")


if __name__ == "__main__":
    main()
