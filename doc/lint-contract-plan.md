# Plan: 3.21.0 lint result contract and `sys_module` support

Written 2026-12-23 against v3.20.3 (f896c38), ESLint 8.57.1. This is the working plan: do the
tasks in order and tick them here. Detailed requirements, and the R01-R30 regression cases
cited below, are in the requirements packet (not in git):
`local/eslint-plugin-sn-implementation-transfer-2026-12-23.md`. Where the two differ, this
plan wins. Keep organization-specific details out of this file: `doc/` is public and ships to npm.

## 1. Goal

`snLint` must reliably distinguish **rejected source** from **a lint run that failed**, in every
output mode. Also add `sys_module` (server ESM) linting and correct the docs.

Not in this release: ESLint 10, flat config, ESM conversion of this module, coordinate mapping,
TypeScript/Fluent/XML, and any change to the downstream uploader.

## 2. Decisions (owner, 2026-12-23)

1. **Run ESLint in-process** with the ESLint 8 `ESLint` class, replacing the subprocess and the
   scraping of formatted text. This does part of phase 3 of `eslint10-upgrade-plan.md` early.
2. **`-L` accepts a documented subset**: `--rule`, `-f`/`--format` (`stylish`, `html`),
   `--max-warnings`, `--no-inline-config`, `--report-unused-disable-directives`. Anything else is a
   usage error.
3. **Count exit codes are capped at 250.** Reports and `-I` still give exact totals.
4. **Release as 3.21.0 on ESLint 8**, before the ESLint 10 upgrade.

Defaults chosen in this plan (change them if you disagree):

- `sys_module` has one alt, `scoped-es12`, which is therefore its default.
- `-H` with input that expands to several files is rejected. Merging waits for ESLint 10 work.
- Code-line totals for empty or comment-only source become 0 (now 1).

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

- Running `snLint.js` straight from this checkout can't resolve the plugin, because ESLint looks
  for it by package name. Task 4 should fix that. Until then, test an installed copy.
