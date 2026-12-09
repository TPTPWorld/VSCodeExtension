const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const test = require('node:test');
const vm = require('node:vm');

const { findTptpStatementRanges } = require('../../server/out/src/parser/formulaRanges');

function deferred() {
  let resolve;
  const promise = new Promise(complete => { resolve = complete; });
  return { promise, resolve };
}

function setup(source, format, eol = 1) {
  const state = { messages: [], requests: [], workspaceEdits: [], diagnostics: [] };
  const document = {
    version: 1,
    isClosed: false,
    eol,
    uri: { toString: () => 'untitled:pretty-print-test' },
    getText: () => source,
    positionAt(offset) {
      const lines = source.slice(0, offset).split(/\r?\n/);
      return { line: lines.length - 1, character: lines[lines.length - 1].length };
    },
    offsetAt({ line, character }) {
      let offset = 0;
      for (let i = 0; i < line; i++) {
        offset = source.indexOf('\n', offset) + 1;
      }
      return offset + character;
    }
  };
  state.updateText = text => {
    source = text;
    document.version++;
    state.changed({ document });
  };
  const disposable = { dispose() {} };
  const editor = { document, selections: [], revealRange() {} };
  state.select = (start, end) => {
    editor.selections = [{
      start: document.positionAt(start),
      end: document.positionAt(end),
      isEmpty: start === end,
    }];
  };

  const vscode = {
    EndOfLine: { LF: 1, CRLF: 2 },
    DiagnosticSeverity: { Warning: 1 },
    TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
    Range: class { constructor(start, end) { Object.assign(this, { start, end }); } },
    Selection: class { constructor(anchor, active) { Object.assign(this, { anchor, active }); } },
    Diagnostic: class { constructor(range, message) { Object.assign(this, { range, message }); } },
    WorkspaceEdit: class {
      edits = [];
      replace(_uri, range, text) {
        this.edits.push({ start: document.offsetAt(range.start), end: document.offsetAt(range.end), text });
      }
    },
    Disposable: { from: () => disposable },
    window: {
      activeTextEditor: editor,
      async showTextDocument(_document, { selection }) {
        state.revealed = selection.start;
        return editor;
      },
      showInformationMessage: message => state.messages.push(message),
      showWarningMessage: message => state.messages.push(message),
      showErrorMessage: message => state.messages.push(message),
    },
    commands: {
      async executeCommand() {},
      registerCommand(_name, handler) { state.command = handler; return disposable; },
    },
    languages: {
      createDiagnosticCollection: () => ({
        ...disposable,
        delete() { state.diagnostics = []; },
        set(_uri, diagnostics) { state.diagnostics = diagnostics; },
      })
    },
    workspace: {
      onDidChangeTextDocument(handler) { state.changed = handler; return disposable; },
      async applyEdit({ edits }) {
        state.workspaceEdits.push(edits);
        let output = source;
        for (const { start, end, text } of edits.slice().reverse()) {
          output = output.slice(0, start) + text + output.slice(end);
        }
        state.updateText(output);
        return true;
      }
    },
  };

  function loadModule(filename) {
    const module = { exports: {} };
    const requireFromModule = createRequire(filename);
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
      exports: module.exports,
      require(id) {
        if (id === 'vscode') return vscode;
        if (id === './local') return { formatTptpLocally: (_context, text) => format(text) };
        if (id === './diagnostics') return loadModule(requireFromModule.resolve(id));
        return requireFromModule(id);
      },
    }, { filename });
    return module.exports;
  }
  const { registerPrettyPrintCommand } = loadModule(require.resolve('../out/prettyPrint/command'));
  registerPrettyPrintCommand({}, {
    async sendRequest(method, params) {
      assert.equal(method, 'tptp/formulaRanges');
      state.requests.push(params);
      if ('text' in params) return findTptpStatementRanges(params.text);
      return params.version === document.version ? findTptpStatementRanges(source) : null;
    },
  }, Promise.resolve());
  return { document, state };
}

const first = 'fof(a,axiom,(p)).';
const formattedFirst = 'fof(a,axiom,\n    p ).';

test('applies the confirmed prefix with the document line endings and remaps the diagnostic', async () => {
  const suffix = '\r\nfof(b,axiom,).\r\n';
  const { document, state } = setup(first + suffix, async text => text === first
    ? { kind: 'success', output: formattedFirst + '\n' }
    : { kind: 'source-error', message: 'SyntaxError: Line 2 Char 13 Token ")" continuing with "."' }, 2);
  await state.command();

  const formattedCRLF = formattedFirst.replace(/\n/g, '\r\n');
  assert.deepEqual(state.workspaceEdits, [[{ start: 0, end: first.length, text: formattedCRLF }]]);
  assert.equal(document.getText(), formattedCRLF + suffix);
  assert.equal(state.requests[0].version, 1);
  assert.deepEqual(state.diagnostics[0].range.start, { line: 2, character: 12 });
  assert.match(state.diagnostics[0].message, /Line 3 Char 13/);
  assert.deepEqual(state.revealed, { line: 2, character: 12 });
});

test('captures the original selection and discards a result if the document changes', async () => {
  const second = 'fof(b,axiom,q).';
  const source = first + '\n' + second;
  const started = deferred();
  const result = deferred();
  const { document, state } = setup(source, text => {
    started.resolve(text);
    return result.promise;
  });
  state.select(2, 5);
  const pending = state.command();
  state.select(first.length + 2, source.length);
  assert.equal(await started.promise, first);
  state.updateText('% inserted while formatting\n' + source);
  result.resolve({ kind: 'success', output: formattedFirst + '\n' });
  await pending;

  assert.deepEqual(state.workspaceEdits, []);
  assert.equal(document.getText(), '% inserted while formatting\n' + source);
  assert.match(state.messages.at(-1), /changed or was closed while formatting/);
});

test('a successful selection does not mark the document as fully formatted', async () => {
  const second = 'fof(b,axiom,(q)).';
  const formattedSecond = 'fof(b,axiom,\n    q ).';
  const inputs = [];
  const { document, state } = setup(first + '\n' + second, async text => {
    inputs.push(text);
    return {
      kind: 'success',
      output: (text === first ? formattedFirst : formattedFirst + '\n\n' + formattedSecond) + '\n',
    };
  });
  state.select(2, 5);
  await state.command();
  state.select(0, 0);
  await state.command();
  await state.command();

  assert.deepEqual(inputs, [first, formattedFirst + '\n' + second]);
  assert.equal(document.getText(), formattedFirst + '\n\n' + formattedSecond + '\n');
  assert.match(state.messages.at(-1), /has not changed/);
});
