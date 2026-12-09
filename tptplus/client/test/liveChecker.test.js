const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { analyzeLiveTptp } = require('../../server/out/src/parser/liveAnalysis');
const { readTptpSyntax } = require('../../server/out/src/parser/tptpAntlrParser');

class Disposable {
  constructor(dispose) { this.dispose = dispose; }
  static from(...items) { return new Disposable(() => items.forEach(item => item.dispose())); }
}

class Position {
  constructor(character) { Object.assign(this, { line: 0, character }); }
  translate(_line, characters) { return new Position(this.character + characters); }
  isEqual(other) { return this.character === other.character; }
}

class Range {
  constructor(start, end) { Object.assign(this, { start, end }); }
  intersection(other) {
    const start = Math.max(this.start.character, other.start.character);
    const end = Math.min(this.end.character, other.end.character);
    return start <= end ? new Range(new Position(start), new Position(end)) : undefined;
  }
}

class Selection extends Range {
  constructor(anchor, active) { super(anchor, active); this.active = active; }
  get isEmpty() { return this.start.isEqual(this.end); }
}

function setup(t, initialText = 'fof') {
  let now = 0;
  const timers = new Map();
  let output = [];
  let idleSeconds = 3;
  let codeActions;
  const subscriptions = new Map();
  const commands = new Map();
  const contexts = new Map();
  const on = name => listener => {
    const list = subscriptions.get(name) ?? new Set();
    subscriptions.set(name, list);
    list.add(listener);
    return new Disposable(() => list.delete(listener));
  };
  const fire = (name, event) => subscriptions.get(name)?.forEach(listener => listener(event));
  const document = {
    text: initialText, version: 1, languageId: 'tptp', isClosed: false, uri: 'untitled:example',
    getText(range) { return range ? this.text.slice(range.start.character, range.end.character) : this.text; },
    lineAt() { return { text: this.text }; },
    positionAt(offset) { return new Position(Math.min(this.text.length, offset)); },
    offsetAt(position) { return position.character; },
  };
  let caret = initialText.length;
  const editor = {
    document,
    get selection() { return new Selection(new Position(caret), new Position(caret)); },
    set selection(selection) { select(selection.active.character); },
    get selections() { return [this.selection]; },
    async edit(callback) {
      callback({
        replace(range, text) { change(range.start.character, range.end.character - range.start.character, text, caret); },
      });
      return true;
    },
  };
  function select(offset, kind) {
    caret = offset;
    fire('selection', { textEditor: editor, kind });
  }
  function change(start, length, text, newCaret) {
    document.text = document.text.slice(0, start) + text + document.text.slice(start + length);
    document.version++;
    caret = newCaret;
    fire('edit', { document, contentChanges: [{ rangeOffset: start, rangeLength: length, text }] });
    select(newCaret);
  }
  const vscode = {
    Disposable, Range, Selection,
    CancellationTokenSource: class {
      token = { isCancellationRequested: false };
      cancel() { this.token.isCancellationRequested = true; }
      dispose() {}
    },
    Diagnostic: class {
      constructor(range, message, severity) { Object.assign(this, { range, message, severity }); }
    },
    DiagnosticSeverity: { Error: 0, Warning: 1 },
    CodeAction: class {
      constructor(title, kind) { Object.assign(this, { title, kind }); }
    },
    CodeActionKind: { QuickFix: 'quickfix' },
    WorkspaceEdit: class {
      replace(uri, range, text) { this.replacement = { uri, range, text }; }
    },
    window: {
      activeTextEditor: editor,
      onDidChangeTextEditorSelection: on('selection'),
      onDidChangeActiveTextEditor: on('editor'),
    },
    workspace: {
      textDocuments: [],
      getConfiguration: () => ({ get: (key, fallback) => key === 'liveCheckIdleSeconds' ? idleSeconds : fallback }),
      onDidOpenTextDocument: on('open'),
      onDidChangeTextDocument: on('edit'),
      onDidSaveTextDocument: on('save'),
      onDidCloseTextDocument: on('close'),
      onDidChangeConfiguration: on('config'),
    },
    languages: {
      match: () => 10,
      registerCodeActionsProvider(_selector, provider) {
        codeActions = provider;
        return new Disposable(() => { codeActions = undefined; });
      },
      createDiagnosticCollection: () => ({
        set(_uri, diagnostics) { output = diagnostics; },
        delete() { output = []; },
        dispose() {},
      }),
    },
    commands: {
      registerTextEditorCommand(id, callback) {
        commands.set(id, () => callback(editor));
        return new Disposable(() => commands.delete(id));
      },
      async executeCommand(_command, context, value) { contexts.set(context, value); },
    },
  };
  function load(part) {
    const filename = require.resolve(`../out/liveCheck/${part}`);
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
      module, exports: module.exports,
      require(id) {
        if (id === 'vscode') return vscode;
        if (id === './formulaNameQuickFixes') return load('formulaNameQuickFixes');
        return require(id);
      },
      Date: { now: () => now },
      setTimeout(callback, ms) { const key = Symbol(); timers.set(key, { at: now + ms, callback }); return key; },
      clearTimeout: key => timers.delete(key),
    }, { filename });
    return module.exports;
  }
  return {
    document, change, select, commands, contexts,
    get caret() { return caret; },
    set idleSeconds(value) { idleSeconds = value; },
    get messages() { return Array.from(output, report => report.message); },
    quickFixes(start, end) {
      const range = new Range(document.positionAt(start), document.positionAt(end));
      return codeActions.provideCodeActions(document, range, { diagnostics: output });
    },
    checker(sendRequest) {
      const registration = load('checker').registerLiveChecker({ sendRequest }, Promise.resolve());
      t.after(() => registration.dispose());
    },
    statementEndings() {
      const registration = load('statementEnding').registerStatementEndings();
      t.after(() => registration.dispose());
    },
    async advance(ms) {
      now += ms;
      for (const [key, timer] of timers) {
        if (timer.at <= now) { timers.delete(key); timer.callback(); }
      }
      await new Promise(resolve => setImmediate(resolve));
    },
  };
}

