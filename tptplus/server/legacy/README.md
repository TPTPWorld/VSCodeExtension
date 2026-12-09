# Legacy TPTP language server code

The legacy code is in the process of being replaced by the ANTLR-based LSP.

## Live validation

[`validation.ts`](validation.ts) checks each document on open and edit. It
publishes `tptp-lsp` errors for common syntax issues, including missing
delimiters and malformed formulae or `include` directives. Unknown formula
roles produce warnings. Publishing an empty list clears resolved diagnostics.

The existing `tptp/parseWithAntlr` request provides grammar-based diagnostics on
demand. A live ANTLR implementation should publish those diagnostics for the
document version it parsed, using source token ranges. It can also check parsed
roles to retain the warnings.

## Completion

[`completion.ts`](completion.ts) returns fixed snippets for `fof`, `thf`, `tff`,
`cnf`, `tpi`, `tcf`, and `include`. The snippets let users tab through the
statement fields. Completion resolution adds a short description where one is
available.

An ANTLR implementation can use grammar context at the cursor to choose which
templates to offer and reuse their editable placeholders.

## Retired formatter

[`prettyPrintTPTP.ts`](prettyPrintTPTP.ts) is the historical character-based
formatter. It uses punctuation to place indentation and line breaks. The
current pretty-printer uses JJParser to format text and the ANTLR lexer’s
statement ranges for selection formatting and error recovery.
