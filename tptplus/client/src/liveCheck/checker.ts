import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';
import type { LiveCheckParams, LiveCheckResult, LiveDiagnostic, LiveStatement } from '../../../protocol/liveCheck';
import { provideFormulaNameQuickFixes } from './formulaNameQuickFixes';

const CHECK_DELAY_MS = 120;
const DEFAULT_IDLE_SECONDS = 3;
const CONFIGURATION = 'tptpLanguageServer';
const SELECTOR: vscode.DocumentSelector = [
  { language: 'tptp', scheme: 'file' },
  { language: 'tptp', scheme: 'untitled' },
];

interface DocumentCheck {
  document: vscode.TextDocument;
  version: number;
  result?: LiveCheckResult;
  checkTimer?: ReturnType<typeof setTimeout>;
  idleTimer?: ReturnType<typeof setTimeout>;
  request?: vscode.CancellationTokenSource;
  editedOffsets: number[];
  caretVisits: number[][];
  drafts: Set<LiveStatement>;
  lastActivity: number;
  manualDiagnostics?: readonly vscode.Diagnostic[];
}

function containsCaret(statement: LiveStatement, offset: number): boolean {
  return offset >= statement.start && offset <= statement.editingEnd;
}

function editOffsets(changes: readonly vscode.TextDocumentContentChangeEvent[]): number[] {
  let shift = 0;
  return [...changes].sort((a, b) => a.rangeOffset - b.rangeOffset).map(change => {
    const offset = change.rangeOffset + shift;
    shift += change.text.length - change.rangeLength;
    return offset;
  });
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
  let activeEditor = vscode.window.activeTextEditor;

  function updateStatus(): void {
    const limited = activeEditor && checks.get(activeEditor.document)?.result?.limited;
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
    const { document, result, drafts, manualDiagnostics } = check;
    if (document.isClosed || document.version !== check.version) return;

    const reports = result?.statements.flatMap(statement => statement.diagnostics.filter(report =>
      (!drafts.has(statement) || report.showWhileTyping) && (!manualDiagnostics || report.severity === 'warning')
    )) ?? [];
    const configuredLimit = vscode.workspace.getConfiguration(CONFIGURATION, document.uri).get<number>('maxNumberOfProblems', 100);
    const limit = Number.isFinite(configuredLimit) ? Math.max(0, Math.floor(configuredLimit)) : 100;
    reports.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning') || a.start - b.start);
    const manual = manualDiagnostics ?? [];
    diagnostics.set(document.uri, [
      ...manual.slice(0, limit),
      ...reports.slice(0, Math.max(0, limit - manual.length)).map(report => asDiagnostic(document, report)),
    ]);
    updateStatus();
  }

  function finishDrafts(check: DocumentCheck): void {
    clearTimeout(check.idleTimer);
    check.idleTimer = undefined;
    check.editedOffsets = [];
    check.caretVisits = [];
    check.drafts.clear();
  }

  function scheduleIdle(check: DocumentCheck): void {
    clearTimeout(check.idleTimer);
    const seconds = vscode.workspace.getConfiguration(CONFIGURATION, check.document.uri)
      .get<number>('liveCheckIdleSeconds', DEFAULT_IDLE_SECONDS);
    const idleMs = Number.isFinite(seconds) ? Math.max(0, Math.min(seconds, 3600)) * 1000 : DEFAULT_IDLE_SECONDS * 1000;
    const remaining = check.lastActivity + idleMs - Date.now();
    if (remaining <= 0) {
      finishDrafts(check);
      render(check);
      return;
    }
    check.idleTimer = setTimeout(() => {
      finishDrafts(check);
      render(check);
    }, remaining);
  }

  function caretOffsets(editor: vscode.TextEditor): number[] {
    return editor.selections.map(selection => editor.document.offsetAt(selection.active));
  }

  function accept(check: DocumentCheck, result: LiveCheckResult): void {
    check.result = result;
    if (check.editedOffsets.length > 0 && activeEditor?.document === check.document) {
      const visits = [...check.caretVisits, caretOffsets(activeEditor)];
      for (const statement of result.statements) {
        if (check.editedOffsets.some(offset => containsCaret(statement, offset)) &&
          visits.every(offsets => offsets.some(offset => containsCaret(statement, offset)))) {
          check.drafts.add(statement);
        }
      }
    }
    check.editedOffsets = [];
    check.caretVisits = [];
    render(check);
  }

  function stop(check: DocumentCheck): void {
    clearTimeout(check.checkTimer);
    finishDrafts(check);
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
      if (current()) accept(check, { version, statements: [], limited: 'The language server could not run the live check.' });
    } finally {
      check.request = undefined;
      request.dispose();
    }
  }

  function schedule(document: vscode.TextDocument, editedOffsets: number[] = []): DocumentCheck | undefined {
    if (vscode.languages.match(SELECTOR, document) === 0 || document.isClosed) return;
    const previous = checks.get(document);
    if (previous) stop(previous);
    const check: DocumentCheck = {
      document,
      version: document.version,
      editedOffsets,
      caretVisits: [],
      drafts: new Set(),
      lastActivity: Date.now(),
    };
    checks.set(document, check);
    diagnostics.delete(document.uri);
    if (editedOffsets.length) scheduleIdle(check);
    check.checkTimer = setTimeout(() => void run(check), CHECK_DELAY_MS);
    updateStatus();
    return check;
  }

  function leave(document: vscode.TextDocument): void {
    const check = checks.get(document);
    if (!check) return;
    finishDrafts(check);
    render(check);
  }

  const events = vscode.Disposable.from(
    vscode.languages.registerCodeActionsProvider(SELECTOR, {
      provideCodeActions: provideFormulaNameQuickFixes,
    }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    vscode.workspace.onDidOpenTextDocument(document => schedule(document)),
    vscode.workspace.onDidChangeTextDocument(event => {
      if (event.contentChanges.length === 0) return;
      const offsets = activeEditor?.document === event.document ? editOffsets(event.contentChanges) : [];
      schedule(event.document, offsets);
    }),
    vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => {
      if (textEditor !== activeEditor) return;
      const check = checks.get(textEditor.document);
      if (!check || check.version !== textEditor.document.version) return;
      const offsets = caretOffsets(textEditor);
      if (!check.result && check.editedOffsets.length > 0) {
        check.caretVisits.push(offsets);
      } else {
        const count = check.drafts.size;
        for (const draft of check.drafts) {
          if (!offsets.some(offset => containsCaret(draft, offset))) check.drafts.delete(draft);
        }
        if (count !== check.drafts.size) render(check);
      }
      if (check.editedOffsets.length || check.drafts.size) {
        check.lastActivity = Date.now();
        scheduleIdle(check);
      }
    }),
    vscode.window.onDidChangeActiveTextEditor(editor => {
      const previous = activeEditor;
      activeEditor = editor;
      if (previous && previous !== editor) leave(previous.document);
      updateStatus();
    }),
    vscode.workspace.onDidSaveTextDocument(leave),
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
        if (event.affectsConfiguration(`${CONFIGURATION}.liveCheckIdleSeconds`, check.document.uri) &&
          (check.drafts.size || check.editedOffsets.length)) scheduleIdle(check);
        if (event.affectsConfiguration(`${CONFIGURATION}.maxNumberOfProblems`, check.document.uri)) render(check);
      }
    }),
  );

  for (const document of vscode.workspace.textDocuments) schedule(document);

  return {
    showManualDiagnostics(document: vscode.TextDocument, reports: readonly vscode.Diagnostic[]): void {
      const check = checks.get(document) ?? schedule(document);
      if (!check) return;
      finishDrafts(check);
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
