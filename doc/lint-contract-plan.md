# Plan: 3.21.0 lint result contract and source coordinates

Written 2026-12-23 against v3.20.3 (f896c38), ESLint 8.57.1. This is the working plan: do the
tasks in order and tick them here. Detailed requirements and regression cases are in three files
that are not in git:

- **Packet:** `local/eslint-plugin-sn-implementation-transfer-2026-12-23.md` (cases R01-R30)
- **Addendum:** `local/eslint-plugin-sn-addendum-01-coordinates-prb1971520-2026-12-23.md` (cases
  C01-C16, D01-D04). It overrides the packet, including the packet's deferral of coordinate work.
- **Addendum 2:** `local/eslint-plugin-sn-addendum-02-current-users-only-2026-12-25.md`. It
  overrides both: this release is only for needs of current users. It withdraws `sys_module`
  support (cases R21 and R22). The analysis is saved in `sys_module-support-plan.md`.

Where they differ from this plan, this plan wins. `doc/` is public and ships to npm, so keep it to
the plugin itself.

## 1. Goal

`snLint` must reliably distinguish **rejected source** from **a lint run that failed**, in every
output mode, and must report findings against the **user's real file name, line and column**, not
those of the preprocessed code. Also add `clone_cleanup_script` linting, tighten
`background`, handle PRB1971520 by platform version, and correct the docs.

Not in this release: `sys_module` or anything else that only SDK or editor integration needs,
ESLint 10, flat config, ESM conversion of this module, a public offset-map or JSON output format,
TypeScript/Fluent/XML, and any change to other tools.

## 2. Decisions (owner, 2026-12-23)

1. **Run ESLint in-process** with the ESLint 8 `ESLint` class, replacing the subprocess and the
   scraping of formatted text. This does part of phase 3 of `eslint10-upgrade-plan.md` early.
2. **`-L` accepts a documented subset**: `--rule`, `-f`/`--format` (`stylish`, `html`),
   `--max-warnings`, `--no-inline-config`, `--report-unused-disable-directives`. Anything else is a
   usage error.
3. **Count exit codes are capped at 250.** Reports and `-I` still give exact totals.
4. **Release as 3.21.0 on ESLint 8**, before the ESLint 10 upgrade.
5. **Source coordinates and the PRB1971520 notice are required in 3.21.0.** Neither may be deferred
   without the owner's approval.

Defaults chosen in this plan (change them if you disagree):

- `-H` with input that expands to several files is rejected. Merging waits for ESLint 10 work.
- Code-line totals for empty or comment-only source become 0 (now 1).
- `-I` line counts omit `//` comment-only lines, as the help says. Totals drop for users whose
  code has them, so the release notes must say so. (Owner decision, 2026-12-24.)
- PRB1971520: `snLint` rejects alts that the target platform can't run (task 16). For the tables
  that Brazil fixed, that check is off unless `SN_LINT_RESTRICT_ES_OVERRIDE` is set.
- `background` keeps its name. No `bg` alias.
- `clone_cleanup_script` has one alt, `global`.
- Findings inside code that `snLint` generated or rewrote follow the policy in §5.

## 3. Exit codes

| Code | Meaning |
|---|---|
| 0 | All source accepted, or `-h`, `--version`, `-s`, `-g` succeeded |
| 1-250 | Source rejected. Failed-file count, or finding count with `-c`/`-p`, capped at 250 |
| 251 | Command-line syntax error (existing yargs path) |
| 252, 253 | Reserved |
| 254 | Operational failure: config, globals, input, engine, plugin, rule or internal error |
| 255 | Invalid switch combination or value, or refused setup operation (existing) |

- A single file without `-c`/`-p` gives 0, 1 or 251-255 only.
- `-r` makes warnings count as rejection, as now.
- An operational failure stops the run and overrides any count. stderr names the input and
  the cause, and says that the run is incomplete. `-I` prints no totals in that case.

## 4. What was reproduced on 3.20.3

