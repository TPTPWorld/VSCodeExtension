import * as vscode from 'vscode';

function replacementsFor(name: string): Set<string> {
  // SyntaxBNF-v10.0.0.2 defines alpha as ASCII letters and adds digits and
  // underscores for alpha_numeric. The first character must be a letter.
  const cleaned = name.replace(/^[^A-Za-z]+/, '').replace(/[^A-Za-z0-9_]/g, '');
  const replacements = new Set<string>();
  if (cleaned) {
    const snakeCase = cleaned
      .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/_+/g, '_')
      .replace(/_$/, '')
      .toLowerCase();
    replacements.add(snakeCase);
    replacements.add(cleaned[0].toLowerCase() + cleaned.slice(1));
    replacements.add(cleaned.toLowerCase());
  }
  // Single-quoted words require printable ASCII, escaping quotes and backslashes.
  if (name && !/[^ -~]/.test(name)) {
    replacements.add(`'${name.replace(/['\\]/g, '\\$&')}'`);
  }
  replacements.delete(name);
  return replacements;
}

export function provideFormulaNameQuickFixes(
  document: vscode.TextDocument,
  range: vscode.Range,
  context: vscode.CodeActionContext
): vscode.CodeAction[] {
  const actions: vscode.CodeAction[] = [];
  for (const diagnostic of context.diagnostics) {
    if (diagnostic.code !== 'invalid-formula-name' || diagnostic.source !== 'TPTP' ||
      !range.intersection(diagnostic.range)) continue;
    for (const replacement of replacementsFor(document.getText(diagnostic.range))) {
      const action = new vscode.CodeAction(`Change formula name to ${replacement}`, vscode.CodeActionKind.QuickFix);
      action.diagnostics = [diagnostic];
      action.edit = new vscode.WorkspaceEdit();
      action.edit.replace(document.uri, diagnostic.range, replacement);
      actions.push(action);
    }
  }
  return actions;
}
