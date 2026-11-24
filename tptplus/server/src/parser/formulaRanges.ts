import type { TextDocument } from 'vscode-languageserver-textdocument';

import type { SourceRange, TptpStatementRange } from '../../../protocol/formulaRanges';
import { createTptpLexer } from './tptpAntlrParser';

const FORMULA_HEADS = new Set(['tpi', 'thf', 'tff', 'tcf', 'fof', 'cnf', 'input_formula', 'input_clause']);
const INDEX_DELAY_MS = 120;

interface Token extends SourceRange {
  text: string;
}

function statementKind(token: Token): TptpStatementRange['kind'] | undefined {
  // JJParser accepts these keywords in single quotes as well.
  const text = token.text.startsWith("'") ? token.text.slice(1, -1) : token.text;
  if (FORMULA_HEADS.has(text)) {
    return 'formula';
  }
  return text === 'include' ? 'include' : undefined;
}

/** Indexes source boundaries even when the body of a formula cannot be parsed. */
export async function findTptpStatementRanges(source: string): Promise<TptpStatementRange[]> {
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

  const ranges: TptpStatementRange[] = [];
  let index = 0;
  while (index < tokens.length) {
    const head = tokens[index++];
    const kind = statementKind(head);
    if (!kind) {
      continue;
    }
    const closingParen = closingParens.get(index);
    if (closingParen !== undefined && tokens[closingParen + 1]?.text === '.') {
      ranges.push({ start: head.start, end: tokens[closingParen + 1].end, kind, complete: true });
      index = closingParen + 2;
      continue;
    }

    // If the wrapper is balanced, skip its body while looking for the next statement.
    // With an unclosed wrapper, recover at the next recognizable statement head.
    index = closingParen === undefined ? index : closingParen + 1;
    while (index < tokens.length && !statementKind(tokens[index])) {
      index++;
    }
    ranges.push({ start: head.start, end: tokens[index - 1].end, kind, complete: false });
  }
  return ranges;
}

interface IndexEntry {
  version: number;
  timer?: NodeJS.Timeout;
  ranges?: Promise<TptpStatementRange[]>;
}

/** Holds the latest scheduled or computed index for each open document. */
export class FormulaRangeIndex {
  private readonly entries = new Map<string, IndexEntry>();

  update(document: TextDocument): void {
    this.schedule(document);
  }

  private schedule(document: TextDocument): IndexEntry {
    this.delete(document.uri);
    const entry: IndexEntry = { version: document.version };
    this.entries.set(document.uri, entry);
    entry.timer = setTimeout(() => {
      void this.get(document).catch(() => {
        // A foreground request can retry the index and surface any failure.
      });
    }, INDEX_DELAY_MS);
    return entry;
  }

  get(document: TextDocument): Promise<TptpStatementRange[]> {
    let entry = this.entries.get(document.uri);
    if (entry?.version !== document.version) {
      entry = this.schedule(document);
    }
    clearTimeout(entry.timer);
    entry.timer = undefined;
    if (!entry.ranges) {
      const current = entry;
      entry.ranges = findTptpStatementRanges(document.getText()).catch((error: unknown) => {
        current.ranges = undefined;
        throw error;
      });
    }
    return entry.ranges;
  }

  delete(uri: string): void {
    clearTimeout(this.entries.get(uri)?.timer);
    this.entries.delete(uri);
  }
}
