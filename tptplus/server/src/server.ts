// server.ts – TPTP Language Server
import {
  createConnection,
  TextDocuments,
  DiagnosticSeverity,
  ProposedFeatures,
  InitializeParams,
  DidChangeConfigurationNotification,
  TextDocumentSyncKind,
  InitializeResult,
  CancellationToken,
} from 'vscode-languageserver/node';

import {
  TextDocument
} from 'vscode-languageserver-textdocument';

import { registerLegacyCompletion } from '../legacy/completion';
import { registerLegacyValidation } from '../legacy/validation';
import type { FormulaRangesParams, FormulaRangesResult } from '../../protocol/formulaRanges';
import { findTptpStatementRanges, FormulaRangeIndex } from './parser/formulaRanges';
import type { TptpAntlrParseResult } from './parser/tptpAntlrParser';
import { parseTptpDocumentInWorker } from './parser/tptpAntlrWorkerRunner';

// Create connection and document manager
const connection = createConnection(ProposedFeatures.all);
const documents: TextDocuments<TextDocument> = new TextDocuments(TextDocument);
const completionProvider = registerLegacyCompletion(connection);

let hasConfigurationCapability = false;
let hasWorkspaceFolderCapability = false;

connection.onInitialize((params: InitializeParams) => {
  const capabilities = params.capabilities;

  hasConfigurationCapability = !!(
    capabilities.workspace && !!capabilities.workspace.configuration
  );
  hasWorkspaceFolderCapability = !!(
    capabilities.workspace && !!capabilities.workspace.workspaceFolders
  );

  const result: InitializeResult = {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider
    }
  };
  if (hasWorkspaceFolderCapability) {
    result.capabilities.workspace = {
      workspaceFolders: {
        supported: true
      }
    };
  }
  return result;
});

connection.onInitialized(() => {
  if (hasConfigurationCapability) {
    connection.client.register(DidChangeConfigurationNotification.type, undefined);
  }
  if (hasWorkspaceFolderCapability) {
    connection.workspace.onDidChangeWorkspaceFolders(_event => {
      connection.console.log('Workspace folder change event received.');
    });
  }
});

const formulaRanges = new FormulaRangeIndex();

documents.onDidChangeContent(({ document }) => formulaRanges.update(document));
documents.onDidClose(({ document }) => formulaRanges.delete(document.uri));
registerLegacyValidation(connection, documents);

connection.onRequest(
  'tptp/formulaRanges',
  async (params: FormulaRangesParams): Promise<FormulaRangesResult> => {
    if ('text' in params) {
      return findTptpStatementRanges(params.text);
    }
    const document = documents.get(params.uri);
    return document?.version === params.version ? formulaRanges.get(document) : null;
  }
);

interface ParseWithAntlrParams {
  uri: string;
  useOptimizedGrammar?: boolean;
}

connection.onRequest(
  'tptp/parseWithAntlr',
  async (
    params: ParseWithAntlrParams,
    token: CancellationToken
  ): Promise<TptpAntlrParseResult> => {
    const document = documents.get(params.uri);
    if (!document) {
      return {
        ok: false,
        diagnostics: [{
          severity: DiagnosticSeverity.Error,
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: 1 },
          },
          message: 'Unable to parse with TPTP ANTLR parser: document is not open in the language server',
          source: 'tptp-antlr',
        }],
        summary: {
          elapsedMs: 0,
          syntaxErrorCount: 1,
        },
      };
    }

    return parseTptpDocumentInWorker(document.getText(), token, params.useOptimizedGrammar);
  }
);

// Make the text document manager listen on the connection
documents.listen(connection);

// Listen on the connection
connection.listen();
