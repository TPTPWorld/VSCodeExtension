import type { SourceRange } from './formulaRanges';

export interface LiveCheckParams {
  uri: string;
  version: number;
}

export interface LiveDiagnostic extends SourceRange {
  message: string;
  /** Markdown explanation shown in the editor hover. */
  hoverMessage?: string;
  severity: 'error' | 'warning';
  code: 'syntax' | 'invalid-formula-name' | 'role' | 'singleton';
}

export interface LiveAnalysis {
  diagnostics: LiveDiagnostic[];
  limited?: string;
}

export interface LiveCheckResult extends LiveAnalysis {
  version: number;
}
