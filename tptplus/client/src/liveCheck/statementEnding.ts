import * as vscode from 'vscode';

const AT_STATEMENT_HEAD = /(?:^|[^\w$'`])(fof|cnf|tff|tcf|thf|tpi|include)\s*$/;
const TOKENS = /\/\*[\s\S]*?(?:\*\/|$)|%[^\r\n]*|'(?:\\.|[^'\\\r\n])*'|"(?:\\.|[^"\\\r\n])*"|\S/g;
const FINISH_CONTEXT = 'tptp.canMovePastStatement';

function scanPrefix(prefix: string) {
  let depth = 0;
  let last = '';
  let previous = '';
  let lastEnd = 0;
  for (const match of prefix.matchAll(TOKENS)) {
    const token = match[0];
    if (token.startsWith('/*')) {
      if (!token.endsWith('*/')) return;
      continue;
    }
    if (token.startsWith('%')) {
      if (match.index! + token.length === prefix.length) return;
      continue;
    }
    if (token === '"' || token === "'") return;
    if (token === '(' || token === '[' || token === '{') depth++;
    if (token === ')' || token === ']' || token === '}') depth = Math.max(0, depth - 1);
    previous = last;
    last = token;
    lastEnd = match.index! + token.length;
  }
  return { depth, last, previous, lastEnd };
}

function canStartStatement(source: string, open: number): boolean {
  const head = AT_STATEMENT_HEAD.exec(source.slice(0, open));
  if (!head) return false;
  const prefix = source.slice(0, head.index + head[0].indexOf(head[1]));
  const scan = scanPrefix(prefix);
  return scan?.depth === 0 && (!scan.last || (scan.previous === ')' && scan.last === '.') ||
    /[\r\n]/.test(prefix.slice(scan.lastEnd)));
}

function moveEnding(ending: number, changes: readonly vscode.TextDocumentContentChangeEvent[]): number | undefined {
  let shift = 0;
  for (const change of changes) {
    // VS Code can overtype the native closing parenthesis by replacing it with itself.
    if (change.rangeOffset === ending && change.rangeLength === 1 && change.text === ')') continue;
    if (change.rangeOffset + change.rangeLength <= ending) {
      shift += change.text.length - change.rangeLength;
    } else if (change.rangeOffset < ending + 2) {
      return undefined;
    }
  }
  return ending + shift;
}

interface EndingEdit {
  offset: number;
  length: number;
  text: string;
  ending?: number;
}

export function registerStatementEndings(): vscode.Disposable {
  const endings = new Map<vscode.TextDocument, number[]>();
  const pendingEdits = new Map<vscode.TextDocument, EndingEdit>();
  let canFinish = false;

  function editEnding(editor: vscode.TextEditor, planned: EndingEdit): void {
    const document = editor.document;
    const range = new vscode.Range(document.positionAt(planned.offset), document.positionAt(planned.offset + planned.length));
    pendingEdits.set(document, planned);
    const resetPending = () => {
      if (pendingEdits.get(document) === planned) pendingEdits.delete(document);
    };
    void editor.edit(edit => edit.replace(range, planned.text), { undoStopBefore: false, undoStopAfter: false })
      .then(applied => { if (!applied) resetPending(); }, resetPending);
  }

  function endingAtCaret(editor: vscode.TextEditor | undefined): number | undefined {
    if (editor?.document.languageId !== 'tptp' || editor.selections.length !== 1 || !editor.selection.isEmpty) return;
    const caret = editor.document.offsetAt(editor.selection.active);
    return endings.get(editor.document)?.find(ending => caret === ending || caret === ending + 1);
  }

  function updateContext(): void {
    const next = endingAtCaret(vscode.window.activeTextEditor) !== undefined;
    if (next === canFinish) return;
    canFinish = next;
    void vscode.commands.executeCommand('setContext', FINISH_CONTEXT, next);
  }

  const events = vscode.Disposable.from(
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges, reason }) => {
      if (document.languageId !== 'tptp' || contentChanges.length === 0) return;
      const editor = vscode.window.activeTextEditor;
      const latest = endings.get(document) ?? [];
      const mapped = latest.flatMap(ending => moveEnding(ending, contentChanges) ?? []);
      const pending = pendingEdits.get(document);
      pendingEdits.delete(document);
      const change = contentChanges.length === 1 ? contentChanges[0] : undefined;
      if (pending?.ending !== undefined && change?.text === pending.text && change.rangeLength === pending.length &&
        change.rangeOffset === pending.offset) {
        mapped.push(pending.ending);
      }
      if (mapped.length) endings.set(document, mapped);
      else endings.delete(document);
      updateContext();

      if (!change || change.rangeLength !== 0 || reason !== undefined || editor?.document !== document ||
        editor.selections.length !== 1 || pending !== undefined) return;

      const positionAtEdit = document.positionAt(change.rangeOffset);
      const linePrefix = document.lineAt(positionAtEdit.line).text.slice(0, positionAtEdit.character);
      if (change.text === '()' && AT_STATEMENT_HEAD.test(linePrefix) &&
        canStartStatement(document.getText(), change.rangeOffset)) {
        // The native auto-closing pair supplies the parenthesis and keeps its overtype behavior.
        const afterClose = change.rangeOffset + 2;
        const position = document.positionAt(afterClose);
        if (document.getText(new vscode.Range(position, position.translate(0, 1))) === '.') {
          endings.set(document, [...mapped, afterClose - 1]);
          updateContext();
          return;
        }
        editEnding(editor, { offset: afterClose, length: 0, text: '.', ending: afterClose - 1 });
      } else if (change.text === ')' && latest.includes(change.rangeOffset) &&
        vscode.workspace.getConfiguration('editor', document.uri).get<string>('autoClosingOvertype', 'auto') !== 'never' &&
        scanPrefix(document.getText().slice(0, change.rangeOffset))?.depth === 1) {
        // VS Code stops overtyping a native pair when it becomes multiline. A
        // closing parenthesis needed by a nested call still belongs in the text.
        editEnding(editor, { offset: change.rangeOffset + 1, length: 1, text: '', ending: change.rangeOffset });
      } else if (change.text === '.' && latest.includes(change.rangeOffset - 1)) {
        // Typing the generated period leaves the typed period in place and removes
        // its duplicate. The caret is then already beyond the statement ending.
        editEnding(editor, { offset: change.rangeOffset + 1, length: 1, text: '' });
      }
    }),
    vscode.window.onDidChangeTextEditorSelection(updateContext),
    vscode.window.onDidChangeActiveTextEditor(updateContext),
    vscode.workspace.onDidCloseTextDocument(document => {
      endings.delete(document);
      pendingEdits.delete(document);
      updateContext();
    }),
    vscode.commands.registerTextEditorCommand('tptp.movePastStatement', editor => {
      const ending = endingAtCaret(editor);
      if (ending === undefined) return;
      const position = editor.document.positionAt(ending + 2);
      editor.selection = new vscode.Selection(position, position);
      updateContext();
    }),
  );

  return new vscode.Disposable(() => {
    events.dispose();
    endings.clear();
    pendingEdits.clear();
    if (canFinish) void vscode.commands.executeCommand('setContext', FINISH_CONTEXT, false);
  });
}
