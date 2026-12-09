import type { SourceRange } from './formulaRanges';

export interface LiveCheckParams {
  uri: string;
  version: number;
}

export interface LiveDiagnostic extends SourceRange {
  message: string;
  severity: 'error' | 'warning';
  code: 'syntax' | 'invalid-formula-name' | 'role' | 'singleton';
  showWhileTyping?: boolean;
}

export interface LiveStatement {
  start: number;
  /** Position up to which the caret can still be in an unfinished statement. */
  editingEnd: number;
  diagnostics: LiveDiagnostic[];
}

export interface LiveAnalysis {
  statements: LiveStatement[];
  limited?: string;
}

export interface LiveCheckResult extends LiveAnalysis {
  version: number;
}
