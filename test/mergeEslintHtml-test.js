"use strict";
/* global describe, it, before, after */

const assert = require("assert");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ESLint } = require("eslint");

const scriptPath = path.join(__dirname, "../mergeEslintHtml.js");

const lintResult = (errorCount, warningCount) => ({
    filePath: `/e${errorCount}w${warningCount}.js`,
    messages: [
        ...Array(errorCount).fill(2),
        ...Array(warningCount).fill(1),
    ].map(severity => ({ ruleId: "no-undef", severity, message: "Msg", line: 1, column: 1 })),
    errorCount,
    warningCount,
    fixableErrorCount: 0,
    fixableWarningCount: 0,
});

describe("mergeEslintHtml", () => {
    const context = {};

    before(async () => {
        context.workDir = fs.mkdtempSync(path.join(os.tmpdir(), "mergeEslintHtml-"));
        context.formatter = await new ESLint({ useEslintrc: false }).loadFormatter("html");
    });
    after(() => fs.rmSync(context.workDir, { recursive: true }));

    // Each input file is given as [errorCount, warningCount]
    for (const [files, expected] of [
        [[[1, 0]], "1 errors + 0 warnings = 1"],
        [[[1, 0], [2, 0]], "3 errors + 0 warnings = 3"],
        [[[0, 1], [0, 2]], "0 errors + 3 warnings = 3"],
        [[[1, 0], [0, 1]], "1 errors + 1 warnings = 2"],
        [[[11, 1], [1, 21]], "12 errors + 22 warnings = 34"],
    ]) it(`totals ${JSON.stringify(files)} as ${expected}`, async () => {
        const htmlPaths = [];
        for (const [i, counts] of files.entries()) {
            const htmlPath = path.join(context.workDir, `${i}.html`);
            fs.writeFileSync(htmlPath, await context.formatter.format([lintResult(...counts)]));
            htmlPaths.push(htmlPath);
        }
        const merged = execFileSync(process.execPath, [scriptPath, ...htmlPaths], {
            encoding: "utf8",
        });
        assert.strictEqual(/<span>(.*?)<[/]span>/.exec(merged)[1], expected);
    });
});
