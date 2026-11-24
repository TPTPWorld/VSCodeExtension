import * as vscode from 'vscode';

/**
 * Adds a warning diagnostic at a JJParser-reported source location.
 * The squiggle and diagnostic message are cleared on document edit or before
 * each new pretty-printer run.
 */
export function setJJParserErrorDiagnostic(
  diagnostics: vscode.DiagnosticCollection,
  document: vscode.TextDocument,
  range: vscode.Range,
  message: string
): void {
  const diagnostic = new vscode.Diagnostic(range, message, vscode.DiagnosticSeverity.Warning);
  diagnostic.source = 'TPTP pretty-printer (JJParser)';
  diagnostics.set(document.uri, [diagnostic]);
}

export async function revealJJParserErrorLocation(
  document: vscode.TextDocument,
  position: vscode.Position
): Promise<void> {
  const range = new vscode.Range(position, position);
  const editor = await vscode.window.showTextDocument(document, {
    preview: false,
    selection: range,
  });
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}