| Case | Result now | Verdict |
|---|---|---|
| Syntax error, unterminated string or comment, `class` in ES5 | 1, good report | Right; protect |
| ESLint can't load plugin or config | 1, empty stdout | **Bug:** looks like rejection |
| Same with `-c` (also `-c -I`), or unknown formatter with `-c` | 0 | **Bug:** false success |
| Bad ESLint option with `-p` | 0 | **Bug:** false success |
| Engine failure with `-I` | Prints `0 0 1` | **Bug:** made-up totals |
| `-c` with 256 findings; with 257 | 0; 1 | **Bug:** wraps around |
| `-c` with 255 findings | 255 | **Bug:** collides with setup errors |
| `-H` on a directory of 2 files | Two concatenated HTML documents | **Bug** |
| `-L '(-f,json)'` | 254 with a stack trace | Should be a usage error |
| `-I` on empty or comment-only source | 1 code line | **Bug** (minor) |
| Unsupported table, missing input, missing RC or `snglobals` | 254 | Already right; protect it |

Also found:

- Reported positions are wrong wherever preprocessing changed the text:

  | Script (table, alt) | Reported | Actual |
  |---|---|---|
  | Script Include class, first line (`scoped-es12`) | 1:95 | 1:31 |
  | Client `onLoad`, first line (`iso`) | 1:84 | 1:21 |
  | `sp_widget.client_script`, first line | 1:35 | 1:20 |
  | `sys_ux_client_script` arrow function, first line | 1:35 | 1:9 |
  | `sysauto_script` (`global`), after `const` on the line | 2:16 | 2:18 |
  | Same, after a multi-line template literal | 4:3 | 4:5 |
  | Same, inside and after a two-line arrow body | 6:34, 7:5 | 7:9, 8:5 |

  Lines after an inline insertion are already right and must stay so. The last row shows
  that legacy rewrites can shift line numbers too, for the rest of the file.
- Reports name the pseudo-path (`sys_script_include/scoped-es12/Testing.js`), not the user's file.
- PRB1971520 has no check in the code, only a README warning. `global-es12` is accepted for
  every affected table (tried with `cert_audit`, `sys_script_fix`, `sysauto_script`), so modern
  code passes lint even where the platform would run it as ES5.
- `background` has been supported since 3.20, with alts `global`, `scoped-es5` and `scoped-es12`. It
  wrongly accepts `current`.
- Running `snLint.js` straight from this checkout can't resolve the plugin, because ESLint looks
  for it by package name. Fixed by task 4.
- Found while writing the contract suite:
  - **Piped reports over 64 KB are cut off**, text and HTML, with a normal exit status, because of
    `process.exit()` right after `stdout.write()`. This affects anything that captures `-H` output.
  - A module missing at startup exits 1, like rejected source.
  - An `.eslintignore` in the working directory that matches the script makes it pass unchecked.
  - An `eslint.config.js` in the working directory stops ESLint: 1, or 0 with `-c`.
  - `-d` writes to stdout, which corrupts `-I` output.
  - A rule that throws, an unknown rule and an invalid `ecmaVersion` all look like rejected source.
  - `-I` counts `//` comment-only lines as code, though the help says they are omitted. Block
    comments are omitted correctly. Fixed 2026-12-24; see §2.

## 5. Source coordinate design (addendum §2)

Original text → preprocessing with a private edit map → ESLint findings → findings corrected to
the original → `stylish`/`html` formatter.

- **One map per input,** in a new internal module `lib/SourceMap.js`. It holds the current text as
  ordered segments, each either *copied* from an original offset or *generated*. Every
  preprocessing step edits through it, recording the edit as it is made. Because segments always
  refer to the original, multi-stage edits compose without adding offsets across stages.
- **Offsets** are zero-based UTF-16, spans half-open. Convert ESLint's line/column to an offset
  using the preprocessed text, map it, then convert back using the original's line starts. Use
  ESLint's own line breaks (LF, CRLF, CR, U+2028, U+2029), and account for its BOM removal.
