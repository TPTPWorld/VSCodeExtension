# Live TPTP checking in VS Code

## What happens while typing

Typing `fof(` at the start of a statement gives `fof().` with the caret inside when VS Code inserts the closing parenthesis. The same help is available for the other formula starters and `include`. This applies when typing with one caret and follows VS Code's usual bracket setting. An opening parenthesis in a predicate call behaves like an ordinary bracket. The existing statement templates let the student use Tab to fill in their fields. The editor can also show the current argument and suggest roles such as `axiom` for an assumption and `conjecture` for the claim to prove. [VS Code bracket settings](https://code.visualstudio.com/api/language-extensions/language-configuration-guide#autoclosing)

While the student edits a statement, the first comma allows a check of the name and the second allows a check of the role. These are the commas between the statement's arguments. A comma in `p(X,Y)`, `[X,Y]`, or a quoted name belongs to that part of the input. A student who types `fof(USA` can keep working on the name. At `fof(USA,` the underline appears on `USA` and explains what kind of name to use.

The whole statement is checked as soon as the caret leaves it. Typing over `).`, tabbing past the ending, clicking elsewhere in the document, moving with arrow keys, and switching editors all use the same rule. Going back into an already checked formula keeps its feedback visible until the next edit. For an unfinished statement with trailing whitespace, the caret can remain in the draft up to the next recognizable statement, so continuing on a new line is possible.

The whole statement is also checked after **3 seconds of inactivity** inside it. Editing or moving the caret within the draft restarts the wait. Set `tptpLanguageServer.liveCheckIdleSeconds` in VS Code Settings to change the delay. A value of `0` checks the whole statement as you type. Opening a file, saving, and running **TPTP: Parse with ANTLR** check the text as written. Live messages appear as underlines and in Problems.

## Warnings about single-use symbols

For example, try this pair of formulas in a TPTP editor.

```tptp
fof(fact,axiom,howl(wolf)).
fof(goal,conjecture,howls(wolf)).
```

`howl` and `howls` get yellow underlines when their statements are checked. Hovering over either word explains that it appears only once in the file and suggests checking its spelling. `wolf` appears twice. Changing `howls` to `howl` clears both spelling warnings.

The count covers user-defined predicates, functions, constants, and type names that the parser recognizes in formula bodies and type declarations in the current file. A declaration counts as an appearance, and `howl` and `'howl'` count together. Variables, built-in symbols such as `$true`, formula names, proof annotations, comments, and `include` directives are outside this count. A symbol supplied by an included file can therefore still get a warning. The parser can count symbols it recognizes before an error, so completing a broken formula can change warnings elsewhere in the file. A single use is legal and the warning invites the student to check it.

The first release also keeps the legacy warning for unknown formula roles. The recognized roles include `interpretation` and the older `fi_domain`, `fi_functors`, and `fi_predicates` spellings. The other semantic rules listed in `TPTP.g4` are later work.

## Formula positions and larger files

The ANTLR lexer finds where each statement begins and ends. The formatter uses those `formulaRanges` offsets for selection formatting and recovery. The live checker also uses the opening parenthesis, argument commas, and ending to decide which messages to show. In `fof().` the ending is already present, while the caret still indicates a draft. Each result is tied to the text version the checker received so an old result cannot restore a warning after a correction.

Live parsing runs outside the editor with one live request running at a time. It has a size limit of about half a million characters and a 2.5-second time limit per check. If live checking pauses, VS Code's language status offers a link to the full syntax command. The `tptpLanguageServer.maxNumberOfProblems` setting caps the number of messages shown per file, with syntax errors shown first. The next performance step is to check the edited statements first and reuse results from statements that did not change.

## Questions to discuss or test with students

- **Is three seconds enough thinking time?** Ask a student to pause in a name, a role, and a multiline formula. Notice when feedback feels helpful and when it interrupts them.
- **Do students understand how to finish a formula?** Watch them type over the ending, press Tab, use the arrow keys, and click elsewhere. See whether they expect the period to be inserted and understand where the caret lands.
- **Do the names and role suggestions explain what to do next?** Have a student write a fact and a conjecture from a blank file. See whether they can fix an uppercase name or a misspelled role using the message alone.
- **How much warning noise is appropriate for a first exercise?** Try an example that intentionally uses a constant or predicate once. Decide whether declarations and included files should affect the count, and whether students would benefit from a suggested alternate spelling.

Use the tutorial's country example for the fact-to-conjecture exercise. [TPTP first-order logic tutorial](https://tptp.org/UserDocs/TPTPWorldTutorial/LogicFOF.html)
