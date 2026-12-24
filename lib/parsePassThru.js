"use strict";

const levn = require("levn");  // What ESLint itself uses to parse --rule values

const FORMATS = ["stylish", "html"];
const SUPPORTED = "--rule, -f/--format, --max-warnings, --no-inline-config, "
  + "--report-unused-disable-directives";

class PassThruError extends Error {}

/**
 * Commas both separate the params and occur inside of rule settings, so a rule setting continues
 * until something that looks like a switch.
 */
function takeRuleSetting(segments) {
    const parts = [];
    while (segments.length > 0 && !/^\s*--?[a-z]/i.test(segments[0])) parts.push(segments.shift());
    return parts.join(",");
}

function parseRules(text) {
    let rules;
    try {
        rules = levn.parse("Object", text);
    } catch (parseE) {
        throw new PassThruError(`Bad value for --rule in -L switch: ${text}\n${parseE.message}`);
    }
    return rules;
}

/**
 * Parses the ESLint params from the -L switch.
 *
 * @param passThruText  Value of the switch, like '(-f,html,--rule,no-eval: 2)'
 * @returns Object with property 'rules', and these if specified:  format, maxWarnings,
 *          allowInlineConfig, reportUnusedDisableDirectives
 * @throws PassThruError for anything that we don't support
 */
function parsePassThru(passThruText) {
    if (!/^[(].+[)]$/.test(passThruText))
        throw new PassThruError(`The value for -L switch must be OS-isolated (most easily by
using quotes) and then be of format: (first param,second param,third param)`);
    const parsed = { rules: {} };
    const segments = passThruText.slice(1, -1).split(",");
    while (segments.length > 0) {
        const segment = segments.shift().trim();
        const [, name, inlineValue] = /^(--[^=]+)=(.*)$/.exec(segment) || [null, segment];
        if (inlineValue !== undefined) segments.unshift(inlineValue);
        if (["--no-inline-config", "--report-unused-disable-directives"].includes(name)
          && inlineValue !== undefined)
            throw new PassThruError(`ESLint param ${name} in -L switch takes no value`);
        let value;
        switch (name) {
            case "--no-inline-config":
                parsed.allowInlineConfig = false;
                break;
            case "--report-unused-disable-directives":
                parsed.reportUnusedDisableDirectives = "error";
                break;
            case "--rule":
                value = takeRuleSetting(segments);
                if (!value.trim())
                    throw new PassThruError("ESLint param --rule in -L switch requires a value");
                Object.assign(parsed.rules, parseRules(value));
                break;
            case "-f":
            case "--format":
                value = (segments.shift() || "").trim();
                if (!FORMATS.includes(value))
                    throw new PassThruError(`Unsupported value '${value}' for ${name} in -L switch.`
                      + `  Supported: ${FORMATS.join(", ")}`);
                parsed.format = value;
                break;
            case "--max-warnings":
                value = (segments.shift() || "").trim();
                if (!/^-?\d+$/.test(value))
                    throw new PassThruError(
                      `ESLint param ${name} in -L switch requires an integer, not '${value}'`);
                parsed.maxWarnings = parseInt(value);
                break;
            default:
                throw new PassThruError(
                  `Unsupported ESLint param '${name}' in -L switch.  Supported: ${SUPPORTED}`);
        }
    }
    return parsed;
}

module.exports = { parsePassThru, PassThruError };