- **Map start and end separately.** Never add an end that ESLint didn't give, and never publish an
  inverted range.
- **Copied text maps exactly,** including code inside a rewritten arrow function's body.
- **Generated or rewritten text has no exact position.** Report the start of the original construct
  that caused the edit, drop the end, and append `[approximate position]` to the message. With no
  such construct, report at file level with the same kind of note. Never drop a finding.
- **Correct once, before formatting,** so text and HTML always agree. Rule, severity, totals and
  exit status don't change. Remove `fix` and `suggestions`, whose ranges refer to preprocessed text.
  Set the result's `source` to the original text.
- **Names:** reports show the pseudo-path, which is also what ESLint uses to pick configuration. Its table and alt are useful to the reader. (Corrected 2026-12-29. In 3.21.0 and 3.21.1 reports showed the path as the user gave it, because of a requirement that has been withdrawn.)
- **A map inconsistency is an internal error (254),** never a silently wrong position.
- **Edge cases** (settled by the task 8 cases):
  - A finding that starts exactly where text was only inserted gets that position, with no note.
  - The end of the preprocessed text is the end of the original, so an unclosed brace is reported
    there even if code was appended.
  - A BOM must not cause a finding or shift a column, even if text is inserted before it.
  - `sa_pattern` positions refer to the user's file, so the generated-code listing must number its
    lines by the original line, and not number lines that have none.
- **No remaining limits known:** `sa_pattern` positions turned out to be exact too, as are all
  legacy rewrites outside of the rewritten tokens.

Nothing about the map is exposed to callers, and no caller needs to adjust positions.

## 6. Testing strategy

**A. Unit tests, this repo (`test/`).** Rule tests, plus tests for new pure functions
(exit-code calculation, `-L` parsing, result classification, and the source map).

**B. External tests, `@admc.com/eslintplugin-sn-test` (`../eslintplugin-sn-test`).** This is the
acceptance suite. It runs the *installed package's* `snLint` as a user would.

- *Existing suite:* each `<N>scripts/<alt>/<table>/<name>.js` is linted with `-c` and must exit `N`.
  `populateTest.bash` generates the tests, which are git-ignored. New samples
  go here, with no harness change.
- *New contract suite:* the existing harness checks only the status of `-c` runs, so add
  `test/contract/*-test.js`. Table-driven cases give arguments, stdin, working directory and
  environment, and check status, stdout, stderr, totals and that the source is unchanged. Name
  each case with its R-number. `test/.gitignore` ignores only the numeric directories, so
  these are committed.
- *Report baseline:* save the 3.20.3 text report for every existing sample, then compare after the
  in-process change. Exit status alone wouldn't reveal a changed rule or line number. After
  the coordinate work, only file names, positions and the approximate-position note may differ;
  review those differences, then save a new baseline.
- *Coordinate cases:* in the contract suite, check exact line and column numbers in text and HTML.
  Work out expected numbers by hand from the sample, never by running the mapper.

**Three gates, using B each time:**

1. **Before coding:** installed 3.20.3. New contract cases for the bugs above must fail.
2. **Before publishing:** `npm pack` here, then in the test project
   `npm install --no-save <tarball>`. Don't use the symlink method from its README: it tests
   the checkout, not the package contents, and hits the resolution problem in §4.
3. **After publishing:** update the test project's dependency to `^3.21.0`, install from the
   registry, check the resolved version, rerun everything, then commit, version and publish that
   project. It can't come first: its lock file must name a version that is in the registry.

**Commands** (Node 24 or 26):

```bash
npm test                                       # this repo; 469 pass
npm run lint                                   # either project: lints its own code, not samples
npm run setup                                  # test project, after adding samples
npm test                                       # test project; 454 pass, 304 fail, 1 skipped (*)
npm run test:contract                          # test project; just the contract suite, 70 s
npm run baseline                               # test project; 165 of 260 samples differ (*)
```

