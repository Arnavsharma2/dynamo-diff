import * as vscode from 'vscode';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash } from 'node:crypto';

const exec = promisify(execFile);
type Finding = { file: string | null; line: number | null; function: string | null; reason: string };
type Recording = { capture_id: string; findings: Finding[]; source_sha256: string; process_exit_code: number; counts: Record<string, number> };
type PythonApi = { environments: {
    getActiveEnvironmentPath(resource: vscode.Uri): { id: string };
    resolveEnvironment(env: { id: string }): Promise<{ executable?: { uri?: vscode.Uri } } | undefined>;
} };

async function selectedPython(uri: vscode.Uri): Promise<string | undefined> {
    const extension = vscode.extensions.getExtension<PythonApi>('ms-python.python');
    if (!extension) { return; }
    const { environments } = await extension.activate();
    const selected = environments.getActiveEnvironmentPath(uri);
    return (await environments.resolveEnvironment(selected))?.executable?.uri?.fsPath;
}

export async function interpreters(uri: vscode.Uri): Promise<{ analyzer: string; workload: string }> {
    const configured = vscode.workspace.getConfiguration('dynamoDiff', uri).get<string>('pythonPath');
    const selected = await selectedPython(uri);
    const workload = selected || configured || (process.platform === 'win32' ? 'python' : 'python3');
    return { analyzer: configured || workload, workload };
}

async function prepare(python: string): Promise<boolean> {
    const probe = 'from dynamo_diff.record import record; import importlib.metadata as m; assert m.version("tlparse") == "0.4.3"';
    try {
        await exec(python, ['-I', '-c', probe]);
        return true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            throw new Error('Choose an installed Python interpreter or set Dynamo Diff: Python Path.');
        }
    }
    const choice = await vscode.window.showInformationMessage(
        'Install the Dynamo Diff capture tools into ' + python + '?', { modal: true }, 'Install');
    if (choice !== 'Install') { return false; }
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Installing Dynamo Diff capture tools' },
        () => exec(python, ['-I', '-m', 'pip', 'install', 'dynamo-diff[capture]==0.2.0'], { timeout: 180_000 }));
    return true;
}

function record(python: string, args: string[], cwd: string, output: vscode.OutputChannel, token: vscode.CancellationToken): Promise<Recording> {
    if (token.isCancellationRequested) { throw new vscode.CancellationError(); }
    return new Promise((resolve, reject) => {
        const child = spawn(python, ['-I', '-m', 'dynamo_diff.cli', ...args], {
            cwd, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
        });
        const stop = (signal: NodeJS.Signals) => {
            if (!child.pid) { return; }
            if (process.platform === 'win32') {
                spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }).on('error', () => child.kill());
            } else {
                try { process.kill(-child.pid, signal); } catch { /* already exited */ }
            }
        };
        let escalation: NodeJS.Timeout | undefined;
        const cancel = token.onCancellationRequested(() => {
            stop('SIGINT');
            escalation = setTimeout(() => stop('SIGKILL'), 1500);
        });
        let tail = '';
        const chunks: Buffer[] = [];
        let bytes = 0;
        child.stdout.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes <= 32 * 1024 * 1024) { chunks.push(chunk); } else { stop('SIGKILL'); }
        });
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
            output.append(chunk);
            tail = (tail + chunk).slice(-3000);
        });
        child.once('error', reject);
        child.once('close', code => {
            cancel.dispose();
            clearTimeout(escalation);
            if (token.isCancellationRequested) { reject(new vscode.CancellationError()); return; }
            if (bytes > 32 * 1024 * 1024) { reject(new Error('Capture receipt exceeds the editor size limit.')); return; }
            if (code !== 0) {
                output.show(true);
                let message = tail.trim().split('\n').pop() || 'Recording failed. See Dynamo Diff output.';
                try { message = JSON.parse(message).error.message; } catch { /* plain stderr */ }
                reject(new Error(message)); return;
            }
            try { resolve(JSON.parse(Buffer.concat(chunks).toString()) as Recording); }
            catch { reject(new Error('Invalid capture receipt. See Dynamo Diff output.')); }
        });
    });
}

