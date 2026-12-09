# Legacy TPTP language server code

ANTLR now provides live checking and the explicit syntax check. See the [live checker design](../../doc/LIVE_CHECKER_DESIGN.md) for the typing and warning behavior.

## Live validation

[`validation.ts`](validation.ts) records the previous live checks for common
syntax issues and unknown formula roles. The [ANTLR live checker](../src/parser/liveAnalysis.ts)
uses source token positions and carries over the role warnings.

## Completion

[`completion.ts`](completion.ts) supplies the statement templates for `fof`, `thf`,
`tff`, `cnf`, `tpi`, `tcf`, and `include`. [Editor help](../src/editorHelp.ts) uses
the statement under the caret to offer a template or suggest formula roles.

## Retired formatter

[`prettyPrintTPTP.ts`](prettyPrintTPTP.ts) is the historical character-based
formatter. It uses punctuation to place indentation and line breaks. The
current pretty-printer uses JJParser to format text and the ANTLR lexer’s
statement ranges for selection formatting and error recovery.