(*) Expected failures on 3.20.3: 289 contract cases tagged `[bug in 3.20.3]`, five `background`
tests, seven `clone_cleanup_script` tests, and three for `const`. Any other failure is a regression.
The "large piped report" case depends on timing, and may pass on 3.20.3 if the computer is busy.

To run the contract suite or the baseline compare against this checkout, set `SN_PLUGIN_DIR` to
its directory. Since task 11 neither shows any failure or difference. The saved baseline is
of this checkout as of task 15a, so 3.20.3 differs from it.

## 7. Tasks

One commit per task or less: failing test, fix, green suite, tick. Compact the session at each
group heading. A checked box is the only sign that a task is finished; "*Done when:*" gives the
condition for checking it.

### Group 1: safety net

- [x] **1. Get mocha working on Node 26** in both repos (upgrade it; confirm on 24 and 26). Make
  parallel mode the test project's `npm test`. *Done when:* 237 and 242 pass on both versions,
  with only the three known `clone_cleanup_script` failures. (Finished 2026-12-24 with mocha 12.)
- [x] **2. Report baseline** in the test project, captured from 3.20.3, with a compare script.
  *Done when:* comparing 3.20.3 to itself is clean. (Finished 2026-12-24: `reportBaseline.js`. It
  also compares exit values and the preprocessed code sent to ESLint, which task 10 needs.)
- [x] **3. Contract suite** in the test project. R01-R10, R12-R20, R23, R25-R30. *Done when:* cases
  for the §4 bugs fail on 3.20.3, the "already right" cases pass, and nothing else fails
  unexplained. (Finished 2026-12-24: 232 cases. All 95 failures are tagged `[bug in 3.20.3]`, and
  no tagged case passes. The 256-failed-files case is skipped until ESLint runs in-process.)

### Group 2: result contract (`snLint.js`)

- [x] **4. In-process ESLint** (packet §5A, §5B). Start with a short trial: `useEslintrc: false`,
  `overrideConfigFile`, and the plugin object passed through `plugins`, with an unmodified
  user `sneslintrc.json`. *Done when:* baseline compare is clean and `snLint.js` works from this
  checkout. Watch for:
  - Paths in reports: make `filePath` relative before formatting.
  - Bad parser options are reported as a fatal *parse* message, and an unknown rule as an ordinary
    finding. Both are config errors, so detect them (e.g. first lint empty source) and exit 254.
  - Ignored paths (`.eslintignore`, dotfiles) must not produce a false success.
  - Config checks that ran in the child now share this process: `-d`/`DEBUG` output must go to
    stderr, never stdout.

  (Finished 2026-12-24: `lib/LintEngine.js`. 0 of 245 samples differ, and 80 of the 98 tagged
  contract cases now pass. A file that ESLint refuses to lint is a 254 failure, and
  `ignorePatterns` in the RC file no longer has any effect.)
- [x] **5. Exit codes and failures** per §3: cap, operational override, no totals on failure, and
  input named on stderr. Send top-level load failures to 254. Set `process.exitCode` instead of
  calling `process.exit()` after output. *Done when:* R07-R10, R12-R17, R27.
  (Finished 2026-12-24. Also: with `-c`, warnings that exceed `--max-warnings` are now counted,
  where 3.20.3 exited 0. Rule `sn-workaround-iife` no longer writes a debug message to stderr.)
- [x] **6. `-L` subset** per §2, with a clear usage error for the rest. *Done when:* R20.
  (Finished 2026-12-24 with task 4, which needed it: `lib/parsePassThru.js`. Adds dependency
  `levn`, which ESLint itself uses to parse `--rule` values.)
- [x] **7. Small fixes:** `-H` multi-file rejection (R19), and declare `yargs` in `package.json`
  (used but undeclared). The `-I` line counts (R28) were fixed early, on 2026-12-24. *Done when:*
  all contract cases pass against a packed tarball. (Finished 2026-12-24, with yargs 18.2.1. By
  owner decision, input directories with nothing to lint are now a 254 failure instead of 0.)

