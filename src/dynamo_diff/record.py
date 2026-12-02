"""Record an explicitly selected local script and import its single-process trace."""

from __future__ import annotations

import importlib.metadata
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import sysconfig
import tempfile

from .errors import DynamoDiffError
from .io import hash_file
from .render import capture_summary
from .store import Store


def record(store: Store, script: Path, python: str, arguments: list[str]) -> dict:
    script = script.resolve(strict=True)
    if not script.is_file():
        raise DynamoDiffError("invalid_script", "Choose a Python script file.")
    try:
        converter_version = importlib.metadata.version("tlparse")
    except importlib.metadata.PackageNotFoundError:
        converter_version = None
    converter = Path(sysconfig.get_path("scripts")) / ("tlparse.exe" if os.name == "nt" else "tlparse")
    if converter_version != "0.4.3" or not converter.is_file():
        raise DynamoDiffError("missing_converter", "Install dynamo-diff[capture] in the analyzer's Python environment.")

    with tempfile.TemporaryDirectory(prefix="dynamo-diff-record-") as temporary:
        bundle = Path(temporary)
        raw, report = bundle / "raw", bundle / "report"
        raw.mkdir()
        relative = script.relative_to(Path.cwd()) if script.is_relative_to(Path.cwd()) else Path(script.name)
        original = hash_file(script, store.limits.payload_bytes)
        snapshot = bundle / "sources" / script.name
        snapshot.parent.mkdir()
        shutil.copyfile(script, snapshot)
        env = dict(os.environ, TORCH_TRACE=str(raw), TORCH_LOGS="recompiles,graph_breaks")
        # Reserve stdout for the receipt. The editor streams both workload channels to Output.
        run = subprocess.run([python, str(script), *arguments], env=env, stdout=sys.stderr, check=False)
        traces = sorted(raw.glob("*.log"))
        if not traces:
            raise DynamoDiffError("no_trace", f"Script exited with code {run.returncode} and produced no trace. Check the workload output and that it calls torch.compile.")
        if len(traces) != 1:
            raise DynamoDiffError("unsupported_scope", f"Found {len(traces)} process traces. Record a single-process workload.")
        converted = subprocess.run([str(converter), str(traces[0]), "--no-browser", "--plain-text", "-o", str(report)],
                                   stdout=sys.stderr, check=False)
        if converted.returncode:
            raise DynamoDiffError("conversion_failed", f"tlparse exited with code {converted.returncode}. See the workload output.")
        if hash_file(script, store.limits.payload_bytes) != original or hash_file(snapshot, store.limits.payload_bytes) != original:
            raise DynamoDiffError("source_changed", "The entry script changed during capture. Save it and run again.")
        manifest = {
            "schema_version": "1", "producer": {"tlparse": converter_version},
            "source": {"files": [{"captured_path": str(script), "relative_path": relative.as_posix(),
                                  "snapshot": snapshot.relative_to(bundle).as_posix(), "sha256": original}]},
            "capture": {"workload_completed": run.returncode == 0, "process_exit_code": run.returncode,
                        "converter_exit_code": converted.returncode,
                        "report_sha256": hash_file(report / "raw.jsonl", store.limits.input_bytes),
                        "raw_traces": [{"path": traces[0].relative_to(bundle).as_posix(),
                                        "sha256": hash_file(traces[0], store.limits.input_bytes)}]},
        }
        manifest_path = bundle / "manifest.json"
        manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
        capture = store.import_trace(report, manifest_path=manifest_path)
    findings = []
    for event in capture.compilations:
        if event.recompilation != "confirmed":
            continue
        for reason in event.reasons:
            findings.append({"file": event.source.captured_path, "line": event.source.first_line,
                             "function": event.source.function, "reason": reason.summary, "evidence_id": reason.evidence_id})
    return {**capture_summary(capture), "findings": findings, "source_sha256": original, "process_exit_code": run.returncode}