- Not reproduced, from reading the code: a failing top-level `require` exits 1 (Node's default),
  and `process.exit()` right after `stdout.write()` can truncate piped output.

## 5. Testing strategy

**A. Unit tests, this repo (`test/`).** Rule tests, plus tests for new pure functions
(exit-code calculation, `-L` parsing, result classification).

**B. External tests, `@admc.com/eslintplugin-sn-test` (`../eslintplugin-sn-test`).** This is the
acceptance suite. It runs the *installed package's* `snLint` as a user would.

- *Existing suite:* each `<N>scripts/<alt>/<table>/<name>.js` is linted with `-c` and must exit `N`.
  `populateTest.bash` generates the tests, which are git-ignored. New `sys_module` samples
  go here, with no harness change.
- *New contract suite:* the existing harness checks only the status of `-c` runs, so add
  `test/contract/*-test.js`. Table-driven cases give arguments, stdin, working directory and
  environment, and check status, stdout, stderr, totals and that the source is unchanged. Name
  each case with its R-number. `test/.gitignore` ignores only the numeric directories, so
  these are committed.
- *Report baseline:* save the 3.20.3 text report for every existing sample, then compare after the
  in-process change. Exit status alone wouldn't reveal a changed rule or line number.

**Three gates, using B each time:**

1. **Before coding:** installed 3.20.3. New contract cases for the bugs above must fail.
2. **Before publishing:** `npm pack` here, then in the test project
   `npm install --no-save <tarball>`. Don't use the symlink method from its README: it tests
   the checkout, not the package contents, and hits the resolution problem in §4.
3. **After publishing:** update the test project's dependency to `^3.21.0`, install from the
   registry, check the resolved version, rerun everything, then commit and version that project.

**Commands** (use Node 24: mocha 10 can't start on the default Node 26):

```bash
npm test                                       # this repo; 237 pass at baseline
npm run setup                                  # test project, after adding samples
npx mocha --recursive --parallel --jobs 6      # test project; 242 pass, 45 s at baseline
```

## 6. Tasks

One commit per task or less: failing test, fix, green suite, tick. Start a fresh session at each
group heading.

### Group 1: safety net

- [ ] **1. Get mocha working on Node 26** in both repos (upgrade it; confirm on 24 and 26). Make
  parallel mode the test project's `npm test`. *Done:* 237 and 242 pass on both versions.
- [ ] **2. Report baseline** in the test project, captured from 3.20.3, with a compare script.
  *Done:* comparing 3.20.3 to itself is clean.
- [ ] **3. Contract suite** in the test project. R01-R10, R12-R20, R23, R25-R30. *Done:* cases for
  the §4 bugs fail on 3.20.3, the "already right" cases pass, and nothing else fails
  unexplained.

### Group 2: result contract (`snLint.js`)

- [ ] **4. In-process ESLint** (packet §5A, §5B). Start with a short trial: `useEslintrc: false`,
  `overrideConfigFile`, and the plugin object passed through `plugins`, with an unmodified
  user `sneslintrc.json`. *Done:* baseline compare is clean and `snLint.js` works from this
  checkout. Watch for:
  - Paths in reports: make `filePath` relative before formatting.
  - Bad parser options are reported as a fatal *parse* message, and an unknown rule as an ordinary
    finding. Both are config errors, so detect them (e.g. first lint empty source) and exit 254.
  - Ignored paths (`.eslintignore`, dotfiles) must not produce a false success.
  - Config checks that ran in the child now share this process: `-d`/`DEBUG` output must go to
    stderr, never stdout.
- [ ] **5. Exit codes and failures** per §3: cap, operational override, no totals on failure, and
  input named on stderr. Send top-level load failures to 254. Set `process.exitCode` instead of
  calling `process.exit()` after output. *Done:* R07-R10, R12-R17, R27.
- [ ] **6. `-L` subset** per §2, with a clear usage error for the rest. *Done:* R20.
- [ ] **7. Small fixes:** `-H` multi-file rejection (R19), empty-source line count (R28), and
  declare `yargs` in `package.json` (used but undeclared). *Done:* all contract cases pass
  against a packed tarball.

R11 (child launch, signal, buffer failures) no longer applies once there is no child process.

### Group 3: `sys_module` (packet §5C)

- [ ] **8. Profile in `exports.js`:** add to `ootbTables` and the regular server-side rules, with
  `sourceType: "module"`. `scoped-es12` already gives ES2022 and skips text preprocessing.
  Add no IIFE, filename/export or injected-variable rules, and no Node or browser globals.
- [ ] **9. Samples in the test project:** `0scripts/scoped-es12/sys_module/` (named and default
  exports, aliased imports, local helper, `import { gs } from "@servicenow/glide"`),
  `1scripts/` (syntax error, undefined identifier, `gs.log`, sysid, unchecked GlideRecord),
  and `254scripts/global/sys_module/`. Include a custom-table override. *Done:* R21, R22, R25.

### Group 4: docs (packet §5D)

- [ ] **10. CLI help:** remove the nonexistent `-T`, correct `eslint-plugin-rc` in messages, and
  document exit codes and the `-L` subset.
- [ ] **11. `doc/README.md`,** then `npm run toc`:
  - Add `sys_module`, exit codes and the `-L` subset.
  - Replace "All server and MID scripts are evaluated with ES5".
  - Fix `globa-es12`, `iso_global_es12` and the repeated `global-es12[^n]` entries.
  - Reconcile notes `[^o]` and `[^p]` on UI Actions.
  - The table lists `global-es12` for `sys_atf_step_config.description_generator`, but the code
    allows only `global`. Correct the doc, not the code.
  - PRB1971520: keep the caveat. Change it only when the owner supplies the fixed release.
- [ ] **12. Other docs:** `CLAUDE.md` (no more `eslint --stdin`), the test project's README
  (tarball method, contract suite), and `eslint10-upgrade-plan.md` (what this release finished).

### Group 5: release

- [ ] **13. Gate 2** on the final tarball, on Node 24 and 26, plus a global install into a temporary
  prefix (R26). Review the tarball's file list.
- [ ] **14. Publish 3.21.0** (owner authorizes), then **gate 3**.
- [ ] **15. Handback report** (packet §8) in `local/`: evidence, versions, exit-code contract, and
  the dependency refresh the downstream uploader needs. It resolves its own nested copy of this
  plugin, so updating a global install isn't enough.

## 7. Open items (none block starting)

- PRB1971520: exact fixed release, from the owner's support case.
- Callers outside this workstation that use `-L`, or exact exit counts over 250. The local
  uploader uses neither.
- The bugs listed in §8 of `eslint10-upgrade-plan.md` (UI Action logging, `sys_ws_operation` glob)
  change lint results, so they stay with that upgrade.
