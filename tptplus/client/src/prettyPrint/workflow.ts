import { errorMessage } from '../errorMessage';
import {
  parseJJParserError,
  type ParsedJJParserError
} from './jjParserErrors';
import type {
  PrettyPrintFormatter,
  PrettyPrintFormatterFunction,
  PrettyPrintFormatterResult,
  PrettyPrintOutcome
} from './types';

export interface PrettyPrintWorkflowDependencies {
  formatLocally: PrettyPrintFormatterFunction;
  formatRemotely: PrettyPrintFormatterFunction;
  onRemoteFallback?(localFailureMessage: string): void | Promise<void>;
}

/** Ensures an adapter exception is represented by the same result type as other failures. */
async function callFormatter(
  formatter: PrettyPrintFormatterFunction,
  sourceText: string
): Promise<PrettyPrintFormatterResult> {
  try {
    return await formatter(sourceText);
  } catch (error: unknown) {
    return { kind: 'failure', message: errorMessage(error) };
  }
}

function sourceErrorOutcome(
  formatter: PrettyPrintFormatter,
  message: string,
  parsedError: ParsedJJParserError
): PrettyPrintOutcome {
  return {
    kind: 'source-error',
    formatter,
    message,
    location: parsedError.kind === 'syntax-error' ? parsedError.location : undefined,
  };
}

export async function formatTptpWithFormatter(
  sourceText: string,
  formatter: PrettyPrintFormatter,
  dependencies: PrettyPrintWorkflowDependencies
): Promise<PrettyPrintOutcome> {
  const format = formatter === 'local' ? dependencies.formatLocally : dependencies.formatRemotely;
  const result = await callFormatter(format, sourceText);
  switch (result.kind) {
    case 'success':
      return { kind: 'formatted', formatter, output: result.output };
    case 'source-error':
      return sourceErrorOutcome(formatter, result.message, parseJJParserError(result.message));
    case 'failure':
      return { kind: 'formatter-error', formatter, message: result.message };
  }
}

/**
 * Formats source locally when possible, falling back to SystemB4TPTP only when
 * the local formatter cannot produce a result or an actionable source error.
 */
export async function formatTptpWithFallback(
  sourceText: string,
  dependencies: PrettyPrintWorkflowDependencies
): Promise<PrettyPrintOutcome> {
  const localResult = await callFormatter(dependencies.formatLocally, sourceText);

  if (localResult.kind === 'success') {
    return {
      kind: 'formatted',
      formatter: 'local',
      output: localResult.output,
    };
  }

  if (localResult.kind === 'source-error') {
    const parsedError = parseJJParserError(localResult.message);
    if (parsedError.kind !== 'unlocated-error') {
      return sourceErrorOutcome('local', localResult.message, parsedError);
    }
  }

  await dependencies.onRemoteFallback?.(localResult.message);
  return formatTptpWithFormatter(sourceText, 'remote', dependencies);
}
