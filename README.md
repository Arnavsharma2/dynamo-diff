# Dynamo Diff

Compare two recorded PyTorch Dynamo runs and inspect the compiler evidence behind the difference. A local Python analyzer powers a CLI, three MCP tools, and a small VS Code extension.

[Install from VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=dynamo-diff.dynamo-diff) · [Python package on PyPI](https://pypi.org/project/dynamo-diff/) · [Setup instructions](docs/INSTALL.md) · [Compatibility](docs/COMPATIBILITY.md)

## Explain recompiles in one run

Open a Python script in VS Code, select its PyTorch interpreter, and run **Dynamo Diff: Explain Recompiles**. Accept the first-run installation prompt to add the analyzer and tlparse. Failed guards appear in Problems at the compiled function in the entry script. All recorded guard reasons also appear in Output. Run again after an edit and choose **Compare with Previous Run**.

From a terminal in your project, install `dynamo-diff[capture]` and run `dynamo-diff record script.py`. Arguments after the script name are passed to the workload. The JSON receipt on stdout includes the capture ID, failed guards and workload exit status. Workload and converter output go to stderr. Use `--python` before the script to select a different workload interpreter.

## What a comparison tells you

- Completed compilations, explicit recompilations, failures, no-graph outcomes, graph breaks, limits, and unknowns stay separate.
- Recorded guard reasons link to immutable artifacts, with hashes and bounded excerpts.
- Source snapshots support conservative matching across ordinary function-body edits and shifted frame IDs. Ambiguous matches stay unresolved.
- Workload declarations and recorded compiler settings are compared before interpreting event deltas.

The tool does not prove an optimization is correct or faster. Several failed guards can belong to one recompilation; fewer compilations can accompany a failure or a compiler limit. These distinctions are part of its [correctness contract](docs/SEMANTICS.md).

## Quick start

Use Python 3.13 for the tested setup. The package declares Python 3.11 or newer; other Python versions have not yet been verified.

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install 'dynamo-diff[mcp]'
.venv/bin/dynamo-diff --version
.venv/bin/dynamo-diff --help
```

Inspecting saved captures requires neither PyTorch nor a GPU. Omit `[mcp]` if you only need the CLI and editor. The Python package is on [PyPI](https://pypi.org/project/dynamo-diff/), and the editor extension is on [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=dynamo-diff.dynamo-diff); follow the [installation guide](docs/INSTALL.md). The `fixtures` extra adds the pinned compiler and converter for generating new captures. [Compatibility](docs/COMPATIBILITY.md) lists the supported trace format; arbitrary PyTorch/tlparse versions are not supported.

## Try the recorded edit

The example scripts and captures are included in the source repository:

```sh
git clone https://github.com/Arnavsharma2/dynamo-diff.git dynamo-diff-examples
.venv/bin/python dynamo-diff-examples/tools/demo.py
```

This imports the bundled before/after captures into a temporary store, checks their expected comparison, and prints a Markdown table. `compute` changes from three completed compilations, including two confirmed recompilations, to one completed compilation with no confirmed recompilation. A new helper remains in candidate totals as an unmatched function. These are captured compiler observations, not a runtime-speed result.

The [recorded example guide](docs/DEMO.md) explains the source edit, comparison and original compiler evidence.

For the retained full Transformers `generate()` case, run `.venv/bin/python dynamo-diff-examples/case_studies/transformers_cache/verify.py`. Early static-cache initialization removes one warm-request recompile while retaining prefill/decode specialization. This inspection also works without PyTorch or Transformers; the case guide separately explains workload regeneration.

To inspect your own converted reports:

```sh
.venv/bin/dynamo-diff import ./baseline-report --manifest ./baseline.json
.venv/bin/dynamo-diff import ./candidate-report --manifest ./candidate.json
.venv/bin/dynamo-diff compare BASELINE_CAPTURE_ID CANDIDATE_CAPTURE_ID --format markdown
.venv/bin/dynamo-diff compare BASELINE_CAPTURE_ID CANDIDATE_CAPTURE_ID --format json
.venv/bin/dynamo-diff evidence CAPTURE_ID EVIDENCE_ID --max-chars 1000
```

Use the IDs returned by import and comparison. `--store /path/to/store` is a global option placed **before** the subcommand; the default is `.dynamo-diff` in the current directory. `analyze CAPTURE_ID`, `source CAPTURE_ID FUNCTION_ID`, and `schema --kind comparison` expose the single-run report, captured source, and public report schema. [Capture instructions](docs/CAPTURING.md) explain manifests and finalization.

## Use from an agent or editor

The MCP server runs locally over stdio:

```sh
.venv/bin/dynamo-diff --store /absolute/path/to/store serve-mcp --allow-root /absolute/path/to/capture-bundles
```

The experimental agent interface exposes `import_trace`, `compare_runs`, and `get_evidence`. The current pilot does not establish improved diagnosis quality or productivity. Imports are restricted to explicitly configured directories. Comparisons and evidence discovery are paginated; original evidence text is fetched only when requested. An agent may send returned data to its configured model provider. Local MCP does not imply local model inference.

The VS Code extension invokes the same CLI using a configured Python executable. Import captures, choose a baseline and candidate, open the comparison table, then navigate to captured source and original evidence through the results tree. [Integration instructions](docs/INTEGRATIONS.md) include MCP configuration, extension installation, and troubleshooting.

## Development

From a repository checkout with its own `.venv`:

```sh
.venv/bin/python -m pip install --require-hashes -r requirements-test.lock
.venv/bin/python -m pip install --no-deps --no-build-isolation -e .
.venv/bin/python -m pytest -q
cd extension
npm ci
npm run compile
```

`requirements-test.lock` pins core, MCP, tests and packaging without PyTorch. `requirements-dev.lock` additionally pins fixture generation. `requirements-case-study.lock` adds the pinned Transformers reproduction. All target Python 3.13. Actual artifact regeneration is separate from ordinary tests and refuses to overwrite retained captures.

See [architecture](docs/ARCHITECTURE.md), [semantics](docs/SEMANTICS.md), [release instructions](docs/RELEASING.md), and the original [project scope](docs/PROJECT_SCOPE.md).

## Validation and limits

Version 0.1.0 includes twelve controlled recorded scenarios, an authored source-edit pair and a [Transformers generation investigation](case_studies/transformers_cache/README.md). The installed-wheel suite passes 96 core tests, both offline demonstrations and twelve evaluation-harness tests. [CI](https://github.com/Arnavsharma2/dynamo-diff/actions/workflows/ci.yml) checks the core on macOS/Linux and the development/installed VS Code extension on Linux. Local macOS editor checks and native visual inspection also passed.

The [processing benchmark](docs/PERFORMANCE.md) measures this tool's import and comparison costs. The [60-attempt diagnostic pilot](benchmarks/agent_pilot/README.md) found no demonstrated end-to-end agent improvement. Application-speed gains and external adoption are unclaimed. Audits are **AI-reviewed**, with independent human review optional under the approved scope. See the [completion audit](docs/COMPLETION_AUDIT.md), [delivery status](docs/STATUS.md) and [release notes](docs/CHANGELOG.md). Version 0.2.0 is available on [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=dynamo-diff.dynamo-diff) and [PyPI](https://pypi.org/project/dynamo-diff/0.2.0/). The [Marketplace publication receipt](artifacts/marketplace-publication-0.2.0.json) records the public package checksum. See the [GitHub release](https://github.com/Arnavsharma2/dynamo-diff/releases/tag/v0.2.0) for the standalone VSIX.

## Local data handling

Import reads saved metadata, source snapshots, and payloads. It does not execute source, guard expressions, shell text, or a workload. Imported data is bounded and content-addressed; evidence hashes detect later changes. No telemetry or automatic uploads are implemented. Traces can still contain private code, paths, and values—choose agent import roots and requested excerpts accordingly.

Original project code is MIT licensed. Captured upstream source retains its original terms; see [third-party notices](docs/THIRD_PARTY_NOTICES.md).
