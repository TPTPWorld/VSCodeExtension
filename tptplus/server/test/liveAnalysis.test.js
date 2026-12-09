const assert = require('node:assert/strict');
const test = require('node:test');
const { CancellationToken } = require('vscode-languageserver/node');
const { analyzeLiveTptp } = require('../out/src/parser/liveAnalysis');
const { analyzeLiveTptpInWorker } = require('../out/src/parser/tptpAntlrWorkerRunner');
const { findTptpStatementRanges } = require('../out/src/parser/formulaRanges');

async function reports(source) {
  const analysis = await analyzeLiveTptp(source);
  return analysis.statements.flatMap(statement => statement.diagnostics.map(diagnostic => ({
    ...diagnostic,
    word: source.slice(diagnostic.start, diagnostic.end),
  })));
}

test('a generated ending leaves the name and role in progress until their commas', async () => {
  const starting = await reports('fof().');
  assert.equal(starting.length, 1);
  assert.match(starting[0].message, /Enter a formula name/);
  assert.equal(starting[0].showWhileTyping, false);
  const [name] = await reports('fof(USA).');
  assert.equal(name.word, 'USA');
  assert.equal(name.code, 'invalid-formula-name');
  assert.equal(name.showWhileTyping, false);

  const committed = await reports('fof(USA,axom,howl(wolf)).');
  const duringTyping = committed.filter(report => report.showWhileTyping);
  assert.deepEqual(duringTyping.map(({ word, severity }) => [word, severity]), [['USA', 'error'], ['axom', 'warning']]);
});

test('makes the full invalid name replaceable and preserves surrounding comments', async () => {
  const [name] = await reports('fof( /* before */ _42HTTP-AppName /* after */ ,');
  assert.equal(name.word, '_42HTTP-AppName');
  assert.equal(name.code, 'invalid-formula-name');
  assert.equal(name.showWhileTyping, true);

  const [fragmented] = await reports('fof(USA /* between */ West,axiom,p).');
  assert.equal(fragmented.code, 'syntax');

  const [unfinishedQuote] = await reports("fof(O'Brien,).");
  assert.equal(unfinishedQuote.code, 'syntax');
});

test('counts user symbols across formulas and skips names, annotations, includes and comments', async () => {
  const source = [
    '% 😀 howl, howls\r',
    'fof(howl,axiom,howl(wolf)).\r',
    'fof(goal,conjecture,howls(wolf),inference(howls,[],[howl])).\r',
    "include('howls',[howls]).",
  ].join('\n');
  const found = await reports(source);
  assert.deepEqual(found.map(({ word, code }) => [word, code]), [['howl', 'singleton'], ['howls', 'singleton']]);
  assert.deepEqual(await reports(source.replace('howls(wolf)', "'howl'(wolf)")), []);
});

test('recognizes old roles, current roles and subroles as well as nested commas', async () => {
  const source = [
    'fof(a,interpretation-domains,! [X,Y] : p(X,Y)).',
    'fof(b,fi_predicates,! [X,Y] : p(X,Y)).',
    "fof('name,with,commas',axiom,! [X,Y] : p(X,Y)).",
  ].join('\n');
  assert.deepEqual(await reports(source), []);
});

test('finds later statements after an unfinished formula with a keyword-shaped name', async () => {
  const broken = 'fof(fof,axiom,p(';
  const next = 'fof(valid,axiom,howl(wolf)).';
  const source = `${broken}\n${next}`;
  const ranges = await findTptpStatementRanges(source);
  assert.deepEqual(ranges.map(({ start, end }) => source.slice(start, end)), [broken, next]);
  const analysis = await analyzeLiveTptpInWorker(source, CancellationToken.None);
  assert.equal(analysis.statements[0].diagnostics[0].code, 'syntax');
  assert.equal(analysis.statements[1].diagnostics[0].code, 'singleton');
});
