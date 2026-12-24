"use strict";
/* global describe, it */

const assert = require("assert");
const { parsePassThru, PassThruError } = require("../lib/parsePassThru");

const VALID = {
    "(-f,html)": { rules: {}, format: "html" },
    "(--format=stylish)": { rules: {}, format: "stylish" },
    "(--rule,no-eval: 2)": { rules: { "no-eval": 2 } },
    '(-f,html,--rule,{"prefer-template": "off"})':
      { rules: { "prefer-template": "off" }, format: "html" },
    "(--rule,no-eval: 2,--rule,eqeqeq: 0)": { rules: { "no-eval": 2, eqeqeq: 0 } },
    '(--rule,{"quotes": ["error", "double"], "semi": "off"},--max-warnings,3)':
      { rules: { quotes: ["error", "double"], semi: "off" }, maxWarnings: 3 },
    "(--no-inline-config, --report-unused-disable-directives)":
      { rules: {}, allowInlineConfig: false, reportUnusedDisableDirectives: "error" },
};
const INVALID = ["", "()", "no-eval", "(--fix)", "(-f)", "(-f,json)", "(--rule)",
    "(--rule,-f,html)", "(--rule,nonsense)", "(--rule,no-eval: 2,extra.js)", "(--max-warnings,1.5)",
    "(--no-inline-config=x)", "(extra.js)"];

describe("parsePassThru", () => {
    for (const [text, expected] of Object.entries(VALID))
        it(`accepts ${text}`, () => assert.deepEqual(parsePassThru(text), expected));
    for (const text of INVALID)
        it(`rejects '${text}'`, () => assert.throws(() => parsePassThru(text), PassThruError));
});
