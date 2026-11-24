import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';

import type { FormulaRangesParams, FormulaRangesResult, SourceRange } from '../../../protocol/formulaRanges';
import { errorMessage } from '../errorMessage';
import { revealJJParserErrorLocation, setJJParserErrorDiagnostic } from './diagnostics';
import { formatDocument, type PrettyPrintEdit, type PrettyPrintError } from './documentFormatting';
import { formatTptpLocally } from './local';
import { formatTptpRemotely } from './remote';
import {
  isPrettyPrintVersionKnownFormatted,
  markPrettyPrintVersionFormatted
} from './state';

const PRETTY_PRINT_COMMAND = 'tptp.prettyPrint';
const PRETTY_PRINT_RUNNING_CONTEXT_KEY = 'tptp.prettyPrintRunning';

async function setPrettyPrintRunningContext(running: boolean): Promise<void> {
  await vscode.commands.executeCommand(
    'setContext',
    PRETTY_PRINT_RUNNING_CONTEXT_KEY,
    running
  );
}

interface DocumentSnapshot {
  version: number;
  text: string;
  selections: SourceRange[];
}

type ApplyPrettyPrintResult = 'applied' | 'rejected' | 'stale' | 'unchanged';

function captureSnapshot(
  document: vscode.TextDocument,
  selections: readonly vscode.Selection[] = []
): DocumentSnapshot {
  return {
    version: document.version,
    text: document.getText(),
    selections: selections.filter(selection => !selection.isEmpty).map(selection => ({
      start: document.offsetAt(selection.start),
      end: document.offsetAt(selection.end),
    })),
  };
}

async function applyPrettyPrintResult(
  document: vscode.TextDocument,
  snapshot: DocumentSnapshot,
  edits: PrettyPrintEdit[]
): Promise<ApplyPrettyPrintResult> {
  if (document.isClosed || document.version !== snapshot.version) {
    return 'stale';
  }
  if (edits.length === 0) {
    return 'unchanged';
  }

  const workspaceEdit = new vscode.WorkspaceEdit();
  const expectedText: string[] = [];
  let copiedThrough = 0;
  for (const edit of edits) {
    const range = new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end));
    workspaceEdit.replace(document.uri, range, edit.text);
    expectedText.push(snapshot.text.slice(copiedThrough, edit.start), edit.text);
    copiedThrough = edit.end;
  }
  expectedText.push(snapshot.text.slice(copiedThrough));
  if (!await vscode.workspace.applyEdit(workspaceEdit)) {
    return 'rejected';
  }
  return !document.isClosed && document.getText() === expectedText.join('') ? 'applied' : 'stale';
}

function updatedOffset(offset: number, edits: PrettyPrintEdit[]): number {
  let shift = 0;
  for (const edit of edits) {
    if (edit.end > offset) {
      break;
    }
    shift += edit.text.length - (edit.end - edit.start);
  }
  return offset + shift;
}

async function reportPrettyPrintError(
  diagnostics: vscode.DiagnosticCollection,
  document: vscode.TextDocument,
  error: PrettyPrintError,
  edits: PrettyPrintEdit[]
): Promise<void> {
  if (error.kind === 'formatter-error') {
    vscode.window.showErrorMessage(
      `Failed to format TPTP file ${error.formatter === 'remote' ? 'remotely' : 'locally'}: ` +
      error.message
    );
    return;
  }
  let message = error.message;
  if (error.range) {
    const start = document.positionAt(updatedOffset(error.range.start, edits));
    const end = document.positionAt(updatedOffset(error.range.end, edits));
    message = message.replace(/\bLine\s+\d+\s+Char\s+\d+/, `Line ${start.line + 1} Char ${start.character + 1}`);
    setJJParserErrorDiagnostic(diagnostics, document, new vscode.Range(start, end), message);
    await revealJJParserErrorLocation(document, start);
  }
  const detail = error.formatter === 'remote'
    ? `the SystemB4TPTP remote pretty-printer reported ${message}`
    : message;
  vscode.window.showErrorMessage(edits.length > 0
    ? `Formatted the formulas before the error. ${detail}`
    : `Failed to format TPTP file: ${detail}`);
}

