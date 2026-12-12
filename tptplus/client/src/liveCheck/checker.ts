import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';
import type { LiveCheckParams, LiveCheckResult, LiveDiagnostic } from '../../../protocol/liveCheck';
import { provideFormulaNameQuickFixes } from './formulaNameQuickFixes';

const CHECK_DELAY_MS = 120;
const CONFIGURATION = 'tptpLanguageServer';
const SELECTOR: vscode.DocumentSelector = [
  { language: 'tptp', scheme: 'file' },
  { language: 'tptp', scheme: 'untitled' },
];

interface DocumentCheck {
  document: vscode.TextDocument;
  version: number;
  result?: LiveCheckResult;
  visibleReports?: LiveDiagnostic[];
  checkTimer?: ReturnType<typeof setTimeout>;
  request?: vscode.CancellationTokenSource;
  manualDiagnostics?: readonly vscode.Diagnostic[];
}

function asDiagnostic(document: vscode.TextDocument, report: LiveDiagnostic): vscode.Diagnostic {
  let start = document.positionAt(report.start);
  let end = document.positionAt(report.end);
  if (start.isEqual(end)) {
    const line = document.lineAt(start.line);
    if (start.character < line.text.length) {
      const length = (line.text.codePointAt(start.character) ?? 0) > 0xffff ? 2 : 1;
      end = end.translate(0, length);
    } else if (start.character > 0) {
      const last = line.text.charCodeAt(start.character - 1);
      start = start.translate(0, last >= 0xdc00 && last <= 0xdfff && start.character > 1 ? -2 : -1);
    }
  }
  const severity = report.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
  const diagnostic = new vscode.Diagnostic(new vscode.Range(start, end), report.message, severity);
  diagnostic.source = 'TPTP';
  diagnostic.code = report.code;
  return diagnostic;
}

export function registerLiveChecker(client: LanguageClient, clientReady: Promise<void>) {
  const diagnostics = vscode.languages.createDiagnosticCollection('tptpAntlr');
  const checks = new Map<vscode.TextDocument, DocumentCheck>();
  let status: vscode.LanguageStatusItem | undefined;

  function updateStatus(): void {
    const document = vscode.window.activeTextEditor?.document;
    const limited = document && checks.get(document)?.result?.limited;
    if (limited) {
      status ??= vscode.languages.createLanguageStatusItem('tptp.liveCheck', SELECTOR);
      status.text = 'TPTP live check paused';
      status.detail = limited;
      status.command = { command: 'tptp.parseWithAntlr', title: 'Run a full syntax check' };
    } else {
      status?.dispose();
      status = undefined;
    }
  }

  function render(check: DocumentCheck): void {
    const { document, result, manualDiagnostics } = check;
    if (document.isClosed || document.version !== check.version || (!result && !manualDiagnostics)) return;

    const reports = result?.diagnostics.filter(report => !manualDiagnostics || report.severity === 'warning') ?? [];
    const configuredLimit = vscode.workspace.getConfiguration(CONFIGURATION, document.uri).get<number>('maxNumberOfProblems', 100);
    const limit = Number.isFinite(configuredLimit) ? Math.max(0, Math.floor(configuredLimit)) : 100;
    reports.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning') || a.start - b.start);
    const manual = manualDiagnostics ?? [];
    const visibleReports = reports.slice(0, Math.max(0, limit - manual.length));
    check.visibleReports = visibleReports;
    diagnostics.set(document.uri, [
      ...manual.slice(0, limit),
      ...visibleReports.map(report => asDiagnostic(document, report)),
    ]);
    updateStatus();
  }

  function accept(check: DocumentCheck, result: LiveCheckResult): void {
    check.result = result;
    render(check);
  }

  function stop(check: DocumentCheck): void {
    clearTimeout(check.checkTimer);
    check.request?.cancel();
  }

  async function run(check: DocumentCheck): Promise<void> {
    const { document, version } = check;
    const request = new vscode.CancellationTokenSource();
    check.request = request;
    const current = () => checks.get(document) === check && document.version === version &&
      !document.isClosed && !request.token.isCancellationRequested;
    try {
      await clientReady;
      if (!current()) return;
      const params: LiveCheckParams = { uri: document.uri.toString(), version };
      const result = await client.sendRequest<LiveCheckResult | null>('tptp/liveCheck', params, request.token);
      if (current() && result?.version === version) {
        accept(check, result);
      }
    } catch {
      if (current()) accept(check, { version, diagnostics: [], limited: 'The language server could not run the live check.' });
    } finally {
      check.request = undefined;
      request.dispose();
    }
  }

  function schedule(document: vscode.TextDocument): DocumentCheck | undefined {
    if (vscode.languages.match(SELECTOR, document) === 0 || document.isClosed) return;
    const previous = checks.get(document);
    if (previous) stop(previous);
    const check: DocumentCheck = { document, version: document.version };
    checks.set(document, check);
    // Leave the published diagnostics visible until a new result replaces them.
    check.checkTimer = setTimeout(() => void run(check), CHECK_DELAY_MS);
    updateStatus();
    return check;
  }

  const events = vscode.Disposable.from(
    vscode.languages.registerHoverProvider(SELECTOR, {
      provideHover(document, position) {
        const check = checks.get(document);
        if (check?.version !== document.version) return;
        const offset = document.offsetAt(position);
        const report = check.visibleReports?.find(report => report.hoverMessage && report.start <= offset && offset < report.end);
        if (!report?.hoverMessage) return;
        const range = new vscode.Range(document.positionAt(report.start), document.positionAt(report.end));
        return new vscode.Hover(new vscode.MarkdownString(report.hoverMessage), range);
      },
    }),
    vscode.languages.registerCodeActionsProvider(SELECTOR, {
      provideCodeActions(document, range, context) {
        if (checks.get(document)?.result?.version !== document.version) return [];
        return provideFormulaNameQuickFixes(document, range, context);
      },
    }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    vscode.workspace.onDidOpenTextDocument(document => schedule(document)),
    vscode.workspace.onDidChangeTextDocument(event => {
      if (event.contentChanges.length > 0) schedule(event.document);
    }),
    vscode.window.onDidChangeActiveTextEditor(updateStatus),
    vscode.workspace.onDidCloseTextDocument(document => {
      const check = checks.get(document);
      if (!check) return;
      stop(check);
      checks.delete(document);
      diagnostics.delete(document.uri);
      updateStatus();
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      for (const check of checks.values()) {
        if (event.affectsConfiguration(`${CONFIGURATION}.maxNumberOfProblems`, check.document.uri)) render(check);
      }
    }),
  );

  for (const document of vscode.workspace.textDocuments) schedule(document);

  return {
    showManualDiagnostics(document: vscode.TextDocument, reports: readonly vscode.Diagnostic[]): void {
      const check = checks.get(document) ?? schedule(document);
      if (!check) return;
      check.manualDiagnostics = reports;
      render(check);
    },
    dispose(): void {
      events.dispose();
      for (const check of checks.values()) stop(check);
      checks.clear();
      diagnostics.dispose();
      status?.dispose();
    },
  };
}
