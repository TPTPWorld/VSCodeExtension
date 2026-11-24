import type { SourceRange, TptpStatementRange } from '../../../protocol/formulaRanges';
import { getJJParserErrorRange } from './jjParserErrors';
import type { PrettyPrintFormatter, PrettyPrintOutcome } from './types';
import {
  formatTptpWithFallback,
  formatTptpWithFormatter,
  type PrettyPrintWorkflowDependencies
} from './workflow';

export interface PrettyPrintEdit extends SourceRange {
  text: string;
}

export type PrettyPrintError =
  | (Extract<PrettyPrintOutcome, { kind: 'source-error' }> & { range?: SourceRange })
  | Extract<PrettyPrintOutcome, { kind: 'formatter-error' }>;

interface DocumentFormattingResult {
  edits: PrettyPrintEdit[];
  error?: PrettyPrintError;
  emptySelection?: true;
}

interface DocumentFormattingDependencies extends PrettyPrintWorkflowDependencies {
  getDocumentRanges(): Promise<TptpStatementRange[]>;
  getTextRanges(text: string): Promise<TptpStatementRange[]>;
}

function selectedBatches(
  statements: TptpStatementRange[],
  selections: SourceRange[]
): TptpStatementRange[][] {
  const sortedSelections = selections.slice().sort((a, b) => a.start - b.start);
  const batches: TptpStatementRange[][] = [];
  let batch: TptpStatementRange[] | undefined;
  let selectionIndex = 0;
  for (const statement of statements) {
    while (selectionIndex < sortedSelections.length && sortedSelections[selectionIndex].end <= statement.start) {
      selectionIndex++;
    }
    const selection = sortedSelections[selectionIndex];
    if (statement.kind !== 'formula' || !selection || selection.start >= statement.end) {
      batch = undefined;
      continue;
    }
    if (!batch) {
      batch = [];
      batches.push(batch);
    }
    batch.push(statement);
  }
  return batches;
}

async function formattedRanges(
  output: string,
  expectedCount: number,
  dependencies: DocumentFormattingDependencies
): Promise<TptpStatementRange[]> {
  const ranges = (await dependencies.getTextRanges(output)).filter(range => range.kind === 'formula');
  if (ranges.length !== expectedCount || ranges.some(range => !range.complete)) {
    throw new Error('Could not match the pretty-printer output to the source formulas.');
  }
  return ranges;
}

/** Tries the likely boundary once, then searches earlier boundaries if it also fails. */
async function formatPrefix(
  source: string,
  formulas: TptpStatementRange[],
  errorOffset: number,
  formatter: PrettyPrintFormatter,
  dependencies: DocumentFormattingDependencies
): Promise<{ count: number; output: string } | undefined> {
  const candidates = formulas
    .map((range, index) => ({ range, count: index + 1 }))
    .filter(({ range }) => range.complete && range.end <= errorOffset && range.end < source.length);

  let low = 0;
  let high = candidates.length;
  let probe = high;
  let best: { count: number; output: string } | undefined;
  while (low < high) {
    const { range, count } = candidates[probe - 1];
    const outcome = await formatTptpWithFormatter(source.slice(0, range.end), formatter, dependencies);
    if (outcome.kind === 'formatted') {
      best = { count, output: outcome.output };
      low = probe;
    } else if (outcome.kind === 'source-error') {
      high = probe - 1;
    } else {
      break;
    }
    probe = Math.ceil((low + high) / 2);
  }
  return best;
}

async function formatWholeDocument(
  source: string,
  dependencies: DocumentFormattingDependencies
): Promise<DocumentFormattingResult> {
  const outcome = await formatTptpWithFallback(source, dependencies);
  if (outcome.kind === 'formatted') {
    return { edits: [{ start: 0, end: source.length, text: outcome.output }] };
  }
  if (outcome.kind !== 'source-error' || !outcome.location) {
    return { edits: [], error: outcome };
  }

  const range = getJJParserErrorRange(source, outcome.location);
  const error = { ...outcome, range };
  const formulas = (await dependencies.getDocumentRanges()).filter(span => span.kind === 'formula');
  const prefix = await formatPrefix(source, formulas, range.start, outcome.formatter, dependencies);
  if (!prefix) {
    return { edits: [], error };
  }
  const output = await formattedRanges(prefix.output, prefix.count, dependencies);
  return {
    edits: [{
      start: formulas[0].start,
      end: formulas[prefix.count - 1].end,
      text: prefix.output.slice(output[0].start, output[output.length - 1].end),
    }],
    error,
  };
}

async function formatSelection(
  source: string,
  selections: SourceRange[],
  dependencies: DocumentFormattingDependencies
): Promise<DocumentFormattingResult> {
  const batches = selectedBatches(await dependencies.getDocumentRanges(), selections);
  if (batches.length === 0) {
    return { edits: [], emptySelection: true };
  }

  const edits: PrettyPrintEdit[] = [];
  for (const batch of batches) {
    // Use just the selected formulas as input and retain their original offsets for edits and errors.
    const inputRanges: TptpStatementRange[] = [];
    let nextStart = 0;
    const input = batch.map(range => {
      const end = nextStart + range.end - range.start;
      inputRanges.push({ ...range, start: nextStart, end });
      nextStart = end + 1;
      return source.slice(range.start, range.end);
    }).join('\n');
    const outcome = await formatTptpWithFallback(input, dependencies);

    let result: { count: number; output: string } | undefined;
    let error: PrettyPrintError | undefined;
    if (outcome.kind === 'formatted') {
      result = { count: batch.length, output: outcome.output };
    } else if (outcome.kind === 'source-error' && outcome.location) {
      const range = getJJParserErrorRange(input, outcome.location);
      const index = inputRanges.findIndex(span => span.end >= range.start);
      const shift = batch[index].start - inputRanges[index].start;
      error = { ...outcome, range: { start: range.start + shift, end: range.end + shift } };
      result = await formatPrefix(input, inputRanges, range.start, outcome.formatter, dependencies);
    } else {
      return { edits: [], error: outcome };
    }

    if (result) {
      const formatted = result.output;
      const output = await formattedRanges(formatted, result.count, dependencies);
      for (const [index, range] of output.entries()) {
        const { start, end } = batch[index];
        edits.push({ start, end, text: formatted.slice(range.start, range.end) });
      }
    }
    if (error) {
      return { edits, error };
    }
  }
  return { edits };
}

export function formatDocument(
  source: string,
  selections: SourceRange[],
  dependencies: DocumentFormattingDependencies
): Promise<DocumentFormattingResult> {
  const nonemptySelections = selections.filter(range => range.start < range.end);
  return nonemptySelections.length > 0
    ? formatSelection(source, nonemptySelections, dependencies)
    : formatWholeDocument(source, dependencies);
}
