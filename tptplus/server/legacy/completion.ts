import { CompletionItemKind, InsertTextFormat } from 'vscode-languageserver/node';
import type { CompletionItem, CompletionOptions, Connection } from 'vscode-languageserver/node';

export function registerLegacyCompletion(connection: Connection): CompletionOptions {
  connection.onCompletion((): CompletionItem[] => [
    {
      label: 'fof',
      kind: CompletionItemKind.Keyword,
      data: 1,
      insertText: 'fof(${1:name}, ${2:axiom}, ${3:formula}).',
      insertTextFormat: InsertTextFormat.Snippet
    },
    {
      label: 'thf',
      kind: CompletionItemKind.Keyword,
      data: 2,
      insertText: 'thf(${1:name}, ${2:axiom}, ${3:formula}).',
      insertTextFormat: InsertTextFormat.Snippet
    },
    {
      label: 'tff',
      kind: CompletionItemKind.Keyword,
      data: 3,
      insertText: 'tff(${1:name}, ${2:axiom}, ${3:formula}).',
      insertTextFormat: InsertTextFormat.Snippet
    },
    {
      label: 'cnf',
      kind: CompletionItemKind.Keyword,
      data: 4,
      insertText: 'cnf(${1:name}, ${2:axiom}, ${3:clause}).',
      insertTextFormat: InsertTextFormat.Snippet
    },
    {
      label: 'include',
      kind: CompletionItemKind.Keyword,
      data: 5,
      insertText: "include('${1:filename}').",
      insertTextFormat: InsertTextFormat.Snippet
    },
    {
      label: 'tpi',
      kind: CompletionItemKind.Keyword,
      data: 6,
      insertText: 'tpi(${1:name}, ${2:axiom}, ${3:clause}).',
      insertTextFormat: InsertTextFormat.Snippet
    },
    {
      label: 'tcf',
      kind: CompletionItemKind.Keyword,
      data: 7,
      insertText: 'tcf(${1:name}, ${2:axiom}, ${3:clause}).',
      insertTextFormat: InsertTextFormat.Snippet
    },
  ]);

  connection.onCompletionResolve(item => {
    const descriptions = {
      1: 'First-order formula declaration',
      2: 'Typed higher-order formula declaration',
      3: 'Typed first-order formula declaration',
      4: 'Clause normal form declaration',
      5: 'Include another TPTP file'
    };

    if (item.data && descriptions[item.data as keyof typeof descriptions]) {
      item.detail = descriptions[item.data as keyof typeof descriptions];
    }

    return item;
  });

  return { resolveProvider: true };
}