export function recorder(context: vscode.ExtensionContext, remember: (id: string, label: string, entry: string) => Promise<string | undefined>) {
    const problems = vscode.languages.createDiagnosticCollection('Dynamo Diff');
    const output = vscode.window.createOutputChannel('Dynamo Diff');
    context.subscriptions.push(problems, output, vscode.workspace.onDidChangeTextDocument(e => {
        if (e.contentChanges.length) { problems.delete(e.document.uri); }
    }));
    let running = false;
    return async () => {
        if (!vscode.workspace.isTrusted) { throw new Error('Trust the workspace before running a script.'); }
        const doc = vscode.window.activeTextEditor?.document;
        if (!doc || doc.uri.scheme !== 'file' || !doc.fileName.endsWith('.py')) { throw new Error('Open a local Python script first.'); }
        if (running) { throw new Error('A recording is already running.'); }
        running = true;
        try {
            if (doc.isDirty && !await doc.save()) { return; }
            const { analyzer, workload } = await interpreters(doc.uri);
            if (!await prepare(analyzer)) { return; }
            const cwd = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath || path.dirname(doc.fileName);
            const store = vscode.workspace.getConfiguration('dynamoDiff', doc.uri).get<string>('storePath') ||
                vscode.Uri.joinPath(context.storageUri ?? context.globalStorageUri, 'captures').fsPath;
            const script = await fs.realpath(doc.fileName);
            output.clear();
            output.appendLine('Recording ' + script);
            problems.clear();
            const receipt = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Recording ' + path.basename(script), cancellable: true },
                (_, token) => record(analyzer, ['--store', path.resolve(cwd, store), 'record', '--python', workload, script], cwd, output, token));
            const previous = await remember(receipt.capture_id, path.basename(script) + ' · ' + new Date().toLocaleString(), script);
            const diagnostics: vscode.Diagnostic[] = [];
            const digest = createHash('sha256').update(await fs.readFile(script)).digest('hex');
            for (const item of receipt.findings) {
                const message = (item.function || 'Function') + ' recompiled: ' + item.reason;
                output.appendLine((item.file || 'Unknown source') + ':' + (item.line || '?') + ' — ' + message);
                if (item.file === script && item.line && item.line <= doc.lineCount && item.line > 0 && !doc.isClosed && !doc.isDirty && digest === receipt.source_sha256) {
                    const diagnostic = new vscode.Diagnostic(doc.lineAt(item.line - 1).range, message, vscode.DiagnosticSeverity.Information);
                    diagnostic.source = 'Dynamo Diff';
                    diagnostics.push(diagnostic);
                }
            }
            problems.set(doc.uri, diagnostics);
            const count = receipt.counts.confirmed_recompilation_identities;
            const status = count + ' confirmed recompile' + (count === 1 ? '' : 's') + '.';
            const choices = [...(diagnostics.length ? ['Show Problems'] : []), 'Show Output', ...(previous ? ['Compare with Previous Run'] : [])];
            const prompt = receipt.process_exit_code ? vscode.window.showWarningMessage('Script exited with code ' + receipt.process_exit_code + '. ' + status, ...choices)
                : vscode.window.showInformationMessage(status, ...choices);
            void prompt.then(choice => {
                if (choice === 'Show Problems') { return vscode.commands.executeCommand('workbench.actions.view.problems'); }
                if (choice === 'Show Output') { output.show(); }
                if (choice === 'Compare with Previous Run') { return vscode.commands.executeCommand('dynamoDiff.compareCaptures', { baselineId: previous, candidateId: receipt.capture_id }); }
            });
            return receipt;
        } finally { running = false; }
    };
}
