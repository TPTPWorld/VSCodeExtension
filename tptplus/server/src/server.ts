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

import type { FormulaRangesParams, FormulaRangesResult } from '../../protocol/formulaRanges';
import type { LiveCheckParams, LiveCheckResult } from '../../protocol/liveCheck';
import { registerEditorHelp } from './editorHelp';
import { findTptpStatementRanges, FormulaRangeIndex } from './parser/formulaRanges';
import type { TptpAntlrParseResult } from './parser/tptpAntlrParser';
import { analyzeLiveTptpInWorker, parseTptpDocumentInWorker } from './parser/tptpAntlrWorkerRunner';

// Create connection and document manager
const connection = createConnection(ProposedFeatures.all);
const documents: TextDocuments<TextDocument> = new TextDocuments(TextDocument);
const MAX_LIVE_TEXT_LENGTH = 512 * 1024;
const formulaRanges = new FormulaRangeIndex();
const editorHelp = registerEditorHelp(connection, documents, formulaRanges, MAX_LIVE_TEXT_LENGTH);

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
      ...editorHelp,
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
    connection.workspace.onDidChangeWorkspaceFolders(() => {
      connection.console.log('Workspace folder change event received.');
    });
  }
});

documents.onDidChangeContent(({ document }) => formulaRanges.update(document));
documents.onDidClose(({ document }) => formulaRanges.delete(document.uri));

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

let liveChecks = Promise.resolve();

connection.onRequest('tptp/liveCheck', (params: LiveCheckParams, token): Promise<LiveCheckResult | null> => {
  const check = liveChecks.then(async () => {
    const document = documents.get(params.uri);
    if (!document || document.version !== params.version || token.isCancellationRequested) return null;
    const version = document.version;
    const source = document.getText();
    if (source.length > MAX_LIVE_TEXT_LENGTH) {
      return { version, diagnostics: [], limited: 'This file exceeds the live check size limit.' };
    }
    try {
      const result = await analyzeLiveTptpInWorker(source, token);
      return documents.get(params.uri) === document && document.version === version && !token.isCancellationRequested
        ? { version, ...result }
        : null;
    } catch (error: unknown) {
      if (token.isCancellationRequested) return null;
      connection.console.log(`TPTP live check stopped: ${String(error)}`);
      return { version, diagnostics: [], limited: 'The checker could not finish within its time or memory limits.' };
    }
  });
  liveChecks = check.then(() => undefined, () => undefined);
  return check;
});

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
