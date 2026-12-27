"use strict";
/* global describe, it */

const assert = require("assert");
const esOverrideProblem = require("../lib/esOverride");
const { ootbTables } = require("../exports").configs.servicenow.settings;

const RESTRICT = { SN_LINT_RESTRICT_ES_OVERRIDE: "1" };
const rejectedTables = env => Object.keys(ootbTables).
  filter(table => ootbTables[table].some(alt => esOverrideProblem(table, alt, env))).sort();

describe("esOverride", () => {
    const always = ["sys_atf_step_config.step_execution_generator", "sys_processor"];

    it("rejects only the tables that no release fixed", () => {
        assert.deepStrictEqual(rejectedTables({}), always);
        assert.deepStrictEqual(rejectedTables({ SN_LINT_RESTRICT_ES_OVERRIDE: "" }), always);
    });
    it("also rejects the tables that Brazil fixed, if user says so", () => {
        assert.deepStrictEqual(rejectedTables(RESTRICT),
          [...always, "cert_audit", "sysauto_script", "sys_script_fix"].sort());
    });
    it("affects no alt other than global-es12", () => {
        for (const table in ootbTables) for (const alt of ootbTables[table])
            if (alt !== "global-es12")
                assert.strictEqual(esOverrideProblem(table, alt, RESTRICT), undefined);
    });
});
