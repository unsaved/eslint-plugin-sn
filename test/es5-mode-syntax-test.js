"use strict";

const baseName = require("path").basename(__filename).replace(/-test[.]js$/, "");
const messageId = `${baseName}_msg`.toUpperCase();
const rule = require(`../rules/${baseName}`);

/**
 * Each problem is [text to find, line, column] for one finding
 */
const invalid = (code, ...problems) => ({
    code,
    errors: problems.map(([problem, line, column]) =>
        ({ message: new RegExp(problem.replace(/[.]/g, "[.]")), line, column })),
});
const unsupported = (code, name, column) => invalid(code, [`doesn't support ${name}`, 1, column]);
const LOOP = "In ES5 mode a const in a loop keeps";
const REPEATED = "'c' is already declared in this function";
const OUTSIDE = "'c' is used outside of the block";

const constCases = {
    valid: [
        "const c = 1; f(c);",
        "function g() { const c = 1; return c; } function h() { const c = 2; return c; }",
        "const c = 1; f(function() { var c = 2; return c; }, () => { const c = 3; return c; });",
        "const c = 1; f(c => c, function(c) { return c; });",
        "if (a) { const c = 1; f(c); f(() => c); }",
        "for (var i = 0; i < 3; i++) g(v => { const c = v; f(c); });",
        "while (a()) { g(function() { const c = 1; f(c); }); }",
        "for (const n = a.length, i = {}; i.x < n;) f(n);",
        "for (var k in o) f(k);",
        "if (a) { var c = 1; } else { var c = 2; } f(c);",
        "const toString = 1; f(toString);",
        "const constructor = 1; f(constructor);",
        "try { f(); } catch (e) { const c = e; f(c); }",
        "if (a) { const c = 1; f({ c: c }, a.c); }",
    ],
    invalid: [
        invalid("for (var i = 0; i < 3; i++) {\n  const c = i; f(c);\n}", [LOOP, 2, 3]),
        invalid("while (a()) { const c = 1; f(c); }", [LOOP, 1, 15]),
        invalid("do { const c = 1; f(c); } while (a());", [LOOP, 1, 6]),
        invalid("for (var k in o) { const c = k; f(c); }", [LOOP, 1, 20]),
        invalid("while (a()) { if (b) { const c = 1; f(c); } }", [LOOP, 1, 24]),
        invalid("while (a()) for (const n = 1; b();) f(n);", [LOOP, 1, 18]),
        invalid("g(() => { while (a()) { const c = 1; f(c); } });", [LOOP, 1, 25]),
        invalid("for (const k in o) f(k);", ["doesn't support const in for...in", 1, 6]),
        invalid("if (a) { const c = 1; f(c); } else { const c = 2; f(c); }", [REPEATED, 1, 44]),
        invalid("const c = 1; if (a) { const c = 2; f(c); } f(c);", [REPEATED, 1, 29]),
        invalid("var c = 1; if (a) { const c = 2; f(c); } f(c);", [REPEATED, 1, 27]),
        invalid("if (a) { const c = 2; f(c); }\nvar c;", [REPEATED, 2, 5]),
        invalid("function g(c) { if (a) { const c = 2; f(c); } f(c); }", [REPEATED, 1, 32]),
        invalid("if (a) { const c = 1; f(c); }\nf(c);", [OUTSIDE, 2, 3]),
        invalid("if (a) { const c = 1; f(c); }\nf(() => c);", [OUTSIDE, 2, 9]),
        invalid("var c = 1; function g() { if (a) { const c = 2; f(c); } f(c); }",
          [OUTSIDE, 1, 59]),
    ],
};

const newTester = () =>
    new (require("eslint").RuleTester)({ parserOptions: { ecmaVersion: 6 } });

newTester().run(baseName, rule, {
    valid: [
        ...constCases.valid,
        "var a = `x${b + 1}y`; f(a);",  // eslint-disable-line no-template-curly-in-string
        "f(String.raw`x`);",
        "f([1].map(v => v + 1), () => { return 1; }, (a, b) => a + b);",
        "f({ a() { return 1; }, 'b'() { return 2; }, c: 1, get d() { return 1; } });",
        "f(/a/gimy, '\\u{61}', `\\u{61}`, /u{61}/, '0b11', 017, 0x1f, 0);",
        "f(a.class, { class: 1, let: 2 });",
    ],
    invalid: [
        ...constCases.invalid,
        unsupported("let a = 1, b = 2;", "let", 1),
        unsupported("for (let i = 0; i < 1; i++) f(i);", "let", 6),
        unsupported("class A { constructor() { super.b(); } }", "class", 1),
        unsupported("f(class { });", "class", 3),
        unsupported("f({ a() { super.b(); } });", "super", 11),
        unsupported("function g() { return new.target; }", "new.target", 23),
        unsupported("for (var a of b) f(a);", "for...of", 1),
        unsupported("for (const a of b) f(a);", "for...of", 1),
        unsupported("function* g() { yield 1; }", "generator functions", 1),
        unsupported("f({ *a() { yield 1; } });", "generator functions", 7),
        unsupported("f(...a);", "spread syntax", 3),
        unsupported("f([...a]);", "spread syntax", 4),
        unsupported("function g(...a) { f(a); }", "rest parameters", 12),
        unsupported("function g(a = 1) { f(a); }", "default parameters", 12),
        unsupported("f((a = 1) => a);", "default parameters", 4),
        unsupported("var { a, b: { c }, d = 1 } = e;", "destructuring", 5),
        unsupported("var [a, [b], ...c] = d;", "destructuring", 5),
        unsupported("[a, b] = [b, a];", "destructuring", 1),
        unsupported("function g({ a }) { f(a); }", "destructuring", 12),
        unsupported("f({ a });", "shorthand properties", 5),
        unsupported("f({ [a]: 1 });", "computed property names", 5),
        unsupported("f({ [a]() { return 1; } });", "computed property names", 5),
        unsupported("f(0b11);", "binary and octal literals", 3),
        unsupported("f(0O17);", "binary and octal literals", 3),
        unsupported("f(/a/u);", "regular expression flag 'u'", 3),
        unsupported("f(\\u{61});", "\\\\u{...} in names", 3),
    ],
});

const addOption = testCase =>
    ({ ...typeof testCase === "string" ? { code: testCase } : testCase,
        options: [{ constOnly: true }] });
newTester().run(`${baseName} with constOnly`, rule, {
    valid: [
        ...constCases.valid,
        "let a = 1; class B {} f({ a, B }, ...a);",
        "for (let i = 0; i < 1; i++) { let j = i; f(j); } for (let i of a) f(i);",
    ].map(addOption),
    invalid: constCases.invalid.map(addOption),
});

require("assert").ok(messageId in rule.meta.messages);
