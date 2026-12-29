# Release notes for @admc.com/eslint-plugin-sn

## 3.21.2
- Reports identify each input by its pseudopath again, like `sys_script_include/scoped-es12/Testing.js`, as they did before 3.21.0. Versions 3.21.0 and 3.21.1 gave the file name as you specified it, which didn't show the table and alt. This applies to text, HTML and merged reports, and to stdin input. Lines and columns are still those of your own file.

## 3.21.1
- `mergeEslintHtml.js` includes files with exactly 1 error or 1 warning in the totals of the merged
  report.  Before, it left them out, so the totals were too low.

## 3.21.0
This release makes the results of `snLint` reliable for scripts and other tools that call it: exit
values distinguish rejected source from failed runs, and reports have the file names and positions
of your own files.
It still uses ESLint 8.

### After you upgrade
1. Run `snLint -g` wherever you have a `snglobals` directory, to correct the misspelled global
   `SncTriggerSynchronizer`.  This doesn't change your `-local` files.
1. If any of your instances is older than Brazil, set environment variable
   `SN_LINT_RESTRICT_ES_OVERRIDE` to any non-empty value.  See "PRB1971520" below.
1. If you call `snLint` from a script, check the changes to exit values and switches below.

### New
- Table `clone_cleanup_script` is supported, with the single alt `global`.
- Reports give the file name as you specified it (reverted in 3.21.2), and the line and column in
  your own file.  Before, some positions were wrong because `snLint` edits code before linting it.  If a finding has no exact position, then its message ends with
  `[approximate position]`.
- Rule `es5-mode-syntax` checks scripts that run in ES5 mode for what the platform really supports.
  See "ES5 mode" below.
- The help (`snLint -h`) and README describe the exit values.

### Exit values
- 0 means that the source was accepted, and 1 through 250 that it was rejected.
- 254 means that the run failed, for example due to a bad `sneslintrc.json` or a rule that throws.
  Some failures used to give 1, like rejected source.
- Counts are capped at 250.  Higher counts used to run into the values with other meanings, or wrap
  around at 256.  Switch `-I` gives exact counts.
- A directory with nothing to lint is a failure.

### Switches
- `-L` accepts only `--rule`, `-f` or `--format` (`stylish` or `html`), `--max-warnings`,
  `--no-inline-config` and `--report-unused-disable-directives`.  Anything else gives exit value
  255.
- `-H` with several input files is refused, because the result wasn't a valid HTML document.  Run
  `snLint` once for each file.
- `-I` doesn't count lines that have only a `//` comment, and gives 0 lines for source with no code.
- `-c` counts warnings if there are more than `--max-warnings` allows.
- `-d` writes to stderr instead of stdout.
- `ignorePatterns` in `sneslintrc.json` and `.eslintignore` files have no effect, and specifying a
  file with a name that starts with a dot is a failure.

### ES5 mode
ServiceNow's ES5 mode runs a few ES6 features.  `snLint` used to replace some of these with ES5 code
before linting, which hid real problems and caused false ones.  Now it lints your real code.

- Newly allowed: method shorthand, tagged template literals, regular expression flag `y`, and
  `\u{...}` in strings.
- Scripts of `sys_ui_page.processing_script` and `sys_variable_value` may now use `const`, template
  literals and arrow functions, like other ES5 mode scripts.
- **New errors for `const`:** in a loop, or reassigned.  In ES5 mode a `const` belongs to the entire
  function and silently keeps its first value, so a `const` in a loop is wrong after the first
  iteration.  Use `var` for these.
- Problems inside template literals are now reported, such as undefined variables.  In ES5
  `sp_widget.script` that includes rule `no-backtick-curlyref` for `${...}`.
- ES6 syntax that ES5 mode doesn't run, such as `let`, is reported by rule `es5-mode-syntax` instead
  of as a parsing error.
- UI Action alts `iso_scoped-es12` and `noniso_scoped-es12` now allow modern syntax.  They were
  parsed as ES5 by mistake.

### PRB1971520
The platform ignores the "Turn on ECMAScript 2021 (ES12) mode" toggle of some global scripts, and
runs them in ES5 mode.  `snLint` now rejects alt `global-es12` for these, with exit value 254:

- Always for `sys_processor` and `sys_atf_step_config.step_execution_generator`.
- For `cert_audit`, `sysauto_script` and `sys_script_fix` only if `SN_LINT_RESTRICT_ES_OVERRIDE` is
  set, because the toggle works for these in Brazil.

Use alt `global` instead.  The README has the details.

### Other corrections
- Some valid scripts are no longer rejected: `sys_ux_*` functions on a single line or with a comment
  at the end, `sp_widget.link` and `sys_ux_*` functions with a comment at the end of the first line,
  and client UI Actions that start with a `//` comment.
- Using `current` in a `background` script without declaring it is an error, because it is always
  null there.  Declaring your own `current` is allowed.
- The code listing for `sa_pattern` has the line numbers of your file.
- Reports no longer mention ESLint's `--fix` switch, which `snLint` doesn't have.
- The message of rule `no-gs-now` recommends `new GlideDate()`, not `now GlideDate()`.
- The README's table of scriptlet types had several wrong alts.  A test now compares it to the code.
