import * as path from 'path';
import { pathToFileURL } from 'url';
import {
  Diagnostic,
  DiagnosticSeverity,
} from 'vscode-languageserver/node';

export interface TptpAntlrParseSummary {
  elapsedMs: number;
  syntaxErrorCount: number;
}

export interface TptpAntlrParseResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  summary: TptpAntlrParseSummary;
}

interface AntlrRuntime {
  InputStream: new (input: string, decodeToUnicodeCodePoints?: boolean) => unknown;
  CommonTokenStream: new (lexer: unknown) => unknown;
}

interface AntlrLexer extends AntlrRecognizer {
  nextToken(): AntlrToken;
}

interface AntlrToken {
  type: number;
  channel: number;
  start: number;
  stop: number;
  text: string;
  line: number;
  column: number;
}

type TptpLexer = new (input: unknown) => AntlrLexer;
type TptpParser = new (tokens: unknown) => AntlrRecognizer & {
  buildParseTrees: boolean;
  ruleNames: string[];
  tptp_file: () => unknown;
  name: () => { start: AntlrToken };
  formula_role: () => { start: AntlrToken };
  getCurrentToken(): AntlrToken;
  addParseListener(listener: {
    enterEveryRule(): void;
    visitTerminal(): void;
    visitErrorNode(): void;
    exitEveryRule(context: { ruleIndex: number; start: AntlrToken }): void;
  }): void;
};

interface AntlrRecognizer {
  removeErrorListeners: () => void;
  addErrorListener: (listener: AntlrErrorListener) => void;
}

interface AntlrErrorListener {
  syntaxError: (
    recognizer: unknown,
    offendingSymbol: AntlrToken | null,
    line: number,
    column: number,
    msg: string,
    error: unknown
  ) => void;
}

export interface AntlrSyntaxError {
  line: number;
  column: number;
  message: string;
  offendingSymbol: AntlrToken | null;
}

type NativeImport = <T = unknown>(specifier: string) => Promise<T>;

const nativeImport = new Function('specifier', 'return import(specifier)') as NativeImport;

let antlrRuntime: Promise<{ default: AntlrRuntime }> | undefined;
const lexerPromises = new Map<boolean, Promise<{ default: TptpLexer }>>();
const parserPromises = new Map<boolean, Promise<{ default: TptpParser }>>();

export async function createTptpLexer(text: string, useOptimizedGrammar = true): Promise<AntlrLexer> {
  const [{ default: antlr4 }, { default: Lexer }] = await Promise.all([
    loadAntlrRuntime(),
    loadGrammarModule(lexerPromises, 'Lexer', useOptimizedGrammar),
  ]);
  return new Lexer(new antlr4.InputStream(text, false));
}

export async function readTptpSyntax(
  text: string,
  rule: 'tptp_file' | 'name' | 'formula_role' = 'tptp_file',
  useOptimizedGrammar = true,
  collectSymbols = false
) {
  const [lexer, { default: antlr4 }, { default: Parser }] = await Promise.all([
    createTptpLexer(text, useOptimizedGrammar),
    loadAntlrRuntime(),
    loadGrammarModule(parserPromises, 'Parser', useOptimizedGrammar),
  ]);
  const errors: AntlrSyntaxError[] = [];
  const listener = createErrorListener(errors);
  lexer.removeErrorListeners();
  lexer.addErrorListener(listener);

  const parser = new Parser(new antlr4.CommonTokenStream(lexer));
  parser.buildParseTrees = false;
  parser.removeErrorListeners();
  parser.addErrorListener(listener);

  const symbols: AntlrToken[] = [];
  if (collectSymbols) {
    const atomicWord = parser.ruleNames.indexOf('atomic_word');
    parser.addParseListener({
      enterEveryRule() {},
      visitTerminal() {},
      visitErrorNode() {},
      exitEveryRule(context) {
        if (context.ruleIndex === atomicWord) {
          symbols.push(context.start);
        }
      },
    });
  }
  const firstToken = rule === 'tptp_file' ? undefined : parser[rule]().start;
  if (rule === 'tptp_file') {
    parser.tptp_file();
  } else {
    const rest = parser.getCurrentToken();
    if (rest.type !== -1) {
      errors.push({ line: rest.line, column: rest.column, message: `Unexpected '${rest.text}'`, offendingSymbol: rest });
    }
  }
  return { errors, symbols, firstToken };
}

