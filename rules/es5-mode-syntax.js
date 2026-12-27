"use strict";

/**
 * The ES5 mode of ServiceNow's server-side JavaScript engine runs a few features of ES6, but not
 * others, and 'const' differs from ES6.  This rule is for scripts of that mode, parsed as ES6.
 */

const message = "{{problem}}";
const messageId =  // eslint-disable-next-line prefer-template
  (require("path").basename(__filename).replace(/[.]js$/, "") + "_msg").toUpperCase();

const FUNCTION_PAT = /Function/;
const LOOP_PAT = /^(?:For|While|DoWhile)/;
const PATTERN_PAT = /^(?:Object|Array)Pattern$/;

/**
 * @returns true if node is part of a larger destructuring pattern, which gets reported instead
 */
const isInPattern = ({ parent }) => PATTERN_PAT.test(parent.type) ||
  parent.type === "Property" && parent.parent.type === "ObjectPattern" ||
  ["AssignmentPattern", "RestElement"].includes(parent.type) && isInPattern(parent);

const byPosition = (a, b) => a.range[0] - b.range[0];

/**
 * @returns true if the declaration executes repeatedly within one call of the function
 */
function isInLoopBody(declaration) {
    for (let node = declaration; node.parent && !FUNCTION_PAT.test(node.type); node = node.parent)
        if (LOOP_PAT.test(node.parent.type) && node.parent.body === node) return true;
    return false;
}

/**
 * @returns the scope and all scopes of the blocks in it, but not of the functions in it
 */
const listBlockScopes = scope => [scope, ...scope.childScopes.
  filter(({ type }) => !["function", "function-expression-name", "class"].includes(type)).
  flatMap(listBlockScopes)];

const esLintObj = {
    meta: {
        type: "problem",
        docs: {
            description: "Prohibit syntax and uses of const that fail in ServiceNow's ES5 mode",
            category: "Possible Problems",
        },
        schema: [{
            type: "object",
            properties: { constOnly: { type: "boolean" } },
            additionalProperties: false,
        }],
        messages: { },
    },

    create: context => {
        const sourceCode = context.getSourceCode();
        const { constOnly } = context.options[0] || {};
        const report = (node, problem) => context.report({ node, messageId, data: { problem } });
        const reportSyntax = (node, name) => report(node, `ES5 mode doesn't support ${name}`);

        /**
         * A 'const' belongs to the entire function, regardless of blocks
         */
        function checkConstNames(functionScope) {
            const scopes = listBlockScopes(functionScope);
            const definitions = {};  // by variable name
            for (const { name, defs } of scopes.flatMap(scope => scope.variables)) {
                if (!Object.hasOwn(definitions, name)) definitions[name] = [];
                definitions[name].push(...defs.
                  filter(({ type }) => ["Variable", "FunctionName", "Parameter"].includes(type)));
            }
            const isConst = ({ parent }) => Boolean(parent) && parent.kind === "const";
            for (const [name, defs] of Object.entries(definitions)) {
                if (!defs.some(isConst)) continue;
                const [, ...repeats] = defs.map(def => def.name).sort(byPosition);
                for (const node of repeats) report(node, `'${name}' is already declared in this `
                  + "function.  In ES5 mode a const belongs to the whole function, not to a block");
                for (const { identifier } of functionScope.through)
                    if (identifier.name === name) report(identifier,
                      `'${name}' is used outside of the block that declares it with const`);
            }
        }

        const constListeners = {
            VariableDeclaration: node => {
                if (node.kind === "let" && !constOnly) reportSyntax(node, "let");
                if (node.kind !== "const") return;
                if (node.parent.type === "ForInStatement" && node.parent.left === node)
                    report(node, "ES5 mode doesn't support const in for...in.  Use var");
                else if (isInLoopBody(node)) report(node, "In ES5 mode a const in a loop keeps the "
                  + "value from the first iteration.  Use var");
            },
            "Program:exit": () => {
                for (const scope of sourceCode.scopeManager.scopes)
                    if (["global", "function"].includes(scope.type)) checkConstNames(scope);
            },
        };
        if (constOnly) return constListeners;

        return {
            ...constListeners,
            "ClassDeclaration, ClassExpression": node => reportSyntax(node, "class"),
            Super: node => {
                if (!sourceCode.getAncestors(node).some(({ type }) => type === "ClassBody"))
                    reportSyntax(node, "super");
            },
            MetaProperty: node => reportSyntax(node, "new.target"),
            ForOfStatement: node => reportSyntax(node, "for...of"),
            ":function[generator=true]": node => reportSyntax(node, "generator functions"),
            SpreadElement: node => reportSyntax(node, "spread syntax"),
            RestElement: node => {
                if (!isInPattern(node)) reportSyntax(node, "rest parameters");
            },
            AssignmentPattern: node => {
                if (!isInPattern(node)) reportSyntax(node, "default parameters");
            },
            "ObjectPattern, ArrayPattern": node => {
                if (!isInPattern(node)) reportSyntax(node, "destructuring");
            },
            "ObjectExpression > Property": node => {
                if (node.computed) reportSyntax(node, "computed property names");
                else if (node.shorthand) reportSyntax(node, "shorthand properties");
            },
            Literal: node => {
                if (node.regex && node.regex.flags.includes("u"))
                    reportSyntax(node, "regular expression flag 'u'");
                else if (typeof node.value === "number" && /^0[bo]/i.test(node.raw))
                    reportSyntax(node, "binary and octal literals");
            },
            Identifier: node => {
                if (sourceCode.getText(node).includes("\\u{"))
                    reportSyntax(node, "\\u{...} in names");
            },
        };
    }
};
esLintObj.meta.messages[messageId] = message;
module.exports = esLintObj;
