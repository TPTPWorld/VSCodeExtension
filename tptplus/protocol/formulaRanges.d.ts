/** Half-open UTF-16 offsets in the exact source text that was indexed. */
export interface SourceRange {
  start: number;
  end: number;
}

export interface TptpStatementRange extends SourceRange {
  kind: 'formula' | 'include';
  complete: boolean;
}

export type FormulaRangesParams = { uri: string; version: number } | { text: string };
export type FormulaRangesResult = TptpStatementRange[] | null;
