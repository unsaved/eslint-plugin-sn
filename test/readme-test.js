"use strict";
/* global describe, it */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const esOverrideProblem = require("../lib/esOverride");
const { ootbTables } = require("../exports").configs.servicenow.settings;

const readme = fs.readFileSync(path.join(__dirname, "../doc/README.md"), "utf8");
const [, tableSection] = /\n### Supported Now\n([^]*?)\n### /.exec(readme);
const withoutNotes = text => text.replace(/\[\^\w+\]/g, "").replace(/\([^)]*\)/g, "").trim();
const rows = tableSection.split("\n").filter(line => /^[|]\w/.test(line)).slice(1).
  map(line => line.split("|").slice(1).map(withoutNotes));

describe("README", () => {
    it("lists every supported table once, and no other", () => {
        assert.deepStrictEqual(rows.map(([table]) => table).sort(), Object.keys(ootbTables).sort());
    });
    for (const [table, altText] of rows) it(`has the right alts for ${table}`, () => {
        const alts = altText.split(/,\s*/);
        assert.strictEqual(alts[0], `**${ootbTables[table]?.[0]}**`, "Wrong default alt");
        assert.deepStrictEqual(alts.map(alt => alt.replace(/[*]/g, "")).sort(),
          [...ootbTables[table]].sort());
    });
    it("marks the tables where alt global-es12 is rejected", () => {
        const marked = note => tableSection.split("\n").filter(line => line.includes(note)).
          map(line => withoutNotes(line.split("|")[1])).sort();
        const rejected = env => Object.keys(ootbTables).
          filter(table => esOverrideProblem(table, "global-es12", env)).sort();
        const always = rejected({});
        assert.deepStrictEqual(marked("global-es12[^s]"), always);
        assert.deepStrictEqual(marked("global-es12[^m]"),
          rejected({ SN_LINT_RESTRICT_ES_OVERRIDE: "1" }).filter(t => !always.includes(t)));
    });
    it("defines every footnote that it uses, and uses every one that it defines", () => {
        const defined = [...readme.matchAll(/^\[\^(\w+)\]:/gm)].map(([, id]) => id);
        const used = [...readme.matchAll(/\[\^(\w+)\](?!:)/g)].map(([, id]) => id);
        assert.deepStrictEqual([...new Set(used)].sort(), defined.sort());
    });
});