async function executePrettyPrint(
  context: vscode.ExtensionContext,
  diagnostics: vscode.DiagnosticCollection,
  document: vscode.TextDocument,
  snapshot: DocumentSnapshot,
  client: LanguageClient,
  clientReady: Promise<void>
): Promise<void> {
  const wholeFile = snapshot.selections.length === 0;
  if (wholeFile && document.version === snapshot.version && isPrettyPrintVersionKnownFormatted(document)) {
    vscode.window.showInformationMessage(
      'The file has not changed since it was last successfully formatted.'
    );
    return;
  }

  diagnostics.delete(document.uri);
  const requestRanges = async (params: FormulaRangesParams): Promise<FormulaRangesResult> => {
    await clientReady;
    return client.sendRequest<FormulaRangesResult>('tptp/formulaRanges', params);
  };
  const getTextRanges = async (text: string) => {
    const ranges = await requestRanges({ text });
    if (!ranges) {
      throw new Error('The language server did not return formula ranges.');
    }
    return ranges;
  };
  const outcome = await formatDocument(snapshot.text, snapshot.selections, {
    getTextRanges,
    getDocumentRanges: async () => (
      await requestRanges({ uri: document.uri.toString(), version: snapshot.version })
      ?? getTextRanges(snapshot.text)
    ),
    formatLocally: sourceText => formatTptpLocally(context, sourceText),
    formatRemotely: formatTptpRemotely,
    onRemoteFallback: localFailureMessage => {
      vscode.window.showWarningMessage(
        `Failed to format TPTP file locally: ${localFailureMessage}. ` +
        'Trying the remote formatter provided by SystemB4TPTP...'
      );
    },
  });

  const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const edits = outcome.edits
    .map(edit => ({ ...edit, text: edit.text.replace(/\r?\n/g, eol) }))
    .filter(edit => snapshot.text.slice(edit.start, edit.end) !== edit.text);
  const applied = await applyPrettyPrintResult(document, snapshot, edits);
  if (applied === 'stale') {
    vscode.window.showWarningMessage(
      'TPTP file changed or was closed while formatting. Please run the pretty-printer again.'
    );
    return;
  }
  if (applied === 'rejected') {
    vscode.window.showErrorMessage('VS Code could not apply the formatted output.');
    return;
  }
  if (outcome.error) {
    await reportPrettyPrintError(diagnostics, document, outcome.error, edits);
    return;
  }
  if (outcome.emptySelection) {
    vscode.window.showInformationMessage('No TPTP formulas overlap the selection.');
    return;
  }
  if (wholeFile) {
    markPrettyPrintVersionFormatted(document);
  }
  const target = wholeFile ? 'TPTP file' : 'Selected TPTP formulas';
  vscode.window.showInformationMessage(applied === 'applied'
    ? `${target} formatted successfully.`
    : wholeFile ? 'TPTP file is already formatted.' : 'Selected TPTP formulas are already formatted.');
}

function createPrettyPrintCommandHandler(
  context: vscode.ExtensionContext,
  diagnostics: vscode.DiagnosticCollection,
  client: LanguageClient,
  clientReady: Promise<void>
): (uri?: vscode.Uri) => Promise<void> {
  let prettyPrintRunning = false;

  return async (uri?: vscode.Uri): Promise<void> => {
    if (prettyPrintRunning) {
      vscode.window.showInformationMessage('The TPTP pretty-printer is already running.');
      return;
    }

    const editor = vscode.window.activeTextEditor;
    const targetUri = uri ?? editor?.document.uri;
    if (!targetUri) {
      vscode.window.showErrorMessage('No TPTP file is currently open.');
      return;
    }

    prettyPrintRunning = true;
    try {
      const targetEditor = editor?.document.uri.toString() === targetUri.toString() ? editor : undefined;
      const document = targetEditor?.document ?? await vscode.workspace.openTextDocument(targetUri);
      const snapshot = captureSnapshot(document, targetEditor?.selections);
      await setPrettyPrintRunningContext(true);
      await executePrettyPrint(context, diagnostics, document, snapshot, client, clientReady);
    } catch (error: unknown) {
      vscode.window.showErrorMessage(`Failed to format TPTP file: ${errorMessage(error)}`);
    } finally {
      prettyPrintRunning = false;
      await setPrettyPrintRunningContext(false);
    }
  };
}

/** Registers the pretty-print command and its diagnostic lifecycle. */
export function registerPrettyPrintCommand(
  context: vscode.ExtensionContext,
  client: LanguageClient,
  clientReady: Promise<void>
): vscode.Disposable {
  const diagnostics = vscode.languages.createDiagnosticCollection('tptpPrettyPrint');
  const commandHandler = createPrettyPrintCommandHandler(context, diagnostics, client, clientReady);

  return vscode.Disposable.from(
    diagnostics,
    vscode.commands.registerCommand(PRETTY_PRINT_COMMAND, commandHandler),
    vscode.workspace.onDidChangeTextDocument(event => {
      diagnostics.delete(event.document.uri);
    })
  );
}
