"use strict";
/* global describe, it */

const assert = require("assert");
const SourceMap = require("../lib/SourceMap");

/**
 * Expected positions here are counted by hand from the literal samples
 */
const at = (line, column) => ({ line, column, isApproximate: false });
const near = (line, column) => ({ line, column, isApproximate: true });
const span = (line, column, endLine, endColumn) =>
    ({ line, column, endLine, endColumn, isApproximate: false });
const FILE_LEVEL = near(0, 0);

const locate = (map, line, column, endLine, endColumn) =>
    map.locate({ line, column, endLine, endColumn });

describe("SourceMap", () => {
    describe("no edits", () => {
        it("maps every position to itself", () => {
            const map = new SourceMap("ab\ncd\n");
            assert.strictEqual(map.text, "ab\ncd\n");
            assert.deepStrictEqual(locate(map, 1, 1), at(1, 1));
            assert.deepStrictEqual(locate(map, 2, 2, 2, 3), span(2, 2, 2, 3));
            assert.deepStrictEqual(locate(map, 3, 1), at(3, 1));
        });

        it("empty source", () => {
            const map = new SourceMap("");
            assert.strictEqual(map.output, "");
            assert.deepStrictEqual(locate(map, 1, 1), at(1, 1));
        });
    });

    describe("insertion", () => {
        // "abc def\nghi" -> "abc XYdef\nghi"
        const map = new SourceMap("abc def\nghi");
        map.rewrite(4, 4, ["XY"], 0);

        it("produces the text", () => assert.strictEqual(map.text, "abc XYdef\nghi"));
        it("before", () => assert.deepStrictEqual(locate(map, 1, 1, 1, 4), span(1, 1, 1, 4)));
        it("after, on the same line", () =>
            assert.deepStrictEqual(locate(map, 1, 7, 1, 10), span(1, 5, 1, 8)));
        it("next line does not move", () =>
            assert.deepStrictEqual(locate(map, 2, 1, 2, 4), span(2, 1, 2, 4)));
        it("exactly where the inserted text starts", () =>
            assert.deepStrictEqual(locate(map, 1, 5), at(1, 5)));
        it("inside gives start of the construct, without an end", () =>
            assert.deepStrictEqual(locate(map, 1, 6, 1, 7), near(1, 1)));
        it("range that ends just before it", () =>
            assert.deepStrictEqual(locate(map, 1, 1, 1, 5), span(1, 1, 1, 5)));
        it("range that ends inside it has no end", () =>
            assert.deepStrictEqual(locate(map, 1, 1, 1, 6), at(1, 1)));
        it("range across it", () =>
            assert.deepStrictEqual(locate(map, 1, 1, 2, 2), span(1, 1, 2, 2)));

        it("inserted lines", () => {
            const lineMap = new SourceMap("ab\ncd");
            lineMap.rewrite(3, 3, ["X\nY\n"]);
            assert.strictEqual(lineMap.text, "ab\nX\nY\ncd");
            assert.deepStrictEqual(locate(lineMap, 4, 2), at(2, 2));
            assert.deepStrictEqual(locate(lineMap, 3, 1), near(2, 1));
        });

        it("after text that the same edit retains", () => {
            const retaining = new SourceMap("abcd");
            retaining.rewrite(1, 3, [[1, 3], "XX"]);
            assert.strictEqual(retaining.text, "abcXXd");
            assert.deepStrictEqual(locate(retaining, 1, 4), at(1, 4));
        });

        it("without a construct, inside is a file-level position", () => {
            const noConstruct = new SourceMap("ab");
            noConstruct.rewrite(0, 0, ["XY"], null);
            assert.deepStrictEqual(locate(noConstruct, 1, 2), FILE_LEVEL);
            assert.deepStrictEqual(locate(noConstruct, 1, 3), at(1, 1));
        });
    });

    describe("deletion", () => {
        // "ab\ncd ef" -> "abd ef"
        const map = new SourceMap("ab\ncd ef");
        map.rewrite(2, 4, []);

        it("produces the text", () => assert.strictEqual(map.text, "abd ef"));
        it("before", () => assert.deepStrictEqual(locate(map, 1, 1, 1, 3), span(1, 1, 1, 3)));
        it("after", () => assert.deepStrictEqual(locate(map, 1, 5, 1, 7), span(2, 4, 2, 6)));
        it("start at the join belongs to the text that follows", () =>
            assert.deepStrictEqual(locate(map, 1, 3, 1, 4), span(2, 2, 2, 3)));
        it("zero-width range at the join is not inverted", () =>
            assert.deepStrictEqual(locate(map, 1, 3, 1, 3), span(2, 2, 2, 2)));
    });

    describe("replacement", () => {
        // "a const b" -> "a var b"
        const map = new SourceMap("a const b");
        map.rewrite(2, 7, ["var"]);

        it("produces the text", () => assert.strictEqual(map.text, "a var b"));
        it("after", () => assert.deepStrictEqual(locate(map, 1, 7, 1, 8), span(1, 9, 1, 10)));
        it("its start and its inside are approximate", () => {
            assert.deepStrictEqual(locate(map, 1, 3, 1, 6), near(1, 3));
            assert.deepStrictEqual(locate(map, 1, 5), near(1, 3));
        });

        it("text of equal length is still approximate", () => {
            const equalLength = new SourceMap("a bcd e");
            equalLength.rewrite(2, 5, ["XYZ"]);
            assert.deepStrictEqual(locate(equalLength, 1, 4), near(1, 3));
        });

        it("text copied within a replacement is exact", () => {
            // "f(v => { go(v) })" -> "f(function(v) { go(v) })"
            const arrow = new SourceMap("f(v => { go(v) })");
            arrow.rewrite(2, 8, ["function(", [2, 3], ") {"]);
            assert.strictEqual(arrow.text, "f(function(v) { go(v) })");
            assert.deepStrictEqual(locate(arrow, 1, 3), near(1, 3));  // function
            assert.deepStrictEqual(locate(arrow, 1, 12, 1, 13), span(1, 3, 1, 4));  // v
            assert.deepStrictEqual(locate(arrow, 1, 17), at(1, 10));  // go
        });
    });

    describe("replace() by pattern", () => {
        it("changes every match of a global pattern", () => {
            const map = new SourceMap("const a;const b; c");
            map.replace(/(;|^)const(\s)/g, group => [group(1), "var", group(2)]);
            assert.strictEqual(map.text, "var a;var b; c");
            assert.deepStrictEqual(locate(map, 1, 5), at(1, 7));  // a
            assert.deepStrictEqual(locate(map, 1, 11), at(1, 15));  // b
            assert.deepStrictEqual(locate(map, 1, 14), at(1, 18));  // c
        });

        it("changes only the first match of another pattern", () => {
            const map = new SourceMap("a a a");
            map.replace(/a/, () => ["bb"]);
            assert.strictEqual(map.text, "bb a a");
        });

        it("skips groups that did not participate", () => {
            const map = new SourceMap("b");
            map.replace(/(a)?(b)/, group => [group(1), "X", group(2)]);
            assert.strictEqual(map.text, "Xb");
        });

        it("no match changes nothing", () => {
            const map = new SourceMap("abc");
            map.replace(/x/g, () => ["y"]);
            assert.strictEqual(map.text, "abc");
            assert.deepStrictEqual(locate(map, 1, 2), at(1, 2));
        });

        it("the whole match is group 0, and zero-length matches are allowed", () => {
            const map = new SourceMap("ab\ncd");
            map.replace(/^/gm, () => ["> "]);
            map.replace(/cd/, group => ["(", group(0), ")"]);
            assert.strictEqual(map.text, "> ab\n> (cd)");
            assert.deepStrictEqual(locate(map, 2, 5), at(2, 2));  // d
        });
    });

    describe("several stages", () => {
        // "const T = `x`; go(1);" with an insertion after T, then rewrites on both sides of it
        const map = new SourceMap("const T = `x`; go(1);\n  end();");
        map.rewrite(7, 7, [" /*c*/"], 6);
        map.replace(/`[^`]*`/g, () => ['"LONG"']);
        map.replace(/const/, () => ["var"]);

        it("produces the text", () =>
            assert.strictEqual(map.text, 'var T /*c*/ = "LONG"; go(1);\n  end();'));
        it("copied text is exact", () => {
            assert.deepStrictEqual(locate(map, 1, 5), at(1, 7));  // T
            assert.deepStrictEqual(locate(map, 1, 13), at(1, 9));  // =
            assert.deepStrictEqual(locate(map, 1, 23, 1, 25), span(1, 16, 1, 18));  // go
            assert.deepStrictEqual(locate(map, 2, 3), at(2, 3));  // end
        });
        it("each generated text keeps its own construct", () => {
            assert.deepStrictEqual(locate(map, 1, 2), near(1, 1));  // var
            assert.deepStrictEqual(locate(map, 1, 8), near(1, 7));  // comment
            assert.deepStrictEqual(locate(map, 1, 17), near(1, 11));  // "LONG"
        });

        it("edit inside text that an earlier stage inserted", () => {
            const nested = new SourceMap("ab");
            nested.rewrite(1, 1, ["[const x]"], 0);
            nested.replace(/const/, () => ["var"]);
            assert.strictEqual(nested.text, "a[var x]b");
            for (const column of [3, 4, 7, 8])
                assert.deepStrictEqual(locate(nested, 1, column), near(1, 1), `column ${column}`);
            assert.deepStrictEqual(locate(nested, 1, 2), at(1, 2));
            assert.deepStrictEqual(locate(nested, 1, 9), at(1, 2));
        });

        it("removal of the start of inserted text", () => {
            const trimmed = new SourceMap("ab");
            trimmed.rewrite(1, 1, ["WXYZ"], 0);
            trimmed.rewrite(1, 3, []);
            assert.strictEqual(trimmed.text, "aYZb");
            assert.deepStrictEqual(locate(trimmed, 1, 2), near(1, 1));
        });

        it("edit after positions have been requested", () => {
            const reused = new SourceMap("ab");
            assert.deepStrictEqual(locate(reused, 1, 2), at(1, 2));
            reused.rewrite(0, 0, ["X\n"]);
            assert.deepStrictEqual(locate(reused, 2, 2), at(1, 2));
        });

        it("replacement that covers copied and generated text", () => {
            const covering = new SourceMap("abcdef");
            covering.rewrite(2, 2, ["XX"]);
            covering.rewrite(1, 5, ["Y"]);  // Replaces "bXXc"
            assert.strictEqual(covering.text, "aYdef");
            assert.deepStrictEqual(locate(covering, 1, 2), near(1, 2));
            assert.deepStrictEqual(locate(covering, 1, 3), at(1, 4));
        });

        it("construct that is generated text uses the construct of that text", () => {
            const chained = new SourceMap("abcd");
            chained.rewrite(2, 2, ["XX"], 1);
            chained.rewrite(3, 3, ["YY"]);
            assert.strictEqual(chained.text, "abXYYXcd");
            assert.deepStrictEqual(locate(chained, 1, 5), near(1, 2));
        });
    });

    describe("end of file", () => {
        it("end of the original, even if text was appended", () => {
            const map = new SourceMap("a {\n");
            map.rewrite(4, 4, ["\ncall();\n"], 0);
            assert.deepStrictEqual(locate(map, 4, 1), at(2, 1));
            assert.deepStrictEqual(locate(map, 3, 2), near(1, 1));
        });

        it("range to the end", () => {
            const map = new SourceMap("ab");
            map.rewrite(0, 0, ["X"]);
            assert.deepStrictEqual(locate(map, 1, 2, 1, 4), span(1, 1, 1, 3));
        });

        it("everything deleted", () => {
            const map = new SourceMap("ab\nc");
            map.rewrite(0, 4, []);
            assert.strictEqual(map.text, "");
            assert.deepStrictEqual(locate(map, 1, 1), at(2, 2));
        });
    });

    describe("characters", () => {
        for (const [name, lineBreak] of [["LF", "\n"], ["CRLF", "\r\n"], ["CR", "\r"],
          ["U+2028", "\u2028"], ["U+2029", "\u2029"]])
            it(`${name} line breaks`, () => {
                const map = new SourceMap(`ab${lineBreak}cd${lineBreak}ef`);
                map.rewrite(1, 1, ["XX"]);
                map.replace(/d/, () => ["YYY"]);
                assert.deepStrictEqual(locate(map, 1, 4, 1, 5), span(1, 2, 1, 3));
                assert.deepStrictEqual(locate(map, 2, 1), at(2, 1));
                assert.deepStrictEqual(locate(map, 3, 2, 3, 3), span(3, 2, 3, 3));
            });

        it("CRLF that a rewrite changed to LF", () => {
            // Like the template literal rewrite, which keeps only LF
            const map = new SourceMap("`x\r\ny` z\r\nw");
            map.replace(/`[^`]*`/, () => ['"T"\n']);
            assert.strictEqual(map.text, '"T"\n z\r\nw');
            assert.deepStrictEqual(locate(map, 2, 2), at(2, 4));  // z
            assert.deepStrictEqual(locate(map, 3, 1), at(3, 1));  // w
        });

        it("astral characters are two columns, tabs are one", () => {
            const map = new SourceMap("'😀'\tb");
            map.rewrite(0, 0, ["XX"]);
            assert.deepStrictEqual(locate(map, 1, 8), at(1, 6));
        });

        it("astral characters in inserted text", () => {
            const map = new SourceMap("ab");
            map.rewrite(1, 1, ["😀"]);
            assert.deepStrictEqual(locate(map, 1, 4), at(1, 2));
        });

        it("BOM is in the output and nowhere else", () => {
            const map = new SourceMap("\ufeffab\nc");
            assert.strictEqual(map.text, "ab\nc");
            map.rewrite(0, 0, ["X"]);
            assert.strictEqual(map.output, "\ufeffXab\nc");
            assert.strictEqual(map.original, "\ufeffab\nc");
            assert.deepStrictEqual(locate(map, 1, 3), at(1, 2));
            assert.deepStrictEqual(locate(map, 2, 1), at(2, 1));
        });
    });

    it("lists lines with their original line numbers", () => {
        const map = new SourceMap("ab\ncd\r\nef");
        map.rewrite(3, 3, ["X\nY"]);
        map.rewrite(0, 0, ["Z\n"]);
        assert.deepStrictEqual(map.listLines(), [
            { text: "Z", originalLine: undefined },
            { text: "ab", originalLine: 1 },
            { text: "X", originalLine: undefined },
            { text: "Ycd\r", originalLine: 2 },
            { text: "ef", originalLine: 3 },
        ]);
    });

    describe("unusual positions from ESLint", () => {
        const map = new SourceMap("ab\ncd");
        it("no position stays that way", () =>
            assert.deepStrictEqual(map.locate({}), { isApproximate: false }));
        it("a line number without a column", () =>
            assert.deepStrictEqual(map.locate({ line: 2 }), at(2, 1)));
        it("outside of the text is a file-level position", () => {
            assert.deepStrictEqual(locate(map, 3, 1), FILE_LEVEL);
            assert.deepStrictEqual(locate(map, 1, 9), FILE_LEVEL);
            assert.deepStrictEqual(locate(map, 0, 0), FILE_LEVEL);
        });
        it("an end outside of the text is omitted", () =>
            assert.deepStrictEqual(locate(map, 1, 1, 7, 1), at(1, 1)));
        it("an end before the start is omitted", () =>
            assert.deepStrictEqual(locate(map, 2, 1, 1, 1), at(2, 1)));
    });

    describe("invalid edits throw", () => {
        const newMap = () => new SourceMap("abcdef");
        it("span outside of the text", () => {
            assert.throws(() => newMap().rewrite(3, 7, []), /Invalid edit/);
            assert.throws(() => newMap().rewrite(-1, 2, []), /Invalid edit/);
            assert.throws(() => newMap().rewrite(3, 2, []), /Invalid edit/);
        });
        it("copy from outside of the replaced span", () =>
            assert.throws(() => newMap().rewrite(1, 3, [[2, 4]]), /Invalid edit/));
        it("copies out of order", () =>
            assert.throws(() => newMap().rewrite(0, 4, [[2, 4], [0, 1]]), /Invalid edit/));
        it("construct outside of the text", () =>
            assert.throws(() => newMap().rewrite(0, 1, ["x"], 7), /Invalid edit/));
        it("a failed edit changes nothing", () => {
            const map = newMap();
            assert.throws(() => map.rewrite(0, 4, ["x", [2, 9]]));
            assert.strictEqual(map.text, "abcdef");
        });
    });

    it("random edits agree with tracking every character separately", () => {
        // Each character of the text is unique, so that its original position is known
        let seed = 12345;
        const random = limit => {
            seed = (seed * 1103515245 + 12345) % 2147483648;
            return Math.floor(seed / 65536) % limit;
        };
        for (let round = 0; round < 200; round++) {
            const original = Array.from({ length: 40 }, (_dummy, i) =>
                i % 9 === 8 ? "\n" : String.fromCharCode(0x4e00 + i)).join("");
            const map = new SourceMap(original);
            for (let edit = 0; edit < 6; edit++) {
                const start = random(map.text.length + 1);
                const end = Math.min(map.text.length, start + random(6));
                const middle = start + random(end - start + 1);
                map.rewrite(start, end, ["x\ny".slice(0, random(4)), [middle, end], "z"]);
            }
            let line = 1, column = 1;
            for (const character of map.text) {
                const originalOffset = original.indexOf(character);
                if (originalOffset >= 0 && character !== "\n") {
                    const before = original.slice(0, originalOffset).split("\n");
                    assert.deepStrictEqual(locate(map, line, column),
                      at(before.length, before.at(-1).length + 1));
                }
                if (character === "\n") { line++; column = 1; }
                else column++;
            }
        }
    });
});
