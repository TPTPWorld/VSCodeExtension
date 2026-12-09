import type { SourceRange } from '../../../protocol/formulaRanges';
import type { LiveAnalysis, LiveDiagnostic, LiveStatement } from '../../../protocol/liveCheck';
import { indexTptpStatements, type IndexedStatement } from './formulaRanges';
import { createTptpLexer, readTptpSyntax, type AntlrSyntaxError } from './tptpAntlrParser';

export const FORMULA_ROLES = new Set([
  'axiom', 'hypothesis', 'definition', 'assumption', 'lemma', 'theorem', 'corollary',
  'conjecture', 'negated_conjecture', 'plain', 'type', 'interpretation', 'logic', 'unknown',
  'fi_domain', 'fi_functors', 'fi_predicates',
]);

interface SymbolUse extends SourceRange {
  text: string;
  statement: LiveStatement;
}

function syntax(range: SourceRange, message: string, showWhileTyping = false): LiveDiagnostic {
  return { start: range.start, end: range.end, message, severity: 'error', code: 'syntax', showWhileTyping };
}

function errorRange(input: string, error: AntlrSyntaxError, offset: number): SourceRange {
  const token = error.offendingSymbol;
  if (token && token.type !== -1 && token.start >= 0) {
    return { start: offset + token.start, end: offset + token.stop + 1 };
  }
  if (token?.type === -1) {
    return { start: offset + input.length, end: offset + input.length };
  }

  let lineStart = 0;
  for (let line = 1; line < error.line; line++) {
    const newline = input.indexOf('\n', lineStart);
    if (newline < 0) break;
    lineStart = newline + 1;
  }
  const start = Math.min(lineStart + error.column, input.length);
  const characterLength = (input.codePointAt(start) ?? 0) > 0xffff ? 2 : 1;
  return { start: offset + start, end: offset + Math.min(start + characterLength, input.length) };
}

/** Find a replacement range that leaves any surrounding whitespace and comments in place. */
async function editableNameRange(input: string, offset: number): Promise<SourceRange | undefined> {
  const lexer = await createTptpLexer(input);
  lexer.removeErrorListeners();
  const whitespace = /[ \t\r\n]/;
  let range: SourceRange | undefined;
  let segmentStart = 0;

  for (let token = lexer.nextToken(); ; token = lexer.nextToken()) {
    if (token.text === '/' && input.startsWith('/*', token.start)) return;
    const atEnd = token.type === -1;
    if (!atEnd && token.channel === 0) continue;

    let start = segmentStart;
    let end = atEnd ? input.length : token.start;
    while (start < end && whitespace.test(input[start])) start++;
    while (start < end && whitespace.test(input[end - 1])) end--;
    if (start < end) {
      // An edit spanning two fragments would remove the comment between them.
      if (range) return;
      range = { start: offset + start, end: offset + end };
    }
    if (atEnd) return range;
    segmentStart = token.stop + 1;
  }
}

async function checkHeader(
  source: string,
  statement: IndexedStatement,
  nextStart: number,
  diagnostics: LiveDiagnostic[]
): Promise<boolean> {
  const { open, close, commas, end } = statement;
  if (!open || statement.kind !== 'formula') return false;

  const [nameComma, roleComma] = commas;
  const nameEnd = nameComma?.start ?? close?.start ?? nextStart;
  const nameText = source.slice(open.end, nameEnd);
  const name = await readTptpSyntax(nameText, 'name');
  if (name.errors.length > 0) {
    const hasName = nameText.trim() !== '';
    const message = hasName
      ? 'Start a plain formula name with a lowercase letter and use only letters, digits, and underscores. You can also use a single-quoted name or an integer.'
      : 'Enter a formula name, then a comma.';
    const range = hasName ? await editableNameRange(nameText, open.end) : undefined;
    // An unfinished quote can hide the comma or the generated closing parenthesis.
    const hasNameBoundary = range && (nameComma || close || !/[(),]/.test(source.slice(range.start, range.end)));
    diagnostics.push(hasNameBoundary
      ? { ...syntax(range, message, !!nameComma), code: 'invalid-formula-name' }
      : syntax(errorRange(nameText, name.errors[0], open.end), message, !!nameComma));
  } else if (!nameComma) {
    const afterName = close?.start ?? end;
    diagnostics.push(syntax({ start: afterName, end: afterName }, 'Add a comma after the formula name.'));
  }

  if (nameComma) {
    const roleEnd = roleComma?.start ?? close?.start ?? end;
    const roleText = source.slice(nameComma.end, roleEnd);
    const role = await readTptpSyntax(roleText, 'formula_role');
    if (role.errors.length > 0) {
      diagnostics.push(syntax(
        errorRange(roleText, role.errors[0], nameComma.end),
        'Enter a formula role such as axiom or conjecture.',
        !!roleComma
      ));
    } else {
      const token = role.firstToken!;
      if (!FORMULA_ROLES.has(token.text)) {
        diagnostics.push({
          start: nameComma.end + token.start,
          end: nameComma.end + token.stop + 1,
          message: `Unknown formula role '${token.text}'. Use a role such as axiom or conjecture.`,
          severity: 'warning',
          code: 'role',
          showWhileTyping: !!roleComma,
        });
      }
      if (!roleComma) {
        diagnostics.push(syntax({ start: roleEnd, end: roleEnd }, 'Add a comma after the formula role.'));
      }
    }
  }
  return diagnostics.some(diagnostic => diagnostic.severity === 'error');
}

