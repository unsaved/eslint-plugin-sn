"use strict";
/* global describe, it, before, after */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const LintEngine = require("../lib/LintEngine");
const SourceMap = require("../lib/SourceMap");

/**
 * What reports don't show, and therefore can't be tested by executing snLint
 */
describe("LintEngine", () => {
    let dir;
    const newEngine = rules => {
        const configFile = path.join(dir, "rc.json");
        fs.writeFileSync(configFile, JSON.stringify(
          { root: true, parserOptions: { ecmaVersion: 2022 }, rules }));
        return new LintEngine({ configFile, plugin: { rules: {} } });
    };

    before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "LintEngine.")); });
    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    it("corrects both ends of a finding, and removes any fix", async () => {
        const map = new SourceMap("var a = 1; bogus()\n");
        map.rewrite(0, 0, ["/* xyz */ "]);
        const { result, isRejected } =
          await newEngine({ "no-undef": 2, semi: 2 }).lint(map, "x/y/z.js", "my/file.js");
        assert.strictEqual(isRejected, true);
        assert.strictEqual(result.filePath, "my/file.js");
        assert.strictEqual(result.source, "var a = 1; bogus()\n");
        assert.strictEqual(result.errorCount, 2);
        assert.strictEqual(result.fixableErrorCount, 0);
        const [undefFinding, semiFinding] = result.messages;
        const { line, column, endLine, endColumn, ruleId } = undefFinding;
        assert.deepStrictEqual({ line, column, endLine, endColumn, ruleId },
          { line: 1, column: 12, endLine: 1, endColumn: 17, ruleId: "no-undef" });
        assert.strictEqual(semiFinding.ruleId, "semi");
        assert.ok(!("fix" in semiFinding));
    });

    it("omits the end of an approximate position, and orders findings by position", async () => {
        const map = new SourceMap("\nfirst();\nlast();\n");
        map.rewrite(18, 18, ["  generated();\n"], 1);
        const { result } = await newEngine({ "no-undef": 1 }).lint(map, "x/y/z.js", "z.js");
        assert.deepStrictEqual(result.messages.map(message => [message.line, message.column,
          "endLine" in message, message.message]), [
            [2, 1, true, "'first' is not defined."],
            [2, 1, false, "'generated' is not defined. [approximate position]"],
            [3, 1, true, "'last' is not defined."],
        ]);
    });
});
