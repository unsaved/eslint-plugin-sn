# ESLint plugin for ServiceNow JavaScript scriptlets
<!-- The source for this document is at "doc/README.md" in the project.
     File "/README.md" at the root level is generated from it using an npm script. -->

<!-- toc -->

- [Motivation, Goals, and Concepts](#motivation-goals-and-concepts)
- [Installation](#installation)
- [Setup](#setup)
- [Usage](#usage)
  * [Reports](#reports)
  * [Exit Values](#exit-values)
  * [ESLint Switches](#eslint-switches)
  * [Color Output Work-around](#color-output-work-around)
- [Rule Policies](#rule-policies)
- [Customization](#customization)
- [Supported ServiceNow scriptlet types](#supported-servicenow-scriptlet-types)
  * [PRB1971520: ES12 toggle ignored for some global scripts](#prb1971520-es12-toggle-ignored-for-some-global-scripts)
  * [Supported Now](#supported-now)
  * [Planned](#planned)
- [Development](#development)
- [Provided Rules](#provided-rules)

<!-- tocstop -->

## Motivation, Goals, and Concepts
ServiceNow supports many different scriptlet types that have drastically different linting
requirements.  Server scripts run in either ES5 mode or ES12 mode, depending on the scope and on
the script's "Turn on ECMAScript 2021 (ES12) mode" toggle, and have access to the 'gs' object.
MID scripts run in ES5 mode.
Client scripts run on the SN-compliant ES6+ browsers and have access to 'g_form' and
other objects.  MID scripts have access to MID SIs.  Client scripts have isolated and non-isolated
variants which determines accessibilty to 'window', jQuery, et. al.  Besides that, ServiceNow
ES5 server scripts can use const statements and a few other ES6 features despite being ES5.
ESLint OOTB can't handle these complexities.

This plugin handles the global-object and rule variants by switching ESLint environments and rules
based on the ServiceNow table and usually an _alt_.
"alt" is our term for distinguishing between _alt_-ernate JavaScript environments for the same
scriptlet field.
For example, the alts for field sys_script.script are ``global``, ``scoped-es5``, ``scoped-es12``
and ``global-es12``; and the alts for field sys_script_client.script are ``iso`` and ``noniso``.

From version 3.1.5 if you end logical file names with ``-condition.js`` then the specified scope
is altered to accommodate the server-side condition scriptlet.  This has not been tested
comprehensively yet.

The provided config generator uses alts in overrides/files entries, and you can add or
customize with overrides/file entries in your own "sneslintrc.json" file.
Our design leverages ESLint override/files entries.
Normally ESLint override/files entries are matched against input file paths.
We instead use this switching to provide the needed ServiceNow capability toggling by internally
generating pseudopaths which always contain the targeted ServiceNow table and an alt.
You can see the mappings between pseudo paths and ServiceNow script capabilities in file
"exports.js".
You can override or add your own mappings of pseudo paths with an "sneslintrc.json" file.

You can also add to the available global variable lists by adding local list files.
See the customize section below for details.

The snLint snlint-wrapper script decouples eslint from filepaths on your system, passing
pseudo paths TO ESLint.  This allows you to
1. Code const statements, template literals, arrow functions and method shorthand in ES5 server
   and MID scripts.  ServiceNow's ES5 mode runs these, but ESLint can't parse them as ES5.  Rule
   es5-mode-syntax prohibits the ES6 features that ES5 mode doesn't run.
1. Specify _alt_ with -a switch, such as 'scoped-es12' vs. 'global' for ServiceNow app scope;
   or 'iso' vs. 'noniso' for Client Script isolation mode.
   (From scripting perspective app scope doesn't matter for client scripts).
   Each table has a default alt value, so the switch is optional.
   (Consequently, for cases where table has only one alt value, the -a switch adds no benefit).
1. Indicate target ServiceNow table (so we know which rules to apply) with -t switch, OR
1. If you do not specify -t (which overrides) then target table is determined by the directory
   name in which each script resides.

Related module @admc.com/sn-developer provides other conveniences for ServiceNow developers,
including TinyMCE ESLint configurations and a system to do scriptlet development on your workstation
rather than using the web editor (TinyMCE).

See "doc/release-notes.md" for what changed in each release, from version 3.21.0.

## Installation
To install globally (accessible to all npm projects):
```
    npm i -g @admc.com/eslint-plugin-sn
```
UNIX users will need root privileges, so run this as root or under sudo.

To use just with your own project, install locally:
```
    npm init -y  # If a ``./package.json`` or ``./node_modules/`` is not already present
    npm i @admc.com/eslint-plugin-sn
```
(Without a ``./package.json`` or ``./node_modules/`` present, npm may install the package to
another cascade directory).

## Setup
With global installation
```
    snLint -s
    snLint -g
```
With local project installation
```
    npm exec snLint -- -s
    npm exec snLint -- -g
```

ServiceNow has several very poor sys_script_validator records which will prevent you from
using modern JavaScript constructs from web editor, for .condition fields and fields of
types 'Script' and 'Script (Plain)'.
See directory resources/sys_script_validator for suggested sys_script_validator replacement
scriptlets, and I recommend that you deactivate the record for type 'Condition String'.

## Usage
To get invocation syntax help:
```
    snLint -h                # with global installation
    npm exec snLint -- -h    # with local project installation
```
Do read the brief output from this command for essential information about specifying files,
target tables, and alts.  The switch list in the output provides a concise list of the many
features.

Single-line scriptlet fields (most importantly .condition fields) may indeed hold newlines, but
the newlines are hidden whenever displayed in web UI, even when using 'Show XML'.  They aren't
normalized to a single space, they are completely skipped.  In ServiceNow, a single-line scriptlet
is any string field with max length set to less than 256, as well as fields of type 'Condition
String'.  Using newlines is useful only here if you edit these scriptlets externally, in which
case it can greatly reduce mess of larger scriptlets if you use newlines.
Especially useful to use IIFEs and/or try/catch blocks in condition scriptlets.

### Reports
Reports identify each input by its pseudopath, like ``sys_script_include/scoped-es12/Testing.js``, so that you can see which table and alt it was linted for. The last part is the name of your file (or of the label if you use the -p switch), without its directory.
Findings have the line and column in your own file, even where snLint had to edit the code before linting it.
If a finding is about code that snLint generated or rewrote, then there is no exact position.
Then the finding has the position of your code that caused the edit, and the message ends with
``[approximate position]``.

With the -H switch the report is in HTML.  An HTML report can be for only one input file.
With the -I switch the output is instead three lines, with the total counts of errors, warnings and
code lines.  Blank lines and comment-only lines aren't counted.

### Exit Values
|Value  |Meaning
|---    |---
|0      |All source was accepted, or the -h, -s, -g or --version switch succeeded
|1-250  |Source was rejected.  The number of rejected files, or with -c or -p the number of findings.  Higher counts are given as 250
|251    |Syntax error in the command line
|254    |Failure, such as a missing file, an unsupported table or alt, a directory with nothing to lint, or a configuration error.  The run is incomplete
|255    |Invalid combination or value of switches, or refusal to overwrite a file

Values 252 and 253 are reserved.
Errors always cause rejection.  Warnings do too if you use the -r switch, or if there are more of
them in a file than ``--max-warnings`` allows.
So if you call snLint from a script, treat 1 through 250 as a verdict about the source, and anything
higher as a problem with the invocation or setup.  Use -I if you need exact counts above 250.

### ESLint Switches
With the -L switch you can specify these ESLint switches, and no others:

|ESLint switch                      |Notes
|---                                |---
|--rule                             |Same syntax as for ESLint.  May be repeated
|-f, --format                       |``stylish`` or ``html``
|--max-warnings                     |Applies to each input file
|--no-inline-config                 |
|--report-unused-disable-directives |

Quote and parenthesize the list, and separate the items with commas.  For example
```
    snLint -L '(--rule,no-eval: 2,--max-warnings,0)' sys_script/myRule.js
```
Any other ESLint switch gives exit value 255.

### Color Output Work-around
As a work-around for a mingw or git-for-windows glitch, if Node.js can't determine tty interactivity
correctly, then you can export env node variable FORCE_COLOR to true.
You can check your system with
```
    node -p process.stdout.isTTY
```

## Rule Policies
You are encouraged to override the provided policies.  I do.
Generally the rules are strict but rules that are opinion-driven or which have valid exception cases
have the level set to warn.
Be aware that you can't selectively override ESLint rule options.  If you override a rule then you
must specify all options that will apply for that rule.

Of special note:
1. Function placeholder param checking for no-unused-vars is strict with level error and args=all,
but we have an exception for names matching pattern ^\_dummy.
Use this exception pattern when you need to skip unused sequential parameters.

## Customization
See file "snglobals/README.txt" for instructions on how to customize the global JavaScript object
lists, to prevent ESLint from generating 'no-undef' violations, without having to code
eslint-disable directives.

The provided globals were generated from a fresh San Diego instance with default plugins plus
the Discovery plugin.

To support a new target table and/or alt, add new override elements to your 'sneslintrc.json'
file, with your files values including the table and alt.

You need to also add a ``customTables`` element to "sneslintrc.json".
The value is a mapping from new table name to the list of supported alt names, with the default alt name first.
If you are modifying an out-of-the-box table (adding or removing alts),
  just specify the new alt list and it will override.

Our globals list for intra-scoped-SI accesses is purposefully over-liberal.
There is no difficulty restricting intra-scope access (including to or from global) because the
references must always start with a scope name, and we already have all SI scopes in our list.
We handle global-to-global SI accesses by providing a complete list of global SIs.
But for non-global intra-scope accesses we only check that any scope has the SI name defined.
To restrict accurately we would have to maintain a separate list for every non-global scope, and
that's just not practical.
If you want to narrow down intra-scope SI accesses for specific scopes, you're welcome to define
new alts for this purpose, defining "sneslintrc.json" environments, override elements.
If you only edit scripts in one or a few scopes, then a much easier customizaton procedure is
documented in the "snglobals/README.txt" file, to replace the list of all scopedSIs with just those
that you should be accessing.

## Supported ServiceNow scriptlet types
A "default" alt is the one that will be used if no alt is specified to an invocation of snLint.
(The default is set by virtue of being the first member of the ootbTables and customTables mappings).

Special simplification when a table supports just one alt.
These are clearly distinguished by the supported alt value being "all".
As "all" is the only alt for these tables, it is always the default alt.
Consequently, when calling snLint for any single-alt/"all" table, calling with no alt is the same thing as specifying "all".

Alt **global-es12** was added with minor version 3.19.
This supports global scope scripts with the "Turn on ECMAScript 2021 (ES12) mode" toggle on.
Non-global legacy scopes use the scoped-es12 for the same purpose.
Integration developers can query table sys_es_latest_script to programmatically determine the current setting of the toggle.

### PRB1971520: ES12 toggle ignored for some global scripts
Due to ServiceNow defect PRB1971520, the platform ignores the ES12 toggle of some global scripts,
and runs them in ES5 mode even if the toggle is on.
If you lint such a script with alt global-es12, then code that can't run on your instance passes.
So snLint rejects that alt, with exit value 254, where the toggle doesn't work:

|Table                                         |ES12 toggle of global scripts  |snLint rejects global-es12
|---                                           |---                            |---
|cert_audit                                    |Works in Brazil                |If SN_LINT_RESTRICT_ES_OVERRIDE is set
|sysauto_script (field script)                 |Works in Brazil                |If SN_LINT_RESTRICT_ES_OVERRIDE is set
|sys_script_fix                                |Works in Brazil                |If SN_LINT_RESTRICT_ES_OVERRIDE is set
|sys_atf_step_config.step_execution_generator  |Still ignored in Brazil        |Always
|sys_processor                                 |Still ignored in Brazil        |Always

The maintainer verified these results on a Brazil developer instance in December 2026.

**If any of your instances is older than Brazil**, set environment variable
SN_LINT_RESTRICT_ES_OVERRIDE to any non-empty value wherever you run snLint.
Without it, snLint accepts modern code for the first three tables that those instances can't run.

For a script where the toggle doesn't work, use alt global, and write code for ES5 mode.

The defect doesn't affect scripts in other scopes, so alts scoped-es5 and scoped-es12 work for all
of these tables.  Nor does it affect field sysauto_script.condition.

### Supported Now
Alphabetically.
If .fieldname is not specified for a table, then the field is "script".

|Table                          |Alts (default bolded)
|---                            |---
|background (pseudo-table)      |**global**, scoped-es5, scoped-es12 [^q] (no latest-override switch on page so can't run global-es12)
|catalog_script_client          |**iso**, noniso
|catalog_ui_policy.script_true  |**iso**, noniso
|catalog_ui_policy.script_false |**iso**, noniso
|cert_audit[^l]                 |**global**, scoped-es5[^a], scoped-es12, global-es12[^m][^n]
|clone_cleanup_script[^r]       |**global** (the platform ignores the scope and the ES12 toggle of these)
|ecc_agent_script               |**all**
|ecc_agent_script_include       |**all**
|expert_script_client           |**iso**, noniso
|sa_pattern                     |**all**
|sa_pattern_prepost_script      |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sc_cat_item_producer           |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sp_widget.client_script        |**all**
|sp_widget.link                 |**all**[^h]
|sp_widget.script               |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sysauto_script                 |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^m][^n]
|sysauto_script.condition[^d]   |**global**, scoped-es5, scoped-es12, global-es12[^n]
|sysevent_in_email_action[^j]   |**global**, scoped-es5, scoped-es12, global-es12[^n]
|sysevent_script_action         |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sys_atf_step_config.description_generator[^j] |**global**
|sys_atf_step_config.step_execution_generator[^j] |**global**, scoped-es5, scoped-es12, global-es12[^s][^n]
|sys_processor                  |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^s][^n]
|sys_script                     |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sys_script.condition[^d]       |**global**, scoped-es5, scoped-es12, global-es12[^n]
|sys_script_client              |**iso**, noniso
|sys_script_email               |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sys_script_fix                 |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^m][^n]
|sys_script_include             |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sys_script_validator           |**all**
|sys_security_acl               |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|~~sys_security_acl.condition[^d]~~ |~~**global**, scoped-es5, scoped-es12~~ This not a script field
|sys_transform_entry            |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sys_transform_map              |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sys_transform_script           |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sys_ui_action.script[^c]       |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^p], iso, noniso, iso_global[^a], noniso_global[^a], iso_scoped-es5[^a], noniso_scoped-es5[^a], iso_scoped-es12[^b], noniso_scoped-es12[^b], iso_global-es12[^p], noniso_global-es12[^p]
|sys_ui_action.client_script_v2[^c] |**all**
|sys_ui_action.condition[^d]    |**global**, scoped-es5, scoped-es12, global-es12[^n]
|sys_ui_context_menu[^i]        |**all**  (this is the action_script)
|sys_ui_page.client_script      |**all**
|sys_ui_page.processing_script  |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sys_ui_policy.script_true      |**iso**, noniso
|sys_ui_policy.script_false     |**iso**, noniso
|sys_ui_script                  |**all**
|sys_ux_client_script[^e]       |**all**
|sys_ux_client_script_include[^f]|**all**
|sys_ux_data_broker_transform[^g]|**global**, scoped-es5, scoped-es12, global-es12[^n]
|sys_ux_data_broker_scriptlet[^g]|**all**
|sys_variable_value[^k] (field value) |**sss_global**, sin_global, sss_scoped-es5, sss_scoped-es12, sin_scoped-es5, sin_scoped-es12
|sys_web_service                |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]
|sys_ws_operation               |**global**, scoped-es5[^a], scoped-es12[^b], global-es12[^n]

[^a]: The listed altscope constants are for major version 3.
     For versions 2.*.* use ``scoped`` instead of ``scoped-es5``; and use these variants in place
     of the sys_ui_action \*\_\* constants:  ``iso_globalaction``, ``noniso_globalaction``,
     ``iso_scopedaction``, ``noniso_scopedaction``.
[^b]: Alt scopes *scoped-es12* were added with minor version 3.1.
[^c]: sys_ui_action (supporting only 'script' field) was split into .script
      and .client_script_v2 with minor version 3.2.
[^d]: .condition fields were added with minor version 3.3.
[^e]: sys_ux_client_script table added with minor version 3.4.
[^f]: sys_ux_client_script_include table added with minor version 3.5.
[^g]: sys_ux_broker_* tables added with minor version 3.7.
[^h]: sp_widget.link table added with minor version 3.8.
[^i]: sys_ui_context_menu table for action_script field added with minor version 3.9.
[^j]: Minor version 3.12 introduces tables sysevent_in_email_action, sys_atf_step_config, and
      sys_variable_value alts partialy implemented only until version 3.15 with
      sys_variable_value.value atf_rsss_script-global, atf_rsss_script-es5, atf_rsss_script-es12 
[^k]: sys_variable_value alts refactored.  Variants now shorter, consistent, general and extensible.  N.b. s* means server-side script, segment "sin" means server-side ATF input field, sss means run-server-side-script ATF input field.
[^l]: cert_audit table added with minor version 3.17.
[^m]: Only for Brazil and later.  Rejected if SN_LINT_RESTRICT_ES_OVERRIDE is set.  See PRB1971520
      above.
[^n]: Alt global-es12 added with minor version 3.19.
[^p]: Alts global-es12, iso_global-es12 and noniso_global-es12 added for sys_ui_action.script with
      minor version 3.20.
[^q]: Pseudo-table `background` added with minor version 3.20.
[^r]: clone_cleanup_script table added with minor version 3.21.
[^s]: Always rejected, since version 3.21, because the platform ignores the toggle.  See PRB1971520
      above.

The 14 alt variants for the sys_ui_action script are necessary to support the different JavaScript requirements depending on combination of settings:  Action name, Isolate script, Client.

### Planned
In very rough order of priority
|Table                        |Alts
|---                          |---
|user_criteria.script         |TBD
|sys_ui_context_menu.condition|TBD
|sys_ui_context_menu.dynamic_actions_script|TBD
|sys_ui_context_menu.on_show_script|TBD
|custom fields                |TBD
|sys_cb_topic                 |TBD
|mid_limited_resource_script  |**all**
|sc_cat_item_composer_producer|**global**, scoped-es5
|sp_header_footer             |**all**

## Development
Though you can test the individual rules from this project, due to eslint-plugin system design,
you can't test usage of the plugin from here.  To test the plugin you need to be outside of this
project and load this plugin.  Since this module's 'snLint.js' loads this plugin, it also can't
be tested from here.  This is the reason for existence of peer module
@admc.com/eslintplugin-sn-test.

## Provided Rules
Rules in the @admc.com/sn/ namespace.
Rules can be reconfigured to apply where you say.
The table shows by default what scopes they are applied to and at what level.
Note that scriptlet scope of "server" does not include MID scriptlets.
|Rule                        |Level  |Sciptlet Scope   |Description/justification
|---                         |---    |---              |---
|controller-fn[^6]           |error  |all              |ServiceNow and MCE Editor have very idiosyncratic requirements for wp_widget.client_script, including where can use comments and extra whitespace
|es5-mode-syntax[^8]         |error  |server ES5, MID  |ServiceNow's ES5 mode runs only some ES6 features.  Its const belongs to the entire function, not to a block, and silently keeps its first value, so a const in a loop is wrong after the first iteration.  Only snLint enables this rule by default
|immediate-iife              |error  |all              |IIFEs must execute immediately
|invalid-table-alt           |error  |Unsupported      |Invalid table/alt combination
|legacy-use-this             |error  |all              |Same as OOTB ESLint rule [class-methods-use-this](https://eslint.org/docs/latest/rules/class-methods-use-this) but for pre-ES6
|log-global-2-args           |error  |server global    |ServiceNow global logging statements should specify source with 2nd parameter
|log-scoped-varargs          |error  |server scoped*   |ServiceNow scoped logging statements should only have more than one param if using varargs
|no-arrow-fn[^4]             |error  |sys_ux_data_broker* | Arrow functons not supported in NE data broker scripts regardless of ES level
|no-backticks[^4]            |error  |sys_ux_data_broker_scriptlet | Backticks not supported in these scripts (SN defect IMO)
|no-backtick-curlyref[^6]    |error  |sys_ui_script, sp_widget scripts | Templating not supported in backtick strings, to support sys_ui_message substitution[^5]
|no-boilerplate              |error  |all              |ServiceNow-provided boilerplate comments should be removed when scripts are implemented
|no-br-current-update        |error  |sys_script       |current.update should usually not be executed in BR scripts
|no-client-gr                |warn   |client           |Other tactics should be favored as more efficient than client-side GlideRecord
|no-console-info             |error  |client           |Level-specific console logging statements are better because console.info default filtering is inconsistent.  This rule is mis-named.  It actually prohibits console.log calls not console.info calls!
|no-cur-walk-to-sysid[^7]    |error  |server           |Don't dot-walk to non-initial .sys_id
|no-gr-count-iterate[^7]     |warn   |server           |Prefer GlideAggregate for counting unless will iterate on the instance
|no-gs-now                   |error  |client           |gs.now() function is unsupported since London release
|no-init-emptystring         |warn   |all              |For rare cases where the value is to really be used as a string (not just tested) this is ok.  Normally the system default of undefined works great.
|no-log-global               |error  |server scoped*   |Scoped app scripts should use the scoped logging API
|no-log-scoped               |error  |server global    |Global scope scripts should use the global logging API
|no-sysid                    |error, warn[^1]|server, client|In almost all cases it is easy and efficient to use an informative value rather than inscrutible codes that can't be visually reviewed for correctness.  This actually matches for all 32 character hex strings, so you will need to disable for valid non-sysid strings such as MD5 checksums.
|no-uiscript-curlref         |warn   |sys_ui_script    |Deprecated (never fails), replaced by no-backtick-curlref[^5]
|no-useless-rtrn             |error  |all              |Assigning to 'rtrn' has no effect other than polluting the namespace, and is misleading
|onchange-isloading-check[^7]|error  |client on-change |Just return during loading of onChange callbacks
|prefer-array-iterator       |warn   |all              |Native JavaScript iterators avoid tricky pre-ES6 variable scoping issues
|single-fn[^3]               |error  |client (NE)      |Next Experience client scriptlets must implement only a single function declaration (at top level)
|sn-workaround-iife          |error  |some server[^2]|Due to poor ServiceNow design, several script types require IIFE wrapping if the script body assigns to any variables without an intervening function.  N.b. with this rule we do pass scriptlets with no IIFE but no declarations or assignments, since there is no scope-leak risk in this case
|use-ang-inj-vars[^7]        |error  |sp_widget client-sides|Use provided $x Angular-injected variables in preference to W3C DOM variables
|validate-gliderecord-calls  |error, warn[^1]|server, client|GlideRecord functions insert, update, get, next, deleteRecord all provide return values that you should check

[^1]: no-sysid and validate-gliderecord-calls rules default to error level for server-side scriptlets and warn level for client-side scriptlets
[^2]: The sn-workaround-iife rule is applied to some specific server tables'
[^3]: Rule 'single-fn' introduced with minor version 3.3.
[^4]: Rules 'no-arrow-fn' and 'no-backticks' added with minor version 3.7.
[^5]: Rule 'no-uiscript-curlref' superseded by 'no-backtick-curlyref' with minor version 3.8.
[^6]: Rule 'controller-fn' added with minor version 3.8.
[^7]: Rule 'controller-fn' added with patch version 3.9.5
[^8]: Rule 'es5-mode-syntax' added with minor version 3.21.

