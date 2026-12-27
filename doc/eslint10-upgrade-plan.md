# Plan: Upgrade from ESLint 8.57 to ESLint 10.x

Written 2026-12-23. It rebuilds the planning from the lost 2026-03-25 Claude session
"upgradeESLnt", using the owner's recorded decisions and a fresh read of the code at v3.20.3.
Facts marked **(verified)** were checked against the published `eslint@10` package (10.17.0).

**Status as of 3.21.0** (still on ESLint 8.57). That release finished these parts early:

| Part | State |
|---|---|
| In-process ESLint (§3) | Done, in `lib/LintEngine.js`. Only that module creates `ESLint` instances |
| Counts from data, not from scraped reports (§3) | Done |
| `-L` subset (§3, §14 item 2) | Done, in `lib/parsePassThru.js`. The owner accepted the subset |
| Lint-output samples (§7 item 2) | Done, in the test project: `reportBaseline.js`, 260 samples |
| `yargs` dependency, mocha upgrade, `npm run lint` (§8) | Done |
| One HTML report for several files (§3) | Not done. `-H` with several files is rejected |
| Config snapshots (§7 item 1) | Not done |
| Everything else | Not done |

The upgrade must also carry over what 3.21.0 added:

- **ES5 mode.** `LintEngine` finds out whether the config for the pseudo-path parses as ES5. If so,
  it lints with a second `ESLint` instance, which parses as ES6 and enables rule `es5-mode-syntax`.
  This depends on eslintrc-style options (`baseConfig`, `overrideConfig`, `useEslintrc`), and on
  ES5 being the default. Under flat config, put the ES5 default in the first entry (§5 item 2).
- **Positions.** `lib/SourceMap.js` corrects the positions in ESLint's results. It uses only the
  `LintResult` properties, so check these for changes, but expect none.
- **Exit values.** The contract tests in the test project protect them.

## 1. Goals and settled decisions

- **We must upgrade.** ESLint 8 gets no security patches, so any CVE in it or its dependencies
  would stay unfixed.
- **Breaking changes are fine** in a semver-major release (4.0.0). Replacing `sneslintrc.json`
  with a new format is OK. Real user configs are 10–20 lines, so converting them is a one-time,
  low-cost job.
- **Users should not have to learn an obsolete config format.** The new user config should use
  flat-config conventions.
- **The main concern was losing `--resolve-plugins-relative-to`.** That flag lets a globally
  installed `snLint` find this plugin. See §3: the recommended design removes the need for it.
- **Behavior must not change.** The ordered overrides in `exports.js`, the env/globals
  aggregation, the `-local` globals files, `tableSpecifics(-local).json`, and the
  `-t`/`-a`-driven pseudo-paths must give the same lint results after the migration, except
  where we fix a bug on purpose (§8).

## 2. What ESLint 10 breaks for this project

- **Config system:** eslintrc (`extends`, `overrides`, `env`, `plugins: [names]`) is fully
  removed. Flat config only.
- **CLI flags `snLint` uses:** `--no-eslintrc` and `--resolve-plugins-relative-to` are removed.
- **Plugin `environments`** (`sn_server_global`, etc.) are not supported. Use
  `languageOptions.globals`.
- **Built-in `env`** (`es2024`, `browser`) → `languageOptions.ecmaVersion` plus the `globals`
  npm package.