function result(version, { message = 'Enter a formula name', showWhileTyping = false } = {}) {
  return {
    version,
    statements: [{
      start: 0, editingEnd: 5,
      diagnostics: [{ start: 4, end: 5, severity: 'error', code: 'syntax', message, showWhileTyping }],
    }],
  };
}

test('shows the full check at the configured idle time and resets the wait on caret motion', async t => {
  const editor = setup(t);
  editor.idleSeconds = 0.5;
  editor.checker(async (_method, { version }) => result(version));
  editor.change(3, 0, '().', 4);
  await editor.advance(400);
  assert.deepEqual(editor.messages, []);
  editor.select(5, 1);
  await editor.advance(499);
  assert.deepEqual(editor.messages, []);
  await editor.advance(1);
  assert.deepEqual(editor.messages, ['Enter a formula name']);
});

test('any caret movement outside the statement reveals its feedback before the idle time', async t => {
  for (const kind of [1, 2, 3, undefined]) {
    const editor = setup(t);
    editor.checker(async (_method, { version }) => result(version));
    editor.change(3, 0, '().', 4);
    await editor.advance(120);
    assert.deepEqual(editor.messages, []);
    editor.select(6, kind);
    assert.deepEqual(editor.messages, ['Enter a formula name']);
    editor.select(4, kind);
    assert.deepEqual(editor.messages, ['Enter a formula name']);
  }
});

test('leaving and returning while the check is running still finishes the draft', async t => {
  const editor = setup(t);
  editor.checker(async (_method, { version }) => result(version));
  editor.change(3, 0, '().', 4);
  editor.select(6, 1);
  editor.select(4, 1);
  await editor.advance(120);
  assert.deepEqual(editor.messages, ['Enter a formula name']);
});

test('a result for superseded text cannot replace the current name diagnostic', async t => {
  const editor = setup(t);
  let first;
  editor.checker(async (_method, { version }) => version === 2
    ? new Promise(resolve => { first = resolve; })
    : result(version, { message: 'Check the name before this comma', showWhileTyping: true }));
  editor.change(3, 0, '().', 4);
  await editor.advance(120);
  editor.change(4, 0, ',', 5);
  await editor.advance(120);
  first(result(2, { message: 'Old result', showWhileTyping: true }));
  await editor.advance(0);
  assert.deepEqual(editor.messages, ['Check the name before this comma']);
});

test('offers valid formula name edits in order, with unique replacements', async t => {
  const names = [
    ['_42HTTP-AppName__2_', ['http_app_name_2', 'hTTPAppName__2_', 'httpappname__2_', "'_42HTTP-AppName__2_'"]],
    ['USA', ['usa', 'uSA', "'USA'"]],
    ['é_42Foo', ['foo']],
    ['__42?', ["'__42?'"]],
    ['é42', []],
    ["'One' Two\\", ['one_two', 'oneTwo', 'onetwo', "'\\'One\\' Two\\\\'"]],
  ];
  for (const [name, expected] of names) {
    const editor = setup(t, `fof( ${name} ).`);
    const nameStart = 5;
    const nameEnd = nameStart + name.length;
    const analysis = await analyzeLiveTptp(`fof( ${name} ,).`);
    editor.checker(async (_method, { version }) => ({ version, ...analysis }));
    editor.change(nameEnd + 1, 0, ',', nameEnd + 2);
    await editor.advance(120);

    const actions = editor.quickFixes(nameStart, nameEnd);
    assert.deepEqual(Array.from(actions, action => action.edit.replacement.text), expected, name);
    for (const action of actions) {
      const { range, text } = action.edit.replacement;
      assert.equal(action.kind, 'quickfix');
      assert.equal(editor.document.getText(range), name);
      assert.equal((await readTptpSyntax(text, 'name')).errors.length, 0, text);
    }
    assert.equal(editor.quickFixes(nameEnd + 3, nameEnd + 3).length, 0);
  }
});

test('adds a single period after a new statement pair and supports Tab and typing past it', t => {
  const editor = setup(t);
  editor.statementEndings();
  editor.change(3, 0, '()', 4);
  assert.equal(editor.document.text, 'fof().');
  assert.equal(editor.caret, 4);
  assert.equal(editor.contexts.get('tptp.canMovePastStatement'), true);
  editor.commands.get('tptp.movePastStatement')();
  assert.equal(editor.caret, 6);
  editor.change(4, 1, ')', 5);
  editor.change(5, 0, '.', 6);
  assert.equal(editor.document.text, 'fof().');
  assert.equal(editor.caret, 6);
});

test('typing past the outer close works after the statement has become multiline', t => {
  const editor = setup(t);
  editor.statementEndings();
  editor.change(3, 0, '()', 4);
  const body = 'a,axiom,\nhowl(wolf)';
  const closing = 4 + body.length;
  editor.change(4, 0, body, closing);
  editor.change(closing, 0, ')', closing + 1);
  editor.change(closing + 1, 0, '.', closing + 2);
  assert.equal(editor.document.text, `fof(${body}).`);
  assert.equal(editor.caret, closing + 2);
});

test('keeps ordinary closing brackets for a nested call and a statement name in a comment', t => {
  for (const text of ['fof(a,axiom,fof', '% fof', '/* fof', 'other_fof']) {
    const editor = setup(t, text);
    editor.statementEndings();
    editor.change(text.length, 0, '()', text.length + 1);
    assert.equal(editor.document.text, `${text}()`);
  }
});