R11 (child launch, signal, buffer failures) no longer applies once there is no child process.

### Group 3: source coordinates (addendum §2, design in §5)

Start only when Group 2's baseline compare is clean, so that position changes can be told apart
from accidental ones.

- [x] **8. Failing cases first:** the §4 position table and C02-C14 in the contract suite.
  (Finished 2026-12-24: `test/contract/coordinates-test.js`, 112 cases, nearly all in both text and
  HTML. 94 fail on 3.20.3, all tagged. The other 18 protect positions that are already right.)
- [x] **9. `lib/SourceMap.js` with unit tests:** insertion, deletion, replacement, several stages,
  edit boundaries, EOF, LF/CRLF, BOM, tabs and astral characters. *Done when:* C04-C07 at unit
  level. (Finished 2026-12-25: 60 tests. Nothing uses the module until task 10. A position from
  ESLint that isn't in the preprocessed text becomes file-level with the note, not a failure.)
- [x] **10. Route every preprocessing step through the map:** Script Include and client directive
  insertions, widget and `sys_ux_*` wrappers and suffixes, the appended UI Action call, the
  `const`/template/arrow rewrites, and `sa_pattern`. *Done when:* the text sent to ESLint is
  identical to before for every existing sample. (Finished 2026-12-25: `lib/preprocess.js`. It
  was also compared to the old code with every sample as each kind of table, and with random code.
  The only difference is for `const const`, which is a syntax error anyway.)
- [x] **11. Correct results and names before formatting.** Remove the summary line about `--fix`,
  because `snLint` has no such option. Check `mergeEslintHtml.js` with the new
  output, and the generated-code listing for `sa_pattern`. *Done when:* C02-C16 pass in text and
  HTML, R05, R06, R13, R16 and R30 still pass, and the baseline differences are reviewed.
  (Finished 2026-12-25. All 114 coordinate cases pass against a packed tarball. In the baseline, 107
  file names changed, and 2 of 110 findings moved, both to the right position. New baseline saved.)
- [x] **11a. False findings that preprocessing causes.** *Done when:* the failing cases pass, and
  findings in the baseline don't change. (Finished 2026-12-25:
  `test/contract/falseFindings-test.js`, 53 cases. These valid scripts are now accepted.)
  - `sys_ux_*` function expressions, `(function(a) { ... })`, got a "Missing semicolon" warning if
    on one line, without final newline, with CRLF line breaks, or with a comment or blank line at
    the end.
  - `sys_ux_*` and `sp_widget.link` functions with a comment at the end of the first line got a
    `no-unused-expressions` error.
  - In legacy code, arrow functions without params or braces, like `() => 1`, got two errors about
    `undefined`.
  - Client UI Actions that start with a `//` comment got an "is defined but never used" error.

  The directives are now block comments right next to the code, not line comments at line ends.

### Group 4: script types and platform versions (owner requests 2026-12-24)

Tasks 12 and 13 (`sys_module`) were withdrawn on 2026-12-25, before any work on them. The other
numbers stay the same.

- [x] **14. `background`:** report `current` as undefined, because it is always null there.
  Otherwise keep the general server rules, which is what Script Includes get apart from their
  matching-name exemption. Update the "up to Zurich" comment in `exports.js`: the page still has no
  ES-level toggle, so the level comes from the scope. *Done when:* `current` samples fail in all
  three alts, and existing samples still pass. (Finished 2026-12-25. Also, scripts that declare
  their own `current` are now accepted. They got a `no-redeclare` error.)
- [x] **15. `clone_cleanup_script`:** add with the single alt `global`, using general global server
  rules at ES5. The platform always runs these in global scope at the legacy level. It ignores the
  record's scope field and its ES-level toggle, and the vendor doesn't plan to honor the toggle.
  Other alts are therefore rejected (254). Report `current` as undefined, as for `background`.
  Three failing tests already exist in the test project (`good`, `current`, `es6Class`). *Done
  when:* those pass, plus new samples for scoped logging and an invalid `global-es12` alt.
  (Finished 2026-12-26.)
