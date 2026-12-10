import { CompletionItemKind, type Connection, type InitializeResult, type TextDocuments, type TextDocumentPositionParams } from 'vscode-languageserver/node';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import { describeStatementSnippet, statementSnippets } from '../legacy/completion';
import { isAnnotatedFormulaHead, type FormulaRangeIndex } from './parser/formulaRanges';
import { FORMULA_ROLES } from './parser/liveAnalysis';

const roleDescriptions: Record<string, string> = {
  axiom: 'A fact or assumption you give to the prover.',
  conjecture: 'The claim you want the prover to establish.',
  type: 'A declaration of a symbol or its type in typed TPTP.',
};

export function registerEditorHelp(
  connection: Connection,
  documents: TextDocuments<TextDocument>,
  ranges: FormulaRangeIndex,
  maxTextLength: number
): Pick<InitializeResult['capabilities'], 'completionProvider' | 'signatureHelpProvider'> {
  async function context(params: TextDocumentPositionParams) {
    const document = documents.get(params.textDocument.uri);
    if (!document) return;
    const length = document.getText().length;
    if (length > maxTextLength) return;
    const version = document.version;
    const offset = document.offsetAt(params.position);
    const statements = await ranges.getStatements(document);
    if (document.version !== version) return;
    const statement = statements.find((statement, index) => {
      const nextStart = statements[index + 1]?.start;
      const end = statement.close?.start ?? (nextStart === undefined ? length : nextStart - 1);
      return statement.open && offset >= statement.open.end && offset <= end;
    });
    if (!statement) return;
    const argument = statement.commas.filter(comma => comma.end <= offset).length;
    return { statement, argument };
  }

  connection.onCompletion(async params => {
    const here = await context(params);
    if (!here) return statementSnippets;
    if (here.statement.kind !== 'formula' || here.argument !== 1) return [];
    return [...FORMULA_ROLES].map(role => ({ label: role, kind: CompletionItemKind.Value, detail: roleDescriptions[role] }));
  });
  connection.onCompletionResolve(describeStatementSnippet);

  connection.onSignatureHelp(async params => {
    const here = await context(params);
    if (!here) return null;
    const { statement, argument } = here;
    const labels = statement.kind === 'formula'
      ? ['name', 'role', 'formula', 'source', 'useful_info']
      : ['file_name', 'formula_selection', 'space_name'];
    let parameterList = labels.join(', ');
    if (isAnnotatedFormulaHead(statement.head)) {
      const [name, role, formula, source, usefulInfo] = labels;
      parameterList = `${name}, ${role}, ${formula}[, ${source}[, ${usefulInfo}]]`;
    }
    return {
      signatures: [{
        label: `${statement.head}(${parameterList}).`,
        parameters: labels.map(label => ({ label })),
      }],
      activeSignature: 0,
      activeParameter: Math.min(argument, labels.length - 1),
    };
  });
  return {
    completionProvider: { resolveProvider: true },
    signatureHelpProvider: { triggerCharacters: ['(', ','] },
  };
}