- **`"eslint:recommended"`** string is removed. (We'll list the rules ourselves. See §5.)
- **Default `ecmaVersion`: 5 → `"latest"`.** We rely on the old default implicitly.
- **Default `sourceType` for `.js`: `script` → `module`.**
- **Rule context API:** `context.getSourceCode()`, `getFilename()`, `getScope()` and
  `parserOptions` are removed. Use `context.sourceCode`, `context.filename`,
  `sourceCode.getScope(node)` and `context.languageOptions`.
- **RuleTester:** takes flat options, defaults to `latest` + `module` (was ES5 script), and
  checks more strictly.
- **Node.js:** requires `^20.19.0 || ^22.13.0 || >=24` **(verified)**.
- **Formatters:** `html` and `stylish` are both still shipped **(verified)**.
- **Deprecated rules:** the formatting rules (`semi`, `comma-spacing`, `max-len`, ...) and
  `no-new-object` still exist but are deprecated **(verified)**. `no-new-object` →
  `no-object-constructor`.

- **`recommended` is a different rule set (verified).** Added since 8.57:
  `no-constant-binary-expression`, `no-empty-static-block`, `no-new-native-nonconstructor`,
  `no-unassigned-vars`, `no-unused-private-class-members`, `no-useless-assignment`,
  `preserve-caught-error`. Dropped: `no-extra-semi`, `no-inner-declarations`,
  `no-mixed-spaces-and-tabs`, `no-new-symbol`. All of the dropped rules still exist in 10.
- **Default options changed (verified)** for rules we enable without options:
  - `no-constant-condition`: `checkLoops` was `true`, now `"allExceptWhileTrue"`
  - `no-useless-computed-key`: `enforceForClassMembers` was `false`, now `true`
  - `no-shadow-restricted-names`: now also reports `globalThis` (`reportGlobalThis: true`)
  - `no-unused-vars` `caughtErrors` changed too, but we already set it everywhere.
- **Unused `eslint-disable` directives are reported as warnings by default (verified).** 8.x
  ignores them. `snLint` itself inserts such directives, so users would see warnings about code
  that they didn't write.
- **`/* eslint-env */` comments are a fatal error (verified).** 8.x honors them.

The `ecmaVersion` and `sourceType` default changes are the most dangerous items. Nothing in
`exports.js` sets `ecmaVersion` for `global`/`scoped-es5` alts. Their ES5 parsing comes only from the eslintrc
default. Under flat config, ES5 scripts would silently parse as ES-latest modules. That would
hide exactly the errors this tool exists to catch, and `strict: never` and module semantics would
change results.

## 3. Core design decision: run ESLint in-process through its Node API

**Done in 3.21.0**, with the eslintrc options of ESLint 8. The upgrade only has to change
those to the flat ones below.

Before 3.21.0, `snLint` spawned the `eslint` CLI with `-c sneslintrc.json --no-eslintrc
--resolve-plugins-relative-to <dir>`, then scraped problem counts out of the formatted text.

**Recommended:** `snLint` imports `ESLint` from `eslint` and runs:

```js
const eslint = new ESLint({
    overrideConfigFile: true,          // ignore any eslint.config.* in the user's tree
    overrideConfig: [...plugin.configs.servicenow, ...userConfigEntries],
    plugins: {"@admc.com/sn": plugin},  // the plugin object itself, not a name to resolve
});
const results = await eslint.lintText(preppedContent, {filePath: pseudoPath});
```

- **This removes the plugin-resolution problem.** `snLint` already has the plugin in memory
  (`require("./exports")`) and passes the object directly. ESLint never resolves a plugin by
  name, so it doesn't matter whether `snLint` is installed globally or locally.
- **Your dynamic-import idea also works.** A flat config is JS, so it could load the plugin with
  `createRequire(globalDir)` or `await import(pathToFileURL(p).href)`. That's the fallback if we
  keep spawning the CLI (§3.1). With the in-process design we don't need it.
- **Counts come from data.** `LintResult.errorCount`/`warningCount` replaced the regex scraping
  of stylish/HTML output.
- **Multi-file HTML becomes simple.** Pass all results to `loadFormatter("html")` once. That
  removes the "-H with multiple files not implemented" limitation, and `mergeEslintHtml.js` can
  be retired or kept only for merging separate runs.
- **Faster.** No Node process spawn per file.
- **Cost: `-L` pass-through.** CLI flags can't be forwarded to an API call as-is. Support a
  documented subset by mapping it to API options: `--rule` → an `overrideConfig` rules entry,
  `-f`/`--format`, `--max-warnings`, `--no-inline-config`, `--report-unused-disable-directives`.
  Reject other flags with a clear message.

### 3.1 Rejected alternative: keep spawning the CLI

`snLint` would write a temporary `eslint.config.mjs` that imports the plugin by absolute path and
the user's config, then run `eslint -c <tmp> --stdin ...`. This keeps `-L` unchanged, but it keeps
the text scraping and per-file process spawns and adds temp-file handling. Only choose this if
full `-L` compatibility turns out to be required.

## 4. Replacing `sneslintrc.json`

Proposed new file: **`sneslint.config.json`** in the working directory. It holds a JSON array of
flat-config objects, or a single object. Allowed keys: `files`, `ignores`, `rules`,
`languageOptions.globals`, `languageOptions.ecmaVersion`, and `settings` (for `customTables`).

```json
[
  { "settings": { "customTables": { "u_my_table": ["global", "scoped-es5"] } } },
  { "rules": { "prefer-template": "off" } },
  {
    "files": ["**/sys_script_include/*/*.js"],
    "rules": { "@admc.com/sn/no-sysid": "warn" },
    "languageOptions": { "globals": { "MyGlobalUtil": "readonly" } }
  }
]
```

- No `plugins`, `extends` or `root`. `snLint` always supplies the plugin and the `servicenow`
  config. The boilerplate 3-line file that most users have today becomes unnecessary: with no
  user file, `snLint` just runs the `servicenow` config. Make the file optional.
- Validate with zod (already a dependency). Reject eslintrc-only keys (`env`, `overrides`,
  `extends`, `plugins`, `root`) with a message that points to the migration doc.
- **`snLint --migrate-rc`** converts an existing `sneslintrc.json` mechanically: top-level
  `rules`/`globals`/`settings` become entries, each `overrides[i]` becomes an entry,
  `globals: {x: false}` becomes `{x: "readonly"}`, and the boilerplate `plugins`/`extends` are
  dropped. `env` entries are reported for manual conversion. This costs little and saves
  users from editing by hand.
- If only the old `sneslintrc.json` exists, abort with a message suggesting `--migrate-rc`.
- `-s` writes a sample `sneslint.config.json`.
- Optional later: also accept `sneslint.config.mjs` for power users. Not needed for 4.0.

## 5. Rewriting `exports.js` as a flat plugin

The structure stays the same: build an ordered array, append `tableSpecifics` entries, then
append the final `sys_variable_value` entry. Order still decides priority, because later
matching entries win, just like `overrides`. Changes:

1. **Plugin shape:** `{ meta: {name, version}, rules, configs: { servicenow: [...] } }`.
   Export `ootbTables` as its own property too, so `snLint` doesn't have to dig through
   `configs.servicenow.settings`. That also lets us drop the joi validation and the `joi`
   dependency.
2. **First entries (rebuilding the old implicit defaults):**
   - The ESLint 8.57 `eslint:recommended` rules, listed explicitly in our own file, **not**
     `js.configs.recommended`, whose rule set differs (§2). Adopt newer rules on purpose, later.
   - Explicit options for the rules whose defaults changed (§2):
     `"no-constant-condition": ["error", {checkLoops: "all"}]`,
     `"no-useless-computed-key": ["error", {enforceForClassMembers: false}]`,
     `"no-shadow-restricted-names": ["error", {reportGlobalThis: false}]`.
   - `linterOptions: { reportUnusedDisableDirectives: "off" }`.
   - `{ files: ["**/*.js"], plugins: {"@admc.com/sn": plugin}, languageOptions: { ecmaVersion:
     5, sourceType: "script", globals: {} }, settings: {ootbTables}, rules: {...current base
     rules} }`.
   - Setting `ecmaVersion: 5` and `sourceType: "script"` here **keeps 8.x behavior exactly**.
     Later entries raise `ecmaVersion` where needed, as the `env: {es20xx}` entries do now.
3. **Environments become globals objects:** turn `sn_server_global`, `sn_server_scoped`,
   `sn_mid`, `sn_client_iso` and `sn_client_noniso` into plain objects (built with the existing
   `globalsFromFiles`, so `-local.txt` merging is unchanged). Each `env: {"@admc.com/sn/x":
   true}` becomes `languageOptions: { globals: X }`.
   - Flat config merges `languageOptions.globals` key by key across matching entries, the same
     way eslintrc merged env and override globals.
4. **Built-in envs:**
   - `env: {es2024: true}` → `languageOptions: { ecmaVersion: 2024, globals: globals.es2024 }`
   - `env: {es2022: true}` → the same with 2022
   - `browser: true` → `globals.browser`
   - The `parserOptions: {ecmaVersion: 2024}` entry → `languageOptions: {ecmaVersion: 2024}`
   - New dependency: `globals`.
5. **Global values:** write `"readonly"`/`"writable"` instead of `false`/`true`/`"readable"`.
   This covers `globalsFromFiles` and `addGlobal` in the `tableSpecifics` loop.
6. **The `tableSpecifics` loop** works unchanged on the new entry shape: `files` stays an array,
   and `globals` moves to `languageOptions.globals`.
7. **Rename** `no-new-object` → `no-object-constructor`.
8. **Globs:** flat config matches `files` with minimatch. Our patterns use extglob (`@(a|b)`),
   which minimatch supports by default. Expected to work, but the snapshot harness (§7) is what
   proves it.
9. **`/* eslint-env X */` comments in scriptlets:** have `snLint` detect them and abort with a
   message saying to use `/* global a, b */` or `languageOptions.globals` instead, since
   ESLint's own error doesn't say what to do. Cover this in the migration doc.

## 6. Rule source changes (`rules/`)

These are small and mechanical. Every replacement API already exists in 8.57, so this phase can
ship as a 3.x release before the major upgrade.

- `context.getSourceCode()` → `context.sourceCode`: controller-fn, legacy-use-this,
  no-boilerplate, no-useless-rtrn, onchange-isloading-check, single-fn.
- `context.getFilename()` → `context.filename`: invalid-table-alt.
- `context.getScope()` → `context.sourceCode.getScope(node)`: sn-workaround-iife.
- `context.getAncestors()` → `context.sourceCode.getAncestors(node)`: sn-workaround-iife
  (called as `ctx.getAncestors()`, in `hasFnAncestor`, which must be passed the node).
- `context.parserOptions.ecmaVersion` → `context.languageOptions.ecmaVersion`: supports-let.
  Flat config normalizes `"latest"` to a year number. Keep a fallback to `parserOptions` while
  still on 8.x.
- Rules that take options (single-fn, sn-workaround-iife, supports-let) already declare
  `meta.schema`, which ESLint 9+ requires.

## 7. Safety net: build this first, while still on 8.x

The owner's main worry is ordering and aggregation, so prove they're unchanged with data rather
than by reading code.

1. **Config snapshot script.** For every `(table, alt)` in `ootbTables`, and a few custom-table
   cases, call `calculateConfigForFile(pseudoPath)` and save normalized JSON to
   `test/snapshots/`. Normalize to: rule → [severity, options], globals → access, ecmaVersion,
   sourceType. Run it on 8.x now, then on 10.x after the migration. The only differences should
   be the intended ones (§8). This is the most important deliverable of the migration.
2. **Lint-output corpus.** A directory of small sample scriptlets, at least one per table/alt
   family, including the preprocessing special cases (sa_pattern NDL, sys_ux_*, sp_widget.link,
   Script Include class/function, client `onX` functions). Capture `snLint` results as JSON
   (ruleId, line, severity) on 8.x and compare on 10.x.
3. **Pre-existing mocha rule tests** (§9) must pass.

**Implementation notes.** Item 2 exists in the test project (see the status table above). Nothing
else is built yet:

- Put the harness in `test/baseline/` and the baselines in `test/snapshots/`. Exclude both in
  `.npmignore`, and exclude the corpus in `.eslintignore`.
- Add `npm run baseline`, which compares to the snapshots and exits 1 if anything differs, and
  `npm run baseline:update`, which rewrites them. Once the 8.x baselines are committed, update
  them only to record an intended change, and review the snapshot diff.
- Have generic corpus files that are linted as every table/alt, plus special ones for specific
  tables.
- Include a fixture covering `-local` globals files, `tableSpecifics-local.json`, custom tables
  and user overrides. It will need a `sneslint.config.json` equivalent in phase 3.
- Isolate the creation of the ESLint instance in one function, so that only it needs porting to 10.
- Record effective rule options and `linterOptions`, and include an `eslint-env` sample, so that
  the default changes in §2 are detected.
- Expect ESLint 10 to list default options that 8.x doesn't. Those show up as config differences
  with no effect on results.

## 8. Pre-existing bugs found during review

Fix these after the 8.x snapshot so the snapshot diff explains each change:

- `exports.js:340`: `"**/@(sys_web_service|sys_ws_operation/*/*.js"` is missing `)`. The entry
  probably never matches, so `request`/`response` are not exempt from `no-unused-vars` there.
- `exports.js:182`: `scoped_@(es5|es12)` should be `scoped-@(es5|es12)`. This
  `no-log-scoped: off` entry for UI actions never matches. **Fixing only the glob has no
  effect**, because `no-log-scoped` is enabled just for global alts. A trial snapshot showed that the
  scoped UI action alts have `no-log-global` on, and the global ones have `no-log-scoped` on. The
  "off" rules in this entry and the preceding one look swapped. See §14.
- `npm test` fails on Node 26, because mocha 10's nested `yargs` 16 can't be loaded there. It works
  on Node 24. Upgrade mocha. **Fixed 2026-12-24** with mocha 12.
- `npm run lint` runs `eslint` with no file parameters, which checks nothing in 8.x. In ESLint 9+
  that means the whole directory.
  **Fixed 2026-12-24:** it now runs `eslint .`.
- `yargs` is used by `snLint.js` but isn't declared in `package.json`. It only resolves through
  `@admc.com/apputil`. Add it as an explicit dependency. **Fixed 2026-12-24.**

## 9. Tests (`test/`)

- `new RuleTester({parserOptions: {ecmaVersion: N}})` →
  `new RuleTester({languageOptions: {ecmaVersion: N, sourceType: "script"}})`.
- **Test files with no options** relied on the old ecmaVersion-5/script default. They must now
  set `languageOptions: {ecmaVersion: 5, sourceType: "script"}` explicitly, or they'll quietly
  test under ES-latest module semantics. Put a shared helper in `test/` so each file stays a
  one-liner.
- Settings-based tests (`settings: {testTable: ...}`) work unchanged.
- The newer RuleTester rejects duplicate test cases and incomplete `errors` entries. Fix
  whatever it reports.
- `test/supports-let.js` doesn't follow the `-test.js` naming. Check whether that's intentional.

## 10. This repo's own lint setup

- Replace `.eslintrc.json` and `.eslintignore` with `eslint.config.mjs`, with `ignores` set to
  `local/*`, `resources/sys_script_validator/*` and `test/baseline/corpus/*`. `npm run lint`
  (`eslint`) then really does check the whole project (§8).
- The formatting rules (`semi`, `comma-spacing`, `max-len`, ...) still exist in 10 but are
  deprecated. Keep them for now. Moving them to `@stylistic/eslint-plugin` is a separate,
  optional step (this also applies to `semi`, `no-mixed-spaces-and-tabs` and others in the
  `servicenow` config).

## 11. `package.json`

- `version` → `4.0.0`
- `peerDependencies.eslint` → `^10.0.0`; `devDependencies.eslint` → `^10.17.0`
- Add `engines.node`: `^20.19.0 || ^22.13.0 || >=24`
- Add dependency: `globals`
- Remove: `joi`, and possibly `requireindex` (replace with `fs.readdirSync` over `rules/`)

## 12. Docs

- `doc/README.md`: the sections on `sneslintrc.json` (around lines 30, 37, 141, 154) and
  overrides/env guidance need rewriting for `sneslint.config.json`. Add a migration section
  covering `--migrate-rc`, the Node version floor, and `-L` subset changes. Then run
  `npm run toc`.
- `CLAUDE.md`: update the architecture notes on configs, ES5 mode and `sneslintrc.json`.
- Restore the commented-out `-S` option in `snLint.js` and update the comment at
  `exports.js:134`. ESLint 10 parses ES2025+, so client scripts can move past ES2024.

## 13. Phased execution

| Phase | Content | Ships as |
|---|---|---|
| 0 | Config snapshots (§7) on 8.x; commit them. The samples are done. | — |
| 1 | Rule API modernization (§6), still on 8.57 | 3.22.x |
| 2 | ESLint 10; flat `exports.js` (§5); RuleTester (§9); own lint config (§10) | — |
| 3 | Port `lib/LintEngine.js` to flat options (§3); new user config, validation and `--migrate-rc` (§4) | — |
| 4 | Snapshot diff clean except §8; fix §8; docs (§12); `package.json` (§11) | 4.0.0 |
| 5 (opt.) | Convert to ESM per CLAUDE.md; `@stylistic` migration; `sneslint.config.mjs` | 4.x |

Doing the ESM conversion separately keeps the 4.0 diff reviewable. ESLint 10 loads CommonJS
plugins without trouble.

## 14. Open questions for the owner

1. **Node floor:** is requiring Node ≥ 20.19 / 22.13 / 24 acceptable? (ESLint 10 requires it.)
2. **Settled: the subset is enough** (2026-12-23).
   **`-L` pass-through:** is a mapped subset (`--rule`, `-f`, `--max-warnings`,
   `--no-inline-config`, `--report-unused-disable-directives`) acceptable, or is full CLI
   pass-through needed, which would force §3.1?
3. **User config format:** JSON only (`sneslint.config.json`) for 4.0, or also `.mjs` from the
   start?
4. **IDE users:** does anyone use the plugin directly from an editor's ESLint integration rather
   than through `snLint`? If so, document an `eslint.config.mjs` example that imports
   `@admc.com/eslint-plugin-sn` and spreads `configs.servicenow`. They'd need the plugin
   installed locally, the normal flat-config practice.
5. **ESM conversion:** in 4.0 or deferred to phase 5?
6. **UI action logging (§8):** for the combined client/server alts such as `iso_global` and
   `noniso_scoped-es5`, which logging calls should be allowed? Today global ones reject
   `gs.info` etc. and scoped ones reject `gs.log` etc., despite the "Allow multiple forms of
   logging" comments.
