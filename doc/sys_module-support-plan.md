# Deferred: lint support for `sys_module` (server ES modules)

Written 2026-12-25 against the 3.21.0 work in progress. **Not scheduled.** Withdrawn from 3.21.0 by
owner decision, because no current user needs it. It would matter only if ServiceNow SDK source gets
linted, for example from an editor. This file saves the analysis. No code or tests were written.

## 1. It already works through configuration

Tried 2026-12-25 with an unmodified plugin. Users can lint server modules with `sneslintrc.json`
alone, so consider just documenting this instead of changing the plugin:

```json
{
  "root": true,
  "plugins": ["@admc.com/sn"],
  "extends": ["plugin:@admc.com/sn/servicenow"],
  "settings": { "customTables": { "sys_module": ["scoped-es12"] } },
  "overrides": [{
    "files": ["**/sys_module/*/*.js"],
    "parserOptions": { "sourceType": "module" },
    "rules": {
      "@admc.com/sn/no-sysid": "error",
      "@admc.com/sn/validate-gliderecord-calls": "error",
      "@admc.com/sn/no-gs-now": "error",
      "@admc.com/sn/no-cur-walk-to-sysid": "error",
      "@admc.com/sn/no-gr-count-iterate": "warn"
    }
  }]
}
```

Run `snLint -t sys_module path/to/module.js`, or have the file in a directory named `sys_module`.
Results:

- Accepted: named and default exports, aliased imports, an imported local helper, and
  `import { gs, GlideRecord as Rec } from "@servicenow/glide"`. Importing a name that is also a
  configured global causes no finding.
- Rejected: syntax errors, undefined identifiers, `gs.log` and `gs.print`, hard-coded sysids,
  unchecked GlideRecord calls (also for `new Rec()`), browser `window` and Node `process`.
- Positions are exact, because nothing is preprocessed for alt `scoped-es12`.
- With an existing table instead, `export` is a syntax error, as it should be.

## 2. Built-in support, if it is ever wanted

**Design.** One alt, `scoped-es12`, which is therefore the default. There is no legacy or global
module mode. Don't rename the alt to match the platform's `es_latest`.

**`exports.js`:**

- Add `"sys_module": ["scoped-es12"]` to `ootbTables`.
- Add `sys_module` to the table list of the "Regular server-side" override. It gives the five rules
  configured above. The list is explicit, so new tables don't get those rules automatically.
- Add an override for `**/sys_module/*/*.js` with `parserOptions: { sourceType: "module" }`.
- Nothing is needed for ES level, globals or scoped logging rules. Those overrides match every
  `scoped-es12` path, and `snLint` already skips the legacy syntax rewrites for that alt.
- Add no `tableSpecifics.json` entry, because that would add IIFE rules or injected variables.
  Also no filename/export matching, and no Node or browser globals.

`sys_module` doesn't end with `_script_include`, so `lib/preprocess.js` leaves it alone.

**Known gaps** (also present with the configuration above):

- `current` is accepted, because
  `snglobals/coreServerObjects.txt` lists it for all server scripts. It doesn't exist in a module.
- `gs` and `GlideRecord` are accepted without being imported. Check whether the platform allows
  that before deciding whether it's a gap.
- Rules that look for the name `gs` miss an alias: with `import { gs as system }`, `system.log()`
  gets no finding.

**Tests,** in the test project:

- `0scripts/scoped-es12/sys_module/`: named and default exports, aliased imports, local helper, and
  `@servicenow/glide` import.
- `1scripts/scoped-es12/sys_module/`: syntax error, undefined identifier, `gs.log`, sysid, unchecked
  GlideRecord. Also `current`, if that gap gets fixed.
- `254scripts/global/sys_module/`: alt that isn't allowed.
- Contract cases: a user's override for `sys_module` still applies, and positions are unchanged.

**Docs:** "Supported Now" table in `doc/README.md`, with a footnote giving the version.

**After the ESLint 10 upgrade,** `sourceType` moves to `languageOptions`, and flat config's default
for `.js` is already `module`. `eslint10-upgrade-plan.md` sets `script` explicitly for everything,
so this table would need its own exception.

## 3. Out of scope even then

TypeScript, Fluent, XML and `Now.include` extraction, resolving imports, SDK workspace discovery, a
public JSON or position-map interface, and editor extensions. The SDK stays responsible for building
and for checking that imports exist. Linting should need no SDK package, instance or credentials.