function statementMessage(source: string, statement: IndexedStatement, error: AntlrSyntaxError): string {
  if (!statement.open) return `Add an opening parenthesis after ${statement.head}.`;
  if (error.message.startsWith("missing '.'")) return 'End the statement with a period (.) after the closing parenthesis.';
  if (error.message.startsWith("missing ')'")) return 'Add a closing parenthesis to finish the statement.';
  if (error.offendingSymbol?.type === -1) return 'Finish the statement with its remaining arguments, closing parenthesis and period.';
  if (statement.kind === 'include' && error.offendingSymbol?.text === ')') {
    return "Enter a file name such as 'Axioms/example.ax' in the include statement.";
  }
  const bodyStart = statement.commas[1]?.end;
  const bodyEnd = statement.commas[2]?.start ?? statement.close?.start;
  if (bodyStart !== undefined && bodyEnd !== undefined && source.slice(bodyStart, bodyEnd).trim() === '') {
    return 'Enter the formula after its role.';
  }
  if (error.offendingSymbol) {
    return `Check the syntax near '${error.offendingSymbol.text}'.`;
  }
  return 'Check for an invalid character or unfinished quoted text here.';
}

function recordSymbol(symbols: Map<string, SymbolUse | undefined>, use: SymbolUse): void {
  const key = use.text.startsWith("'") ? use.text.slice(1, -1).replace(/\\(['\\])/g, '$1') : use.text;
  symbols.set(key, symbols.has(key) ? undefined : use);
}

async function checkStatement(
  source: string,
  statement: IndexedStatement,
  nextStart: number | undefined,
  symbols: Map<string, SymbolUse | undefined>
): Promise<LiveStatement> {
  const { start, end, commas, close, kind, complete } = statement;
  const editingEnd = complete ? end - 1 : (nextStart === undefined ? source.length : nextStart - 1);
  const live: LiveStatement = { start, editingEnd, diagnostics: [] };
  const input = source.slice(start, end);
  const bodyStart = kind === 'formula' ? commas[1]?.end : undefined;
  const bodyEnd = commas[2]?.start ?? close?.start ?? end;
  const parsed = await readTptpSyntax(input, 'tptp_file', true, bodyStart !== undefined);
  const headerError = await checkHeader(source, statement, nextStart ?? source.length, live.diagnostics);

  if (parsed.errors.length > 0 && !headerError) {
    const error = parsed.errors[0];
    live.diagnostics.push(syntax(errorRange(input, error, start), statementMessage(source, statement, error)));
  }
  if (bodyStart !== undefined) {
    for (const token of parsed.symbols) {
      const offset = start + token.start;
      if (token.type !== -1 && offset >= bodyStart && offset < bodyEnd) {
        recordSymbol(symbols, { text: token.text, start: offset, end: start + token.stop + 1, statement: live });
      }
    }
  }
  return live;
}

async function checkBetweenStatements(source: string, start: number, end: number, editingEnd: number) {
  const input = source.slice(start, end);
  if (input.trim() === '') return;
  const { errors } = await readTptpSyntax(input);
  if (errors.length === 0) return;
  const error = errors[0];
  const range = errorRange(input, error, start);
  let message = 'Start a TPTP statement here, for example with fof or include.';
  if (source.startsWith('/*', range.start)) message = 'Close the block comment with */.';
  else if (!error.offendingSymbol) message = 'Check for an invalid character or unfinished quoted text here.';
  return {
    start: start + input.search(/\S/), editingEnd, diagnostics: [syntax(range, message)],
  };
}

export async function analyzeLiveTptp(source: string): Promise<LiveAnalysis> {
  const indexed = await indexTptpStatements(source);
  const statements: LiveStatement[] = [];
  const symbols = new Map<string, SymbolUse | undefined>();
  let previousEnd = 0;
  for (const [index, statement] of indexed.entries()) {
    const between = await checkBetweenStatements(source, previousEnd, statement.start, statement.start - 1);
    if (between) statements.push(between);
    statements.push(await checkStatement(source, statement, indexed[index + 1]?.start, symbols));
    previousEnd = statement.end;
  }
  const tail = await checkBetweenStatements(source, previousEnd, source.length, source.length);
  if (tail) statements.push(tail);

  for (const use of symbols.values()) {
    if (!use) continue;
    use.statement.diagnostics.push({
      start: use.start,
      end: use.end,
      message: `Symbol ${use.text} appears only once in this file. Check its spelling if you meant to reuse another symbol.`,
      severity: 'warning',
      code: 'singleton',
    });
  }
  return { statements };
}
