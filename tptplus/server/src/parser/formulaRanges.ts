import type { TextDocument } from 'vscode-languageserver-textdocument';

import type { SourceRange, TptpStatementRange } from '../../../protocol/formulaRanges';
import { createTptpLexer } from './tptpAntlrParser';

const ANNOTATED_FORMULA_HEADS = new Set(['tpi', 'thf', 'tff', 'tcf', 'fof', 'cnf']);
const FORMULA_HEADS = new Set([...ANNOTATED_FORMULA_HEADS, 'input_formula', 'input_clause']);

interface Token extends SourceRange {
  text: string;
}

export interface IndexedStatement extends TptpStatementRange {
  head: string;
  open?: SourceRange;
  close?: SourceRange;
  commas: SourceRange[];
}

function unquoteHead(text: string): string {
  // JJParser accepts these keywords in single quotes as well.
  return text.startsWith("'") ? text.slice(1, -1) : text;
}

export function isAnnotatedFormulaHead(head: string): boolean {
  return ANNOTATED_FORMULA_HEADS.has(unquoteHead(head));
}

function statementKind(token: Token): TptpStatementRange['kind'] | undefined {
  const text = unquoteHead(token.text);
  if (FORMULA_HEADS.has(text)) {
    return 'formula';
  }
  return text === 'include' ? 'include' : undefined;
}

/** Indexes source boundaries even when the body of a formula cannot be parsed. */
export async function indexTptpStatements(source: string): Promise<IndexedStatement[]> {
  const lexer = await createTptpLexer(source);
  lexer.removeErrorListeners();

  const tokens: Token[] = [];
  const openParens: number[] = [];
  const closingParens = new Map<number, number>();
  for (let token = lexer.nextToken(); token.type !== -1; token = lexer.nextToken()) {
    if (token.channel !== 0) {
      continue;
    }
    const text = token.text;
    if (text === '/' && source.startsWith('/*', token.start)) {
      // An unterminated block comment is lexed as punctuation and ordinary words.
      tokens.push({ start: token.start, end: source.length, text });
      break;
    }
    if (text === '(') {
      openParens.push(tokens.length);
    } else if (text === ')' && openParens.length > 0) {
      closingParens.set(openParens.pop()!, tokens.length);
    }
    tokens.push({ start: token.start, end: token.stop + 1, text });
  }

  const ranges: IndexedStatement[] = [];
  let index = 0;
  while (index < tokens.length) {
    const head = tokens[index++];
    const kind = statementKind(head);
    if (!kind) {
      continue;
    }
    const argumentStart = index;
    const open = tokens[index]?.text === '(' ? tokens[index] : undefined;
    const closingParen = closingParens.get(index);
    const complete = closingParen !== undefined && tokens[closingParen + 1]?.text === '.';
    if (complete) {
      index = closingParen + 2;
    } else {
      // With an open wrapper, a word such as `fof` can be the formula name or a
      // predicate. Recover at a likely new statement on a subsequent line.
      index = closingParen === undefined ? index : closingParen + 1;
      while (index < tokens.length) {
        const next = tokens[index];
        if (statementKind(next)) {
          if (closingParen !== undefined || !open) break;
          if (tokens[index + 1]?.text === '(') {
            const nextClose = closingParens.get(index + 1);
            if ((nextClose !== undefined && tokens[nextClose + 1]?.text === '.') ||
              /[\r\n]/.test(source.slice(tokens[index - 1].end, next.start))) break;
          }
        }
        index++;
      }
    }
    ranges.push({
      start: head.start,
      end: tokens[index - 1].end,
      kind,
      complete,
      head: head.text,
      open,
      close: closingParen === undefined ? undefined : tokens[closingParen],
      commas: open ? outerCommas(tokens, argumentStart + 1, closingParen ?? index) : [],
    });
  }
  return ranges;
}

function outerCommas(tokens: Token[], start: number, end: number): SourceRange[] {
  const commas: SourceRange[] = [];
  let parentheses = 0;
  let brackets = 0;
  let braces = 0;
  for (let index = start; index < end; index++) {
    const token = tokens[index];
    switch (token.text) {
      case '(': parentheses++; break;
      case ')': parentheses = Math.max(0, parentheses - 1); break;
      case '[': brackets++; break;
      case ']': brackets = Math.max(0, brackets - 1); break;
      case '{': braces++; break;
      case '}': braces = Math.max(0, braces - 1); break;
      case ',':
        if (parentheses === 0 && brackets === 0 && braces === 0) {
          commas.push(token);
        }
    }
  }
  return commas;
}

export async function findTptpStatementRanges(source: string): Promise<TptpStatementRange[]> {
  return statementRanges(await indexTptpStatements(source));
}

function statementRanges(statements: IndexedStatement[]): TptpStatementRange[] {
  return statements.map(({ start, end, kind, complete }) => ({ start, end, kind, complete }));
}

interface IndexEntry {
  version: number;
  indexed?: Promise<IndexedStatement[]>;
  ranges?: Promise<TptpStatementRange[]>;
}

/** Caches ranges for formatting requests for the current document version. */
export class FormulaRangeIndex {
  private readonly entries = new Map<string, IndexEntry>();

  update(document: TextDocument): void {
    this.entries.set(document.uri, { version: document.version });
  }

  private entry(document: TextDocument): IndexEntry {
    let entry = this.entries.get(document.uri);
    if (entry?.version !== document.version) {
      entry = { version: document.version };
      this.entries.set(document.uri, entry);
    }
    return entry;
  }

  getStatements(document: TextDocument): Promise<IndexedStatement[]> {
    const entry = this.entry(document);
    entry.indexed ??= indexTptpStatements(document.getText()).catch((error: unknown) => {
      entry.indexed = undefined;
      throw error;
    });
    return entry.indexed;
  }

  get(document: TextDocument): Promise<TptpStatementRange[]> {
    const entry = this.entry(document);
    entry.ranges ??= this.getStatements(document).then(statementRanges).catch((error: unknown) => {
      entry.ranges = undefined;
      throw error;
    });
    return entry.ranges;
  }

  delete(uri: string): void {
    this.entries.delete(uri);
  }
}