export async function parseTptpDocument(
  text: string,
  useOptimizedGrammar = true
): Promise<TptpAntlrParseResult> {
  const startedAt = Date.now();
  const lines = text.split(/\r?\n/);

  try {
    const { errors } = await readTptpSyntax(text, 'tptp_file', useOptimizedGrammar);
    const diagnostics = errors.map(error => toDiagnostic(error, lines));
    return {
      ok: diagnostics.length === 0,
      diagnostics,
      summary: {
        elapsedMs: Date.now() - startedAt,
        syntaxErrorCount: diagnostics.length,
      },
    };
  } catch (error) {
    const diagnostic = createRuntimeDiagnostic(error);
    return {
      ok: false,
      diagnostics: [diagnostic],
      summary: {
        elapsedMs: Date.now() - startedAt,
        syntaxErrorCount: 1,
      },
    };
  }
}

function loadAntlrRuntime(): Promise<{ default: AntlrRuntime }> {
  return antlrRuntime ??= nativeImport('antlr4');
}

function loadGrammarModule<T>(
  cache: Map<boolean, Promise<T>>,
  kind: 'Lexer' | 'Parser',
  useOptimizedGrammar: boolean
): Promise<T> {
  let grammarModule = cache.get(useOptimizedGrammar);
  if (!grammarModule) {
    const [directory, grammarName] = useOptimizedGrammar
      ? ['optimized', 'TPTP_optimized']
      : ['original', 'TPTP'];
    const modulePath = path.resolve(
      __dirname, '..', '..', '..', 'parser', 'vendor', 'tptp-antlr',
      directory, `${grammarName}${kind}.js`
    );
    grammarModule = nativeImport<T>(pathToFileURL(modulePath).href);
    cache.set(useOptimizedGrammar, grammarModule);
  }
  return grammarModule;
}

function createErrorListener(syntaxErrors: AntlrSyntaxError[]): AntlrErrorListener {
  return {
    syntaxError: (
      _recognizer,
      offendingSymbol,
      line,
      column,
      msg
    ) => {
      syntaxErrors.push({
        line,
        column,
        message: msg,
        offendingSymbol,
      });
    },
  };
}

function toDiagnostic(error: AntlrSyntaxError, lines: string[]): Diagnostic {
  const line = clamp(error.line - 1, 0, Math.max(lines.length - 1, 0));
  const lineText = lines[line] ?? '';
  const startCharacter = clamp(error.column, 0, lineText.length);
  const tokenText = error.offendingSymbol?.text;
  const tokenLength = tokenText && tokenText !== '<EOF>' ? tokenText.length : 1;
  const boundedEndCharacter = Math.min(lineText.length, startCharacter + tokenLength);
  const endCharacter = boundedEndCharacter > startCharacter ? boundedEndCharacter : startCharacter;

  return {
    severity: DiagnosticSeverity.Error,
    range: {
      start: { line, character: startCharacter },
      end: { line, character: endCharacter },
    },
    message: `TPTP ANTLR parser: ${error.message}`,
    source: 'tptp-antlr',
  };
}

function createRuntimeDiagnostic(error: unknown): Diagnostic {
  const message = error instanceof Error ? error.message : String(error);
  return {
    severity: DiagnosticSeverity.Error,
    range: {
      start: { line: 0, character: 0 },
      end: { line: 0, character: 1 },
    },
    message: `Unable to run TPTP ANTLR parser: ${message}`,
    source: 'tptp-antlr',
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
