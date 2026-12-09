# TPTP ANTLR Parser

The ANTLR command uses the optimized variant by default. To use the original
variant, set `USE_OPTIMIZED_ANTLR_GRAMMAR` to `false`, run `npm run compile` from
`tptplus`, and reload the extension. The command reports the selected variant.
[Client command](../../../../client/src/antlrParser/command.ts)

## Grammar sources

- `original/TPTP.g4` is the metagrammar converter output from
  `SyntaxBNF-v10.0.0.1` in `TPTPWorld/SyntaxBNF` at
  `22e70448b43609ed0a7b3f777d190407db2db2da`.
  [BNF input](https://github.com/TPTPWorld/SyntaxBNF/blob/22e70448b43609ed0a7b3f777d190407db2db2da/SyntaxBNF-v10.0.0.1)
  [Converter](https://github.com/TPTPWorld/SyntaxBNF/blob/22e70448b43609ed0a7b3f777d190407db2db2da/BNFMetaGrammar/BNF2ANTLR/bnf2antlr_meta.py)
- `optimized/TPTP_optimized.g4` is a byte-for-byte copy from
  `jzxia/TPTP_SyntaxBNF` on `feat__BNF2ANTLR_postprocessor` at
  `a6d5192d14972e69caca641355c0f5dd071ce188`. Upstream generated it from
  `SyntaxBNF-v10.0.0.2` with its ANTLR postprocessor.
  [Pinned grammar](https://github.com/jzxia/TPTP_SyntaxBNF/blob/a6d5192d14972e69caca641355c0f5dd071ce188/BNFMetaGrammar/ANTLRGrammar/converted_by_meta/TPTP_optimized.g4)
  [Postprocessor](https://github.com/jzxia/TPTP_SyntaxBNF/tree/a6d5192d14972e69caca641355c0f5dd071ce188/BNFMetaGrammar/BNF2ANTLR/postprocessor)

| Grammar | SHA-256 |
| --- | --- |
| `original/TPTP.g4` | `1522eccb8b05167e45eede09a3718ba814496c87fa5cb330ba217fc78214abcd` |
| `optimized/TPTP_optimized.g4` | `3b061be0a897feaa359e26b3f7575a1cfb1c3301818e270c769b24fb751086d6` |

Each grammar is vendored alongside a JavaScript lexer, parser, and listener
generated with ANTLR 4.13.2. The filenames follow the grammar declarations. The local
`package.json` lets the CommonJS server load the generated ES modules through
dynamic imports. The extension runs the generated parser with parse trees disabled.

## Updating a vendored grammar

Pin the upstream commit and copy the optimized grammar to a temporary directory.
To update the original variant, run the corresponding metagrammar converter
with the selected BNF input and `-o <build-dir>/TPTP.g4`.

Run ANTLR from the directory containing the grammar. Use `TPTP.g4` for the
original variant.

```sh
java -jar /path/to/antlr-4.13.2-complete.jar -Dlanguage=JavaScript -o generated TPTP_optimized.g4
```

Copy the grammar and the three generated JavaScript files to the matching
vendor directory. Update the pinned source and checksum above. If the ANTLR
version changes, update the server's `antlr4` dependency and lockfile to match.
Run `npm run test:unit` from `tptplus` to compile and test both parser variants.