- [x] **15a. Replace the `const`, template literal and arrow function substitutions.** ESLint can't
  parse these with `ecmaVersion: 5`, and has no setting to allow them, so `snLint` rewrites them to
  ES5. The rewrites cause wrong results:

  - A variable used only in `${...}` gets a false "never used" error. An undefined one is missed.
  - Backticks inside ordinary strings, and nested calls like `() => gs.a(gs.b(1))`, cause false
    syntax errors.
  - Reassignment of a `const` is missed.

  Instead, parse legacy source as ES6 and reject unsupported syntax with a new rule. In a trial with
  the 119 legacy samples, 111 gave the same findings. The others are five `let` or `class` samples
  with a clearer message, and three "good" samples that reassign a `const`.

  - [x] a. *Owner:* ran a probe of ES6 syntax in ES5 mode on Australia and Brazil, 2026-12-26.
    Results are below.
  - [x] b. New rule, not `no-restricted-syntax`, because a user's own setting for that would replace
    ours. Allow what works: `const`, template literals (also tagged), arrow functions, method
    shorthand, regex flag `y`, and `\u{...}` escapes in strings. Reject everything else that ES6
    adds: `let`, `class`, `super`, `new.target`, default and rest params, spread, destructuring,
    `for...of`, generators, shorthand and computed properties, binary and octal literals, regex flag
    `u`, and `\u{...}` in identifiers. ES2016 and later stays a syntax error.
  - [x] c. The rule also reports these uses of `const`, which an ES6 parser accepts: declared in a
    loop body, unless in a function inside of that loop (silently keeps the first value, so the
    message says to use `var`); declared in the head of a `for...in` (syntax error); a second
    declaration of the same name anywhere in the function, including in an inner block (syntax
    error); used outside of its block (works, but confusing, and is reported now).
  - [x] d. Reassigning a `const` is an error, because ES5 mode silently ignores the new value.
    `no-const-assign` does that. Correct the three samples.
  - [x] e. Set the ES6 parser level exactly where `rewriteModernSyntax` applies now, then remove
    that function. Keep the table-specific edits. Rule `supports-let` tests the parser level, so
    adapt it or the test project's use of it.
  - [x] f. Cases for each kind of syntax and each `const` case, both rejected and allowed. Review
    all baseline differences. Update `doc/README.md`, `CLAUDE.md` and the release notes list. The
    notes must say that `const` in a loop and reassigned `const` are new errors.

  Finished 2026-12-26: rule `es5-mode-syntax`. Details that differ from the above, or aren't in it:

  - `lib/LintEngine.js` sets the ES6 level and enables the rule, not `exports.js`, so that custom
    tables without an ES level, and config files that explicitly specify ES5, still work.
  - UI Action alts like `iso_global`, which run on both client and server, continue to allow `let`
    and the like. They get only the `const` checks.
  - `iso_scoped-es12` and `noniso_scoped-es12` were parsed as ES5. Now they get ES2024.
  - `no-case-declarations` is off for ES5 mode, because its reason is block scope.
  - `sys_ui_page.processing_script` and ES5 `sys_variable_value` scripts were never rewritten, so
    they rejected all ES6 syntax. Now they are like the others. (Owner decision, 2026-12-26.)
  - MID scripts get the same rule, because the probe gave the same results on a MID Server.

  Probe results: an ES5 mode `const` is scoped to the function and set once for each call. Later
  assignments, including the declaration itself in the next pass of a loop, are silently ignored: a
  loop over 0, 1, 2 gave `0,0,0`.

  The plugin supports Australia and later (owner, 2026-12-26). The results on Australia, Brazil and
  a MID Server are identical. The platform docs call most of the allowed syntax "Not Supported",
  meaning not validated.

