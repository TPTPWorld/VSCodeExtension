const assert = require('node:assert/strict');
const test = require('node:test');
const { TextDocument } = require('vscode-languageserver-textdocument');

const { findTptpStatementRanges, FormulaRangeIndex } = require('../out/src/parser/formulaRanges');

test('indexes exact statement offsets through trivia, quoted periods, and decimals', async () => {
  const include = "include('Axioms/foo.p').";
  const first = "fof(a,axiom,p('x.y)',1.25) /* ) . */ ).";
  const second = "tff(b,axiom,[.] p).";
  const legacy = "input_formula(c,axiom,p).";
  const source = `% 😀 fake formula fof(fake,axiom,p).\r\n ${include}\r\n${first} ${second}\n  ${legacy}`;
  const ranges = await findTptpStatementRanges(source);
  assert.deepEqual(ranges, [include, first, second, legacy].map((text, index) => ({
    start: source.indexOf(text),
    end: source.indexOf(text) + text.length,
    kind: index === 0 ? 'include' : 'formula',
    complete: true,
  })));
});

test('recovers at the next formula and ignores formula text in an unterminated comment', async () => {
  const source = [
    'fof(missing_period,axiom,p)',
    'fof(missing_close,axiom,(q)',
    'fof(valid,axiom,r).',
    '/* fof(fake,axiom,p).'
  ].join('\n');
  const ranges = await findTptpStatementRanges(source);
  assert.deepEqual(ranges.map(({ start, end, complete }) => [source.slice(start, end), complete]), [
    ['fof(missing_period,axiom,p)', false],
    ['fof(missing_close,axiom,(q)', false],
    ['fof(valid,axiom,r).', true],
  ]);
});

test('uses the requested version immediately and drops closed document entries', async () => {
  const index = new FormulaRangeIndex();
  const uri = 'untitled:formula-ranges';
  const document = TextDocument.create(uri, 'tptp', 1, 'fof(a,axiom,p).');
  index.update(document);
  const first = index.get(document);
  assert.equal(index.get(document), first);

  TextDocument.update(document, [{ text: '\nfof(b,axiom,q' }], 2);
  index.update(document);
  assert.deepEqual(await first, [{ start: 0, end: 15, kind: 'formula', complete: true }]);
  assert.deepEqual(await index.get(document), [{ start: 1, end: 14, kind: 'formula', complete: false }]);

  index.delete(uri);
  const reopened = TextDocument.create(uri, 'tptp', 2, '% comment only');
  assert.deepEqual(await index.get(reopened), []);
  index.delete(uri);
});
