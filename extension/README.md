# Dynamo Diff for VS Code

See why `torch.compile` recompiled a function while your Python script was running.

1. Open a Python file that calls `torch.compile` and select its PyTorch environment in VS Code.
2. Run **Dynamo Diff: Explain Recompiles** from the Command Palette. On first use, choose **Install** to add the analyzer and trace converter to the displayed Python environment.
3. Open **Problems** and select the failed guard to jump to the compiled function in the entry script. **Output → Dynamo Diff** contains the workload logs and findings for other modules.
4. Edit the script and run the command again. **Compare with Previous Run** opens the before/after evidence.

For example, running a statically compiled function on batch sizes 3 and 4 can produce this diagnostic:

```text
forward recompiled: 0/0: tensor 'x' size mismatch at index 0. expected 3, actual 4
```

The command executes the saved file in a trusted workspace, using its workspace folder as the working directory. Entry-file diagnostics clear when you edit. Record a single-process workload with PyTorch 2.14.0 or 2.15.0. For scripts requiring arguments use `dynamo-diff record script.py arg1 arg2` in a terminal.

## Python environments

The selected Python environment runs the workload. To keep the analyzer in a separate environment, install `dynamo-diff[capture]==0.2.0` there and set **Dynamo Diff: Python Path** to its Python executable. Saved report inspection needs only `dynamo-diff` and works without PyTorch or a GPU.

## Compare captures

Use **Dynamo Diff: Import Capture** twice, choosing each report directory and its optional manifest. Run **Compare Captures**, select baseline and candidate, then expand **Dynamo Diff** in Explorer. **Show Comparison Table** displays counts, guard categories and source-match status; **Show Comparison Report** opens the full JSON.

Source and evidence entries open captured virtual documents. Baseline links retain baseline source, even after your working tree changes. The progress notification supports cancellation. A trusted workspace and an installed Python package are required.

The [installation guide](https://github.com/Arnavsharma2/dynamo-diff/blob/codex/dynamo-diff/docs/INSTALL.md#try-the-included-captures) explains how to try the included before/after captures. [Capture instructions](https://github.com/Arnavsharma2/dynamo-diff/blob/codex/dynamo-diff/docs/CAPTURING.md) explain how to record your own supported reports.

## Interpretation and data handling

Counts describe observed compiler behavior. Failed attempts, compiler limits, missing evidence and ambiguous matches constrain conclusions. This extension does not prove an application is fixed, correct, or faster.

The extension invokes the configured Python executable directly without a shell. It has no telemetry or automatic uploads. Traces can contain private source code and local paths; enabling an agent integration can send requested excerpts to that agent's model provider.

Build locally with `npm ci` followed by `npm run package`, then use **Extensions: Install from VSIX...**. [Integration instructions](https://github.com/Arnavsharma2/dynamo-diff/blob/codex/dynamo-diff/docs/INTEGRATIONS.md) include MCP configuration and troubleshooting. Report reproducible problems in the [issue tracker](https://github.com/Arnavsharma2/dynamo-diff/issues).
