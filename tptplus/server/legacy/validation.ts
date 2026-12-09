import { DiagnosticSeverity } from 'vscode-languageserver/node';
import type { Connection, Diagnostic, TextDocuments } from 'vscode-languageserver/node';
import type { TextDocument } from 'vscode-languageserver-textdocument';

class TPTPValidator {
  private diagnostics: Diagnostic[] = [];

  public validateDocument(textDocument: TextDocument): Diagnostic[] {
    this.diagnostics = [];
    const rawLines = textDocument.getText().split(/\r?\n/);

    let buffer = "";
    let insideFormula = false;
    let startLine = 0;

    for (let i = 0; i < rawLines.length; i++) {
      const raw = rawLines[i];
      const line = raw.trim();

      // 1) If the line is empty or a “%…” comment, skip unless we are already building a buffer
      if (line === "" || line.startsWith("%")) {
        if (insideFormula) {
          // preserve one space so that tokens don’t run together
          buffer += " ";
        }
        continue;
      }

      // NEW: if we are already insideFormula, but this new trimmed line ALSO looks like the start of a fresh formula,
      // then we must first “flush” the old buffer (it never ended with a period).
      if (insideFormula && this.isFormulaLine(line)) {
        // The old buffer never saw “endsWith('.')” with balanced parentheses → missing-period
        const trimmedOld = buffer.trimEnd();
        this.diagnostics.push({
          severity: DiagnosticSeverity.Error,
          range: {
            start: { line: startLine, character: trimmedOld.length },
            end:   { line: startLine, character: trimmedOld.length }
          },
          message: 'TPTP formula must end with a period (.)',
          source: 'tptp-lsp'
        });
        // Reset and fall through so that this line becomes the start of the new formula
        insideFormula = false;
        buffer = "";
      }

      // 2) If we are not yet inside a formula, check if this trimmed line is the start of one
      if (!insideFormula) {
        if (this.isFormulaLine(line) || this.isIncludeLine(line)) {
          insideFormula = true;
          startLine = i;
          buffer = line;
        } else {
          // not a formula’s first line; ignore entirely
          continue;
        }
      }
      else {
        // 3) We are already collecting lines: append a space + trimmed text
        buffer += " " + line;
      }

      // 4) Now check if “buffer” is complete: it must end with a period AND parentheses must balance.
      const trimmedBuffer = buffer.trimEnd();
      const parenCheck = this.checkParenthesesBalance(trimmedBuffer);

      if (trimmedBuffer.endsWith(".") && !parenCheck.error) {
        // We have a complete formula (or include). Dispatch to validateFormula or validateInclude,
        // always using startLine as the line number for diagnostics.

        if (this.isFormulaLine(trimmedBuffer)) {
          this.validateFormula(trimmedBuffer, startLine);
        }
        else if (this.isIncludeLine(trimmedBuffer)) {
          this.validateInclude(trimmedBuffer, startLine);
        }

        // Reset for next formula
        insideFormula = false;
        buffer = "";
      }
      // else keep accumulating until we see “.)” with balanced parentheses
    }

    // 5) If we hit EOF while still “insideFormula,” do one final validation call
    if (insideFormula && buffer.trim() !== "") {
      const trimmedBuffer = buffer.trimEnd();
      // We know it never saw “endsWith('.')” earlier, so we must report missing-period now:
      if (!trimmedBuffer.endsWith(".")) {
        this.diagnostics.push({
          severity: DiagnosticSeverity.Error,
          range: {
            start: { line: startLine, character: trimmedBuffer.length },
            end:   { line: startLine, character: trimmedBuffer.length }
          },
          message: 'TPTP formula must end with a period (.)',
          source: 'tptp-lsp'
        });
      }
      // Then still attempt the remaining structural checks if it did end with “.” but was unbalanced, etc.
      if (this.isFormulaLine(trimmedBuffer)) {
        this.validateFormula(trimmedBuffer, startLine);
      } else if (this.isIncludeLine(trimmedBuffer)) {
        this.validateInclude(trimmedBuffer, startLine);
      }
    }

    return this.diagnostics;
  }