- [x] **16. Reject ES levels the target platform can't run (PRB1971520).** This is a protective
  check: linting as `global-es12` where the platform runs the script as ES5 gives false confidence,
  so refuse it (254) and never substitute another alt. The message names the table, the reason and
  the alt to use.

  Configurations that lint global `sys_processor` scripts as `global-es12` will start failing.
  That is intended: the platform only ever runs them at the legacy level,
  so those lints were wrong.

  | Table | `global-es12` is rejected |
  |---|---|
  | `sys_processor` | Always. Not fixed in Brazil, and no fix expected |
  | `sys_atf_step_config.step_execution_generator` | Always. Not fixed in Brazil |
  | `cert_audit`, `sysauto_script`, `sys_script_fix` | Only with `SN_LINT_RESTRICT_ES_OVERRIDE` |

  - [x] a. *Owner:* tested `sys_atf_step_config.step_execution_generator` on 2026-12-27. Not fixed:
    on both Australia and Brazil, a global step config with the ES12 toggle on still ran in ES5
    mode (`const` in a loop gave `0,0,0`). `.description_generator` needs no test for this:
    `snLint` allows only `global` for it.
  - [x] b. Implemented in `lib/esOverride.js`, called by `snLint.js` after it validates the alt. Any
    non-empty value of the variable turns on the last row. `sysauto_script.condition` and scoped
    alts are never affected. The CLI help describes the variable.
  - [x] c. Contract cases for each table with the variable set, empty and unset, in
    `test/contract/esOverride-test.js`: 33, of which 3.20.3 fails 9.

### Group 5: docs (packet §5D, addendum §3)

- [x] **17. CLI help:** remove the nonexistent `-T`, correct `eslint-plugin-rc` in messages, and
  document exit codes and the `-L` subset. Also corrected: `-v` never had any effect, and the help
  now says so; pseudo-paths always include the alt. Cases are in `test/contract/help-test.js`.
- [x] **18. `doc/README.md`,** then `npm run toc`:
  - Add `clone_cleanup_script` to the "Supported Now" table, with its alt and a footnote giving
    the version, as for other tables.
  - Document exit codes and the `-L` subset.
  - Replace "All server and MID scripts are evaluated with ES5".
  - Fix `globa-es12`, `iso_global_es12` and the repeated `global-es12[^n]` entries.
  - Reconcile notes `[^o]` and `[^p]` on UI Actions.
  - The table lists `global-es12` for `sys_atf_step_config.description_generator`, but the code
    allows only `global`. Correct the doc, not the code.
  - Real file names and positions in reports, including the approximate-position note.
  - Also corrected: default alt of `sys_variable_value`, missing `scoped-es12` for
    `sys_ui_action.script`, footnotes, and a stray copy of the PRB list. `test/readme-test.js`
    now compares the table with the code.
- [x] **19. PRB1971520 notice (required)** in `doc/README.md`, replacing the current caveat. The
  owner's test on 2026-12-24 overrides the "scheduled correction" wording in addendum §3.4. Say:
  - The maintainer verified on a Brazil developer instance that the global ES-level override now
    works for `cert_audit`, `sysauto_script` (main Script field) and `sys_script_fix`.
  - It is not fixed for `sys_processor` or `sys_atf_step_config.step_execution_generator`, so
    `snLint` always rejects `global-es12` for these.
  - Before Brazil, set `SN_LINT_RESTRICT_ES_OVERRIDE`. Without it, `snLint` accepts modern code
    that those instances can't run. Don't claim which earlier patches have the fix.
  - The PRB never affected scoped scripts or `sysauto_script.condition`.

  *Done when:* D01, D03 and D04 in both READMEs, and D02 adapted to the verified status.
- [x] **20. Other docs:** `CLAUDE.md` (no more `eslint --stdin`), the test project's README
  (tarball method, contract suite), and `eslint10-upgrade-plan.md` (what this release finished).

### Group 6: release

