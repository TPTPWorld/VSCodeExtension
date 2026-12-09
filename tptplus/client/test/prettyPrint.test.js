const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { formatDocument } = require('../out/prettyPrint/documentFormatting');
const { findTptpStatementRanges } = require('../../server/out/src/parser/formulaRanges');

const first = 'fof(a,axiom,(p)).';
const second = 'fof(b,axiom,(q)).';
const third = 'fof(c,axiom,(r)).';
const malformed = 'fof(bad,axiom,).';
const formattedFirst = 'fof(a,axiom,\n    p ).';
const formattedSecond = 'fof(b,axiom,\n    q ).';
const formattedThird = 'fof(c,axiom,\n    r ).';

function bundledFormatter(t) {
  const runner = path.resolve(__dirname, '../out/prettyPrint/localProcess.js');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tptp-pretty-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const [input, output, errors] = ['input', 'output', 'errors'].map(file => path.join(directory, file));
  return source => {
    fs.writeFileSync(input, source);
    const stdio = [fs.openSync(input, 'r'), fs.openSync(output, 'w'), fs.openSync(errors, 'w')];
    let result;
    try {
      result = spawnSync(process.execPath, [runner], { stdio, timeout: 5000 });
    } finally {
      stdio.forEach(fd => fs.closeSync(fd));
    }
    assert.ifError(result.error);
    if (result.status === 0) {
      return { kind: 'success', output: fs.readFileSync(output, 'utf8') };
    }
    const diagnostic = JSON.parse(fs.readFileSync(errors, 'utf8'));
    assert.equal(diagnostic.kind, 'jjparser');
    return { kind: 'source-error', message: diagnostic.message };
  };
}

function setup(t, source) {
  const format = bundledFormatter(t);
  const inputs = [];
  const dependencies = {
    formatLocally: async input => {
      inputs.push(input);
      return format(input);
    },
    formatRemotely: async () => assert.fail('The local parser result should be sufficient.'),
    getDocumentRanges: () => findTptpStatementRanges(source),
    getTextRanges: findTptpStatementRanges,
  };
  return { inputs, dependencies, run: (selections = []) => formatDocument(source, selections, dependencies) };
}

function applyEdits(source, edits) {
  return edits.slice().reverse().reduce(
    (text, { start, end, text: replacement }) => text.slice(0, start) + replacement + text.slice(end),
    source
  );
}

test('keeps the single-call path for a valid whole file', async t => {
  const source = `${first} ${second}`;
  const { inputs, run, dependencies } = setup(t, source);
  dependencies.getDocumentRanges = async () => assert.fail('The whole-file success path needs no ranges.');
  const result = await run();
  assert.deepEqual(inputs, [source]);
  assert.equal(applyEdits(source, result.edits), `${formattedFirst}\n\n${formattedSecond}\n`);
  assert.equal(result.error, undefined);
});

test('retries once through the last good formula and preserves the exact remainder', async t => {
  const header = "% 😀 Header\r\ninclude( 'Axioms/X.ax' ).\r\n  ";
  const suffix = ` /* π */ ${malformed} \t${third}\r\n`;
  const source = `${header}${first} ${second}${suffix}`;
  const { inputs, run } = setup(t, source);
  const result = await run();
  assert.deepEqual(inputs, [source, `${header}${first} ${second}`]);
  assert.equal(applyEdits(source, result.edits), `${header}${formattedFirst}\n\n${formattedSecond}${suffix}`);
  assert.equal(source.slice(result.error.range.start, result.error.range.end), ')');
  assert.equal(result.error.range.start, source.indexOf(malformed) + malformed.indexOf(')'));
});

test('recovers from missing periods, invalid characters, and errors at EOF', async t => {
  for (const suffix of ['\nfof(b,axiom,q)\n' + third, '`' + third, '\r\nfof(b,axiom,q']) {
    const source = first + suffix;
    const { inputs, run } = setup(t, source);
    const result = await run();
    assert.deepEqual(inputs, [source, first]);
    assert.equal(applyEdits(source, result.edits), formattedFirst + suffix);
    assert.equal(result.error.kind, 'source-error');
  }
});

test('searches shorter prefixes if the first retry still contains an error', async t => {
  const source = [first, malformed, second, third].join('\n');
  const { inputs, run, dependencies } = setup(t, source);
  const format = dependencies.formatLocally;
  dependencies.formatLocally = async input => {
    const outcome = await format(input);
    if (input === source && outcome.kind === 'source-error') {
      return { ...outcome, message: 'SyntaxError: Line 4 Char 4 Token "fof" continuing with "("' };
    }
    return outcome;
  };
  const result = await run();
  assert.equal(inputs[1], [first, malformed, second].join('\n'));
  assert.equal(applyEdits(source, result.edits), formattedFirst + source.slice(first.length));
});

test('keeps the document intact for a first-formula error or an unlocated duplicate name', async t => {
  for (const source of [`${malformed} ${second}`, `${first} fof(a,axiom,q).`]) {
    const { inputs, run } = setup(t, source);
    const result = await run();
    assert.deepEqual(inputs, [source]);
    assert.deepEqual(result.edits, []);
    assert.equal(result.error.kind, 'source-error');
  }
});

test('formats partially selected formulas in a batch and preserves all intervening text', async t => {
  const prefix = `${malformed}\r\n  `;
  const gap = '  % keep spacing here\r\n   ';
  const suffix = `\r\n\r\n${third}\r\n`;
  const source = `${prefix}${first}${gap}${second}${suffix}`;
  const { inputs, run } = setup(t, source);
  const result = await run([{ start: prefix.length + 5, end: source.indexOf(second) + 4 }]);
  assert.deepEqual(inputs, [`${first}\n${second}`]);
  assert.equal(applyEdits(source, result.edits), `${prefix}${formattedFirst}${gap}${formattedSecond}${suffix}`);
  assert.equal(result.error, undefined);
});

test('supports disjoint selections and ignores selections ending at a formula boundary', async t => {
  const source = `${first}\n${malformed}\n${third}`;
  const { inputs, run } = setup(t, source);
  const result = await run([
    { start: source.indexOf(third) + 1, end: source.length },
    { start: 0, end: source.indexOf(malformed) },
    { start: source.indexOf(malformed) + 2, end: source.indexOf(malformed) + 2 },
  ]);
  assert.deepEqual(inputs, [first, third]);
  assert.equal(applyEdits(source, result.edits), `${formattedFirst}\n${malformed}\n${formattedThird}`);
});

test('stops within a selected batch and maps the error back to the document', async t => {
  const header = '% outside the selection\r\n\r\n';
  const gap = '  % keep\n    ';
  const suffix = `${gap}${malformed} ${third}`;
  const source = `${header}${first}${suffix}`;
  const { inputs, run } = setup(t, source);
  const result = await run([{ start: header.length + 3, end: source.length }]);
  assert.deepEqual(inputs, [`${first}\n${malformed}\n${third}`, first]);
  assert.equal(applyEdits(source, result.edits), `${header}${formattedFirst}${suffix}`);
  assert.equal(result.error.range.start, source.indexOf(malformed) + malformed.indexOf(')'));
});

test('a selection of comments, whitespace, or an include runs no formatter', async t => {
  const source = `${first}\n % between\ninclude('x.ax').\n  ${second}`;
  const { inputs, run } = setup(t, source);
  const result = await run([{ start: first.length, end: source.indexOf(second) }]);
  assert.deepEqual(inputs, []);
  assert.deepEqual(result, { edits: [], emptySelection: true });
});
