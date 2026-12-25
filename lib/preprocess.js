"use strict";

/**
 * Changes that we make to scriptlets so that ESLint can parse and judge them.
 * Everything is done by editing a SourceMap, so that findings can be reported at the positions of
 * the user's code.
 */

const ALLOW_DEFINE_CMT = "/* eslint-disable-line no-redeclare, no-unused-vars, max-len */";
const UNUSED_EXPR_CMT = "  // eslint-disable-line no-unused-expressions, max-len";
const RAWFN_TEST_PAT = /^function {0,2}[(]/; // MCE editor allows no whitespace variants or comments
const RAWFN_SUB_PAT = /(function) {0,2}([(])/;  // ditto
const RAWFNCMT_SUB_PAT = /\bfunction\s*[(].*/;  // Allow for comments before substitution
const ENTIREFN_TEST_PAT = /^\s*function\s*[(][\s\S]+[}]\s*$/;  // We strip comments and ws before
const UNUSEDFNEXPR_1L_TEST_PAT = /^\s*[(]\s*function\s*[(].*[}][ \t\r]*(?:\n|$)/;
const UNUSEDFNEXPR_TEST_PAT = /^\s*[(]\s*function\s*[(]/;
const UNUSEDFNEXPR_SUB_PAT = /[(]\s*function\s*[(].*/;
const UNUSEDAREXPR_1L_TEST_PAT =
/^\s*(?:[(][^)]*[)]|\w+)[ \t]*=>[ \t]*[{].*[}][ \t\r]*(?:\n|$)|^\s*[(][^)]*[)][ \t]*=>[ \t]*[^\s{]/;
const UNUSEDAREXPR_TEST_PAT = /^\s*(?:[(][^)]*[)]|\w+)\s*=>/;
const UNUSEDAREXPR_SUB_PAT = /(?:[(][^)]*[)]|\w+)[ \t]*=>.*/;
const CLIENT_FN_PAT = /\bfunction\s+on[A-Z]\w+\s*[(]/;
const PATTERN_BLOCK_PAT =
  /^\s*name = "([^"]+)"[\S\s]+?^\s*eval [{]"javascript: (|[\S\s]+?[^\\])"[}]/gmd;

/**
 * @returns offset of first match, or null if none, for use as the construct of an edit
 */
const findConstruct = (map, pattern) => {
    const offset = map.text.search(pattern);
    return offset < 0 ? null : offset;
};

const prepend = (map, text, construct) => map.rewrite(0, 0, [text], construct);
const append = (map, text, construct) =>
    map.rewrite(map.text.length, map.text.length, [text], construct);

/**
 * Incomplete traditional anonymous function definition
 */
function wrapFunction(map) {
    const construct = findConstruct(map, RAWFNCMT_SUB_PAT);
    append(map, "\n)  // eslint-disable-line semi\n", construct);
    map.replace(RAWFNCMT_SUB_PAT, group => ["(", group(0), UNUSED_EXPR_CMT]);
    console.warn("Wrapped incomplete anonymous function");
}

function allowFunctionExpression(map) {
    const construct = findConstruct(map, UNUSEDFNEXPR_SUB_PAT);
    map.replace(UNUSEDFNEXPR_SUB_PAT, group => [group(0), UNUSED_EXPR_CMT]);
    const endings = [...map.text.matchAll(/[}]\s*[)]\s*\n/g)];
    if (endings.length > 0) {
        const { index, 0: ending } = endings.at(-1);
        const newlineOffset = index + ending.length - 1;
        map.rewrite(newlineOffset, newlineOffset,
          ["  // eslint-disable-line semi, max-len"], construct);
    } else {
        prepend(map, "  // eslint-disable-line semi, max-len\n", construct);
    }
    console.warn("Inserted ML unused-expr comment directive within anony function def.");
}

/**
 * @returns whether the scriptlet is an arrow function
 */
function allowArrowFunction(map, justCode) {
    if (UNUSEDAREXPR_1L_TEST_PAT.test(justCode)) {
        map.replace(UNUSEDAREXPR_SUB_PAT, group => [group(0), `${UNUSED_EXPR_CMT}, semi`]);
        console.warn("Inserted 1L unused-expr comment directive within anony arrow fn def.");
        return true;
    }
    if (!UNUSEDAREXPR_TEST_PAT.test(justCode)) return false;
    // Impossible to find end of code (before possible end comments) to effectively insert
    // a more narrow disable-semi directive, so we're forced to disable 'semi' globally:
    map.replace(UNUSEDAREXPR_SUB_PAT, group => [group(0), UNUSED_EXPR_CMT]);
    prepend(map, "/* eslint-disable semi */ ", findConstruct(map, UNUSEDAREXPR_SUB_PAT));
    console.warn("Inserted ML unused-expr comment directive within anony arrow fn def.");
    return true;
}

/**
 * For widget client scripts, allow non-invoked anonymous function definition, if it's the first
 * thing in the scriptlet.
 *
 * TODO:  Attempt to insert ; after the function definition rather that at very end.
 * Very difficult if not unfeasible to do without an AST library.
 * Without this, this hack gives false positive if there are root-level statements
 * between the function definition and bottom of script.
 */
function prepareWidgetClientScript(map, justCode) {
    if (!RAWFN_TEST_PAT.test(justCode)) return;
    const construct = findConstruct(map, RAWFN_SUB_PAT);
    append(map, ";\n", construct);
    if (construct !== null) {
        map.replace(RAWFN_SUB_PAT, group => [group(1), group(2)]);
        // 'api.controller=function(...' is what you get with OOTB boilerplate.
        map.rewrite(construct, construct, ["api.controller="]);
    }
    console.warn("Inserted dummy assignment before Angular anonymous function");
}

/**
 * Replaces custom sa_pattern.ndl format with a function for each block of JavaScript in it
 */
function extractPatternCode(map) {
    map.replace(/\t/g, () => ["    "]);
    map.replace(/\r/g, () => []);
    const blocks = [...map.text.matchAll(PATTERN_BLOCK_PAT)];
    if (blocks.length < 1) {
        map.rewrite(0, map.text.length, []);
        return;
    }
    // From last to first, so that the offsets of the remaining blocks stay valid
    for (let i = blocks.length - 1; i >= 0; i--) {
        const { 1: name, indices } = blocks[i];
        const isLast = i === blocks.length - 1;
        map.rewrite(i > 0 ? blocks[i - 1].indices[0][1] : 0,
          isLast ? map.text.length : indices[0][1], [
              `function fn${i + 1}${name.replace(/[^\w]/g, "")}() { `
                + "// eslint-disable-line no-unused-vars\n",
              indices[2],
              isLast ? "\n}\n" : "\n}\n\n",
          ], indices[1][0]);
    }
    // Unescape.  Our generated text contains neither of these.
    map.replace(/\\(")/g, group => [group(1)]);
    map.replace(/(\\)\\/g, group => [group(1)]);
}

/**
 * For UIB client scripts, allow incomplete traditional anonymous function definition,
 * if it's the first thing in the scriptlet.
 */
function prepareUxScript(map, justCode) {
    if (ENTIREFN_TEST_PAT.test(justCode)) {
        wrapFunction(map);
    } else if (UNUSEDFNEXPR_1L_TEST_PAT.test(justCode)) {
        map.replace(UNUSEDFNEXPR_SUB_PAT, group => [group(0), `${UNUSED_EXPR_CMT}, semi`]);
        console.warn("Inserted 1L unused-expr comment directive within anony function def.");
    } else if (UNUSEDFNEXPR_TEST_PAT.test(justCode)) {
        allowFunctionExpression(map);
    } else {
        allowArrowFunction(map, justCode);
    }
}

/**
 * For Widget link scripts, allow incomplete anonymous function definition,
 * if it's the first thing in the scriptlet.
 * TODO:  Don't need to append semi-colons at end here????
 */
function prepareWidgetLink(map, justCode) {
    if (ENTIREFN_TEST_PAT.test(justCode)) wrapFunction(map);
    else allowArrowFunction(map, justCode);
}

/**
 * Inserts a comment directive after the name in the definition of the Script Include object
 */
function prepareScriptInclude(map, objName) {
    const definitions = [
        [`(\\b${objName})(\\s*=[^~=<>])`, "object assignment"],
        [`(\\bfunction\\s+${objName})(\\s*[(])`, "function definition"],
        [`(\\bclass\\s+${objName})(\\s*[{])`, "function definition"],
        [`(\\bclass\\s+${objName})(\\s+extends\\s+\\S+\\s*[{])`, "function definition"],
    ];
    for (const [regExpText, description] of definitions) {
        const pattern = new RegExp(regExpText);
        if (!pattern.test(map.text)) continue;
        map.replace(pattern, group => [group(1), ` ${ALLOW_DEFINE_CMT}`, group(2)]);
        console.warn(`Inserted comment directives within SI ${description}`);
        return;
    }
}

function prepareClientScript(map) {
    if (!CLIENT_FN_PAT.test(map.text)) return;
    map.replace(CLIENT_FN_PAT, group => [group(0), ALLOW_DEFINE_CMT]);
    console.warn("Inserted arrow comment directives within client function definition");
}

function prepareClientUiAction(map, justCode) {
    const ex = /^function\s*(\w+)/.exec(justCode);
    if (!ex) return;
    append(map, `\n${ex[1]}();  // eslint-disable-line @admc.com/sn/immediate-iife\n`,
      findConstruct(map, new RegExp(`\\bfunction\\s*${ex[1]}\\b`)));
    console.warn("Appended dummy client function invocation");
}

/**
 * Makes the changes that depend upon the table
 *
 * @param map  SourceMap to edit
 * @param objName  Name that a Script Include must define
 * @param justCode  The source without comments and surrounding whitespace
 */
function prepareForTable(map, { table, alt, objName, justCode }) {
    if (table === "sp_widget.client_script")
        prepareWidgetClientScript(map, justCode);
    else if (table === "sa_pattern")
        extractPatternCode(map);
    // Following case must be before the *_script_include case:
    else if (table.startsWith("sys_ux_"))
        prepareUxScript(map, justCode);
    else if (table === "sp_widget.link")
        prepareWidgetLink(map, justCode);
    else if (objName && /^[a-z_]\w*/i.test(objName) && table.endsWith("_script_include"))
        prepareScriptInclude(map, objName);
    else if (["catalog_script_client", "sys_script_client"].includes(table))
        prepareClientScript(map);
    else if (table.startsWith("sys_ui_action.") && !["global", "scoped-es5"].includes(alt))
        prepareClientUiAction(map, justCode);
}

/**
 * @returns the span without whitespace at either end
 */
function trimSpan(text, [start, end]) {
    const code = text.slice(start, end);
    const trimmedStart = end - code.trimStart().length;
    return [trimmedStart, trimmedStart + code.trim().length];
}

/**
 * Rewrites modern syntax that ServiceNow allows in ES5 code.
 *
 * Important limitation to the preprocessing here.  The substitutions are done to the
 * comment-full code and does substitions inside of quoted strings.
 * This can cause serious mistakes if a comment or string contains an unbalanced book-end,
 * for example a single backtick.
 * Also, we don't have access to an AST processor and are just doing replacements on a simple
 * string.  We can't handle complex nested expressions without a proper parser.
 */
function rewriteModernSyntax(map) {
    if (map.text.includes("const "))
        map.replace(/(?<=;|^|\s)const(?=\s)/g, () => ["var"]);

    map.replace(/(?<!\\)`[\s\S]+?(?<!\\)`/g, group =>
        [`"BACKTICK_REPLACEMENT"${map.text.slice(...group(0)).replace(/[^\n]/g, "")}`]);

    if (!map.text.includes("=>")) return;
    map.replace(  // eslint-disable-next-line max-len
      /(?<=[=(\s,])(?:\(([^()]*)\)|(\w+))\s*=>\s*(?!\s*\{)((?:[^()[\]]|\([^()]*\)|\[[^[\]]*\])+?)(?=\s*\)|;|,)/g,
      group => {
          const params = group(1) || group(2);
          return ["function(", params[0] < params[1] ? params : "undefined", ") { return ",
              trimSpan(map.text, group(3)), "; }"];
      });
    map.replace(/(?<=[=(\s])\(([^()]*)\)\s*=>\s*\{/g,  // (...) => {
      group => ["function(", group(1), ") {"]);
    map.replace(/(?<=[=(\s])(\w+)\s*=>\s*\{/g,  // word => {...
      group => ["function(", group(1), ") {"]);
}

module.exports = { prepareForTable, rewriteModernSyntax };