  private isFormulaLine(line: string): boolean {
    return /^(tpi|thf|tff|tcf|fof|cnf)\s*\(/.test(line);
  }

  private isIncludeLine(line: string): boolean {
    return /^include\s*\(/.test(line);
  }

  private validateFormula(line: string, lineNum: number) {
    // 1) Trim trailing whitespace/newlines before checking “endsWith('.')”
    const trimmedLine = line.trimEnd();

    // If it does not end in '.', we already reported above. Now run the rest of the checks on trimmedLine:
    if (!trimmedLine.endsWith(".")) {
      // (This branch is rarely reached here because the “missing-period” was already emitted above,
      //  but we keep it for completeness.)
      this.diagnostics.push({
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: lineNum, character: trimmedLine.length },
          end:   { line: lineNum, character: trimmedLine.length }
        },
        message: 'TPTP formula must end with a period (.)',
        source: 'tptp-lsp'
      });
    }

    // 2) Check it starts with a valid TPTP type
    const typeMatch = trimmedLine.match(/^(tpi|thf|tff|tcf|fof|cnf)\s*/);
    if (!typeMatch) {
      this.diagnostics.push({
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: lineNum, character: 0 },
          end:   { line: lineNum, character: trimmedLine.length }
        },
        message: 'TPTP formula must start with tpi, thf, tff, tcf, fof, or cnf',
        source: 'tptp-lsp'
      });
      return;
    }

    const type = typeMatch[1];
    const afterType = trimmedLine.substring(typeMatch[0].length);
    if (!afterType.startsWith('(')) {
      this.diagnostics.push({
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: lineNum, character: typeMatch[0].length },
          end:   { line: lineNum, character: typeMatch[0].length + 1 }
        },
        message: `Missing opening parenthesis after '${type}'`,
        source: 'tptp-lsp'
      });
      return;
    }

    // 3) Check for balanced parentheses
    const parenBalance = this.checkParenthesesBalance(trimmedLine);
    if (parenBalance.error) {
      this.diagnostics.push({
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: lineNum, character: parenBalance.position },
          end:   { line: lineNum, character: parenBalance.position + 1 }
        },
        message: parenBalance.message,
        source: 'tptp-lsp'
      });
      return;
    }

    // 4) Check the overall structure “type(name, role, formula).”
    const formulaMatch = trimmedLine.match(
      /^(tpi|thf|tff|tcf|fof|cnf)\s*\(\s*([^,\s]+)\s*,\s*([^,\s]+)\s*,\s*(.+)\)\s*\.\s*$/
    );
    if (!formulaMatch) {
      if (trimmedLine.includes(",")) {
        this.diagnostics.push({
          severity: DiagnosticSeverity.Error,
          range: {
            start: { line: lineNum, character: 0 },
            end:   { line: lineNum, character: trimmedLine.length }
          },
          message: 'Invalid TPTP formula structure. Expected: type(name, role, formula).',
          source: 'tptp-lsp'
        });
      } else {
        this.diagnostics.push({
          severity: DiagnosticSeverity.Error,
          range: {
            start: { line: lineNum, character: 0 },
            end:   { line: lineNum, character: trimmedLine.length }
          },
          message: 'TPTP formula must have format: type(name, role, formula). Missing commas or parentheses.',
          source: 'tptp-lsp'
        });
      }
      return;
    }

    const [, , , role, formulaBody] = formulaMatch;

    // 5) Validate “role” (just warn if it’s not in the known list)
    const validRoles = [
      'axiom','hypothesis','definition','assumption','lemma','theorem',
      'corollary','conjecture','negated_conjecture','plain','type',
      'fi_domain','fi_functors','fi_predicates','unknown', 'logic'
    ];
    if (!validRoles.includes(role)) {
      const roleStart = trimmedLine.indexOf(role);
      this.diagnostics.push({
        severity: DiagnosticSeverity.Warning,
        range: {
          start: { line: lineNum, character: roleStart },
          end:   { line: lineNum, character: roleStart + role.length }
        },
        message: `Unknown TPTP role '${role}'. Valid roles: ${validRoles.join(', ')}`,
        source: 'tptp-lsp'
      });
    }

    // 6) Finally check inside the formula body for unmatched quotes, invalid operator sequences, etc.
    this.validateFormulaContent(
      formulaBody,
      lineNum,
      trimmedLine.indexOf(formulaBody)
    );
  }

  private validateFormulaContent(formula: string, lineNum: number, startChar: number) {
    // Check for unmatched single quotes
    const singleQuotes = (formula.match(/'/g) || []).length;
    if (singleQuotes % 2 !== 0) {
      this.diagnostics.push({
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: lineNum, character: startChar },
          end:   { line: lineNum, character: startChar + formula.length }
        },
        message: 'Unmatched single quote in formula',
        source: 'tptp-lsp'
      });
    }

    // Check for unmatched double quotes
    const doubleQuotes = (formula.match(/"/g) || []).length;
    if (doubleQuotes % 2 !== 0) {
      this.diagnostics.push({
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: lineNum, character: startChar },
          end:   { line: lineNum, character: startChar + formula.length }
        },
        message: 'Unmatched double quote in formula',
        source: 'tptp-lsp'
      });
    }

    // Check for invalid operator sequences (e.g. “&&&”, “===”, “~~”)
    const invalidOperators = formula.match(/[&|]{3,}|={3,}|~{2,}/g);
    if (invalidOperators) {
      invalidOperators.forEach(op => {
        const opIndex = formula.indexOf(op);
        this.diagnostics.push({
          severity: DiagnosticSeverity.Error,
          range: {
            start: { line: lineNum, character: startChar + opIndex },
            end:   { line: lineNum, character: startChar + opIndex + op.length }
          },
          message: `Invalid operator sequence: ${op}`,
          source: 'tptp-lsp'
        });
      });
    }
  }

  private validateInclude(line: string, lineNum: number) {
    if (!line.endsWith('.')) {
      this.diagnostics.push({
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: lineNum, character: line.length },
          end:   { line: lineNum, character: line.length }
        },
        message: 'Include statement must end with a period (.)',
        source: 'tptp-lsp'
      });
    }

    // Check include syntax: include('filename').
    if (!/^include\s*\(\s*'[^']+'\s*\)\s*\.\s*$/.test(line)) {
      this.diagnostics.push({
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: lineNum, character: 0 },
          end:   { line: lineNum, character: line.length }
        },
        message: "Include statement must have format: include('filename').",
        source: 'tptp-lsp'
      });
    }
  }

  private checkParenthesesBalance(line: string): { error: boolean; position: number; message: string } {
    let balance = 0;
    let inSingleQuote = false;
    let inDoubleQuote = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const prevChar = i > 0 ? line[i - 1] : '';

      // Handle quotes (ignore escaped quotes)
      if (char === "'" && prevChar !== '\\') {
        inSingleQuote = !inSingleQuote;
      } else if (char === '"' && prevChar !== '\\') {
        inDoubleQuote = !inDoubleQuote;
      }

      // Skip parentheses inside quotes
      if (inSingleQuote || inDoubleQuote) continue;

      if (char === '(') {
        balance++;
      } else if (char === ')') {
        balance--;
        if (balance < 0) {
          return {
            error: true,
            position: i,
            message: 'Unmatched closing parenthesis'
          };
        }
      }
    }

    if (balance > 0) {
      return {
        error: true,
        position: line.length - 1,
        message: 'Missing closing parenthesis'
      };
    }

    return { error: false, position: -1, message: '' };
  }
}

export function registerLegacyValidation(
  connection: Connection,
  documents: TextDocuments<TextDocument>
): void {
  const validator = new TPTPValidator();

  documents.onDidChangeContent(({ document }) => {
    const diagnostics = validator.validateDocument(document);
    connection.sendDiagnostics({ uri: document.uri, diagnostics });
  });
}