- [x] **21. Gate 2** on the final tarball, on Node 24 and 26, plus a global install into a temporary
  prefix (R26). Review the tarball's file list, and check that it has `lib/SourceMap.js` and the
  PRB1971520 notice (C16, D01).

  Passed 2026-12-27, with the version set to 3.21.0. On Node 24.21.0 and 26.8.2 each: 469 unit
  tests, 759 tests in the test project with none skipped, and no baseline differences. The global
  install works. The tarball omits only development files. If anything other than `doc/` changes
  before publishing, repeat this.
- [x] **21a. Release notes** in `doc/release-notes.md`. Besides the new features, list what may surprise existing users:
  - Exit codes per §3, with counts capped at 250.
  - `-L` accepts only the documented subset.
  - `-I` line totals drop for source with `//` comment-only lines, and are 0 for no code.
  - `ignorePatterns` and `.eslintignore` have no effect, and naming a dot file is a failure.
  - Directories with nothing to lint are a failure.
  - `-H` with a directory of several files is rejected.
  - `-c` counts warnings that exceed `--max-warnings`.
  - `-d` output goes to stderr.
  - Some valid scripts that were rejected are now accepted (task 11a).
  - `background` scripts that use `current` without declaring it are rejected.
  - In ES5 mode scripts, a `const` in a loop and a reassigned `const` are errors (task 15a).
  - ES5 mode `sys_ui_page.processing_script` and `sys_variable_value` scripts may use `const`,
    template literals and arrow functions, like other ES5 mode scripts.
  - ES5 mode scripts may use method shorthand, tagged templates, regex flag `y` and `\u{...}`.
  - Findings inside template literals are no longer hidden. That includes `no-backtick-curlyref` for
    `${...}` in ES5 `sp_widget.script`.
  - Unsupported ES6 syntax is reported by rule `es5-mode-syntax`, not as a parsing error.
  - Reports give the file name as the user specified it, not the `table/alt/name.js` path.
  - Reports no longer mention ESLint's `--fix` switch, which `snLint` doesn't have.
  - The `sa_pattern` code listing has the line numbers of the user's file.
  - Alt `global-es12` is rejected for `sys_processor` and
    `sys_atf_step_config.step_execution_generator`, because no ServiceNow release runs those as ES12
    in global scope. With `SN_LINT_RESTRICT_ES_OVERRIDE` set, also for `cert_audit`,
    `sysauto_script` and `sys_script_fix` (task 16).
- [x] **22. Publish 3.21.0** (owner authorizes) and tag it `v3.21.0`. (Published 2026-12-27.)
- [x] **22a. Gate 3, and publish the test project** (owner authorizes):
  - [x] a. Require `@admc.com/eslint-plugin-sn` `^3.21.0`, and install it from the registry.
  - [x] b. `npm run setup`, then all tests on Node 24 and 26, and the baseline.
  - [x] c. In its README, say that the cases tagged `[bug in 3.20.3]` must now pass.
  - [x] d. Increment its minor version, 3.16.3 to 3.17.0. Commit, tag, push and publish.
- [x] **23. Handback report** (packet §8, addendum §6) in `local/`: evidence, a
  before/after position report, any remaining position limits, versions, exit-code contract, and
  the notes in `local/handback-notes.md`. Say that `sys_module` was withdrawn before any of it was
  implemented.
- [x] **24. Restore pseudo-paths in reports** in 3.21.2, for text, HTML, stdin and merged reports, with the corrected positions unchanged. This reverses the file name part of tasks 8, 11 and 18. Then release the test project as 3.17.1. (Finished 2026-12-29.)

## 8. Open items (none block starting)

- `sys_module` support is deferred without a date. Users can already lint modules through their own
  `sneslintrc.json`. That configuration, the design and the known gaps are in
  `sys_module-support-plan.md`.
- Hooking lint into the toolbar of the platform's background-script page is instance-side work, not
  part of this module. It can call `snLint -t background`.
- Unknown callers that use unsupported `-L` switches, or exact exit counts over 250.
- The bugs listed in §8 of `eslint10-upgrade-plan.md` (UI Action logging, `sys_ws_operation` glob)
  change lint results, so they stay with that upgrade.
