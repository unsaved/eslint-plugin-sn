#!/usr/bin/env node

"use strict";

const FAILURE_STATUS = 254;
const USAGE_STATUS = 255;
const MAX_COUNT_STATUS = 250;  // Higher values have other meanings, and the OS wraps at 256

let currentInput;  // Label of the input that we are working on

/**
 * For when we could not do what the user asked, as opposed to having rejected the user's source.
 * We never call process.exit() after writing output, because that discards whatever has not yet
 * been delivered to a pipe.
 */
const reportFailure = err => {
    const isExpected = err instanceof Error && err.constructor.name === "AppErr";
    console.error(isExpected ? `AppErr: ${err.message}` : err);
    console.error(currentInput === undefined ? "snLint failed.  The run is incomplete." :
      `snLint failed while linting '${currentInput}'.  The run is incomplete.`);
    process.exitCode = FAILURE_STATUS;
};
// Must precede the 'require's, so that a missing module isn't mistaken for rejected source
process.on("uncaughtException", reportFailure);
process.stdout.on("error", err => {  // Reader went away, so there's no point in continuing
    reportFailure(`Can't write to stdout: ${err.message}`);
    process.exit();
});

const { AppErr, getAppVersion, isPlainObject } =
  require("@admc.com/apputil");
const { z } = require("zod");
const joi = require("joi");
const strip = require("strip-comments");
const LintEngine = require("./lib/LintEngine");
const SourceMap = require("./lib/SourceMap");
const { parsePassThru, PassThruError } = require("./lib/parsePassThru");
const esOverrideProblem = require("./lib/esOverride");
const { prepareForTable } = require("./lib/preprocess");

const RCFILE = "sneslintrc.json";
const MODULE = "@admc.com/eslint-plugin-sn";
const fs = require("fs");
const path = require("path");

const yargs = require("yargs")(process.argv.slice(2)).
  fail((msg, err, yargs) => {
      if (err) throw err;
      console.error(msg);
      console.error(yargs.help());
      process.exit(251);
  }).
  strictOptions().
  usage(`SYNTAX:
$0 [-cdHIqr] [-t sntbl] [-a scopealt] [-L '(-eslint-swit)'] dir/or/file.js...
  OR
$0 [-cdHIqr] -p [-t sntbl] [-a scopealt] [-L '(-...)'] label/path.js < ...
  OR
... | $0 [-cdHIqr] -p [-t sntbl] [-a scopealt] [-L '(-...)'] label/path.js
  OR     $0 -h|-s|-g|--version

The most important differences from invoking 'eslint' directly are:
    1. Only config file './sneslintrc.json' is honored.  NOT '.eslintrc.*',
       'eslint.config.*' or '.eslintignore'!
       You must have this file in place.
       You can generate it with the -s switch.  No cascading RC files.
    2. We generate a pseudo input file path,
       so if you use overrides in './sneslintrc.json', you must match against
       pseudo-paths of format 'TABLENAME/ALTSCOPE/BASENAME.js'.
       Example: "sys_script/global/sane.js"
       Use -d switch to display the pseudo path.
    3. You can't use any fix or caching features.

With -L you can use only these ESLint switches:  --rule, -f or --format (with
stylish or html), --max-warnings, --no-inline-config,
--report-unused-disable-directives.

Since you can specify at most one scopealt with -a switch, all input files must
have the same scopealt (or none).  Similarly for target table with -t switch
except that if you specify no -t then each file's table name will derive from
that file's directory.  If using stdin with -p switch, then you can specify
just one fake file path.

Directories are searched recursively for *.js files, with exclusions, like
'eslint', but we don't yet support .eslintignore files or --ext switch.

Setting env variable SN_LINT_DUMPCODE will dump preprocessed code exactly as it
is passed to eslint.  (Useful for debugging preprocessing issues).

Set env variable SN_LINT_RESTRICT_ES_OVERRIDE if any of your instances is older
than Brazil.  Then alt 'global-es12' is rejected for tables cert_audit,
sysauto_script and sys_script_fix, because ServiceNow ignored the ES12 toggle of
their global scripts until then (PRB1971520).

Exit values:
    0        All source accepted, or -h, -s, -g or --version succeeded
    1-250    Source rejected.  The number of rejected files, or with -c or -p
             the number of findings.  Higher counts are given as 250.
    251      Syntax error in the command line
    254      Failure, such as a missing file, an unsupported table, or a
             configuration error.  The run is incomplete.
    255      Invalid combination or value of switches, or refusal to overwrite`.
    replace(/ /g, "\u2009")).
  option("v", {
      describe: "No effect.  Accepted so that existing commands still work.",
      type: "boolean",
  }).
  option("H", {
      describe: "output HTML instead of plain text report",
      type: "boolean",
  }).
  option("I", {
      describe:
      "output Integer strings to stdout instead of text report.  Errors, Warnings, Code lines.  " +
        "Code lines omit blank lines and comment-only lines.",
      type: "boolean",
  }).
  option("a", {
      describe: "optional scope-alternative, such as 'global' or 'scoped-es5' for server scripts, "
        + "or 'iso' or 'noniso' for client scripts.  Defaults to the default alt for the table.",
      type: "string",
  }).
  option("c", {
      describe: "return code will be Count of rule failures rather than number of errored files, "
        + `but at most ${MAX_COUNT_STATUS}.  `
        + "This switch is implied by -p switch.  The count includes warnings if -r also given.",
      type: "boolean",
  }).
  option("d", { describe: "Debug logging", type: "boolean", }).
  option("g", {
      describe:
        "populate 'snglobals' subdirectory (of current directory), overwrites non-local files",
      type: "boolean",
  }).
  option("L", {
      describe: `pass-through parameters for esLint.
Quote, parenthesize, and comma-delimit all the Lint args like so:  `
        + `'(-f,html,--rule,{"prefer-template": "off"})'`,
      type: "string",
  }).
  option("q", {
      describe: "Quiet logging by logging only at level WARN and ERROR",
      type: "boolean",
  }).
  option("p", {
      describe: "Read input code from stdin Pipe rather than from a file.  " +
        "Specified single file path is used for labelling and table determination (if no -t)",
      type: "boolean",
  }).
  option("r", {
      describe: "stRict mode.  Exit value counts tests with warnings as failures",
      type: "boolean",
  }).
  option("s", {
      describe: "write template 'sneslintrc.json' Sample file into current directory",
      type: "boolean",
  }).
  /* As of 2026, current browser (incl. Safari) now support ES2024, and our version of ESLint
   * dead-ends at ES2024.  Will need to upgrade ESLint past 8.x to go beyond this.
  option("S", {
      describe: "same as -s except support ES2022 clients (instead of Safari-compliant ES2018)",
      type: "boolean",
  }). */
  option("t", {
      describe:
        "target Table.  If not set then we use the directory name of the specified path",
      type: "string",
  }).
  alias("help", "h").
  version(getAppVersion(__dirname));
const yargsDict = yargs.argv;
const progName = yargsDict.$0.replace(/^.*[\\/]/, "");  // eslint-disable-line no-unused-vars

// Never write debug messages to stdout, because that is for reports
console.debug = yargsDict.d ? console.error : () => {};
if (yargsDict.q) console.debug = console.log = console.info = () => {};

let engine;
let errorCount = 0;
let warnCount = 0;
let rejectionCount = 0;  // The findings that count according to the -r and --max-warnings switches
let lineCount = 0;
let fileFailureCount = 0;
let allTables;
const RM_WHITESPACE_RE = /^(?=\n)$|^\s*|\s*$|\n\n+/gm;

/**
 * Lints the specified script, writes the report, and updates the counts
 */
async function lintFile(file, table, alt, readStdin=false) {
    /* eslint-disable prefer-rest-params */
    z.tuple([z.string(), z.string(), z.string().optional(),
      z.boolean().optional()]).parse([...arguments]);
    /* eslint-enable prefer-rest-params */
    currentInput = file;
    console.debug(`file (${file}) table (${table}) alt (${alt})`);
    let baseName = path.basename(file);
    if (table === "sa_pattern") {
        // Special filename requirements for transforming custom sa_pattern.ndl format.
        if (baseName.endsWith(".js")) throw new AppErr("Field sa_pattern.ndl contains a custom "
          + `format, not JavaScript, but you have specified filename '${baseName}".  `
          + "Consider using suffix '.txt'");
        baseName = baseName.slice(0, -"txt".length) + "js"; // eslint-disable-line prefer-template
    }
    // objName is for custom interrogation of scriptlet to support special handling for
    // class or function definitions:
    const objName = baseName.replace(/[.][^.]+$/, "").replace(/^.+[.]/, "");
    const content = fs.readFileSync(readStdin ? 0 : file, "utf8");
    if (!(table in allTables)) throw new AppErr(`Unsupported table: ${table}`);
    if (alt === undefined) alt = allTables[table][0];
    if (!allTables[table].includes(alt))
        throw new AppErr(`'${alt}' not among table ${table} alts: ${allTables[table]}`);
    const overrideProblem = esOverrideProblem(table, alt, process.env);
    if (overrideProblem) throw new AppErr(overrideProblem);
    const pseudoPath = path.join(table, alt, baseName);
    console.debug(`pseudoPath: ${pseudoPath}`);
    const justCode = strip(content.replace(/\r/g, "").trim().replace(RM_WHITESPACE_RE, ""));
    // Stripping a "//" comment leaves an empty line behind
    lineCount += justCode.split("\n").filter(line => line.trim()).length;
    const map = new SourceMap(content);
    prepareForTable(map, { table, alt, objName, justCode });
    // The user's file isn't JavaScript, so user must see what the findings are about
    const codeListing = table === "sa_pattern" ? listCode(map) : undefined;
    if (process.env.SN_LINT_DUMPCODE)
        console.warn(`Submitting code (between angle brackets):\n<${map.output}>`);
    const { result, isRejected, tooManyWarnings } = await engine.lint(map, pseudoPath, file);
    if (isRejected) fileFailureCount++;
    errorCount += result.errorCount;
    warnCount += result.warningCount;
    rejectionCount += result.errorCount;
    if (yargsDict.r || tooManyWarnings) rejectionCount += result.warningCount;
    if (!yargsDict.I) {
        let report = await engine.report(result);
        if (codeListing && result.messages.length > 0)
            report = addGeneratedCode(report, codeListing);
        process.stdout.write(report);
    }
    currentInput = undefined;
}

/**
 * @returns the current text of the SourceMap, with the line numbers of the original
 */
function listCode(map) {
    const lines = map.listLines();
    if (lines.at(-1).text === "") lines.pop();
    const width = Math.max(...lines.map(({ originalLine = "" }) => String(originalLine).length));
    return lines.map(({ text, originalLine }) => `${originalLine === undefined ?
      " ".repeat(width + 1) : `${String(originalLine).padStart(width)}:`}  ${text}\n`).join("");
}

/**
 * Adds a listing of the generated code to the report, for when user's file isn't JavaScript
 */
function addGeneratedCode(report, listing) {
    const title = "Generated code:  (line numbers are those of the input file)";
    if (!engine.isHtml) return `${title}\n${listing}${"=".repeat(76)}${report}`;
    const htmlListing = listing.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return report.replace(/<[/]table>(\n *)<script\b/, (_dummy, whitespace) =>
        `</table>\n<pre style="font-size: medium; background-color: silver;">${title}\n${
            htmlListing}</pre>${whitespace}<script`);
}

/**
 * Skips directories matching .* and 'node_modules'
 * @param an fs.Dir instance
 *
 * @returns Array of recursively matching filepaths, may have 0 elements
 */
function jsFilesInBranch(fsDir) {
    // eslint-disable-next-line prefer-rest-params
    z.tuple([z.object({}).passthrough()]).parse([...arguments]);
    let dirent, entPath;
    const outputList = [];

    while ((dirent = fsDir.readSync()) !== null) {
        if (dirent.name.startsWith(".")) continue;
        if (dirent.name === "node_modules") continue;
        entPath = path.join(fsDir.path, dirent.name);
        if (dirent.isDirectory())
            Array.prototype.push.apply(outputList,
              jsFilesInBranch(fs.opendirSync(entPath)));
        else if (dirent.name.endsWith(".js") && dirent.isFile())
            outputList.push(entPath);
    }
    fsDir.closeSync();
    return outputList;
}

/**
 * @returns Promise for the exit status
 */
async function main(...params) {
    z.tuple([]).parse(params);
    if (yargsDict.s) {
        const targRcFile = "sneslintrc.json";
        if (fs.existsSync(targRcFile)) {
            console.error(`Refusing to overwrite existing '${targRcFile}'`);
            return USAGE_STATUS;
        }
        fs.copyFileSync(path.join(__dirname, "resources/sneslintrc.json"), targRcFile);
        console.info(`Created file '${targRcFile}'`);
        return 0;
    }
    if (yargsDict.g) {
        fs.cpSync(path.join(__dirname, "resources/snglobals"), "snglobals", {
            preserveTimestamps: true,
            recursive: true,
            force: true,
        });
        console.info("Populated directory 'snglobals'");
        return 0;
    }
    if (yargsDict._.length < 1) {
        console.error("You must specify a 'filepath.js' param unless using -g, -h, -s switch");
        yargs.showHelp();
        return USAGE_STATUS;
    }
    if (yargsDict.H && yargsDict.I) {
        console.error("Switches -H and -I are mutually exclusive");
        yargs.showHelp();
        return USAGE_STATUS;
    }
    if (yargsDict.p && yargsDict._.length > 1) {
        console.error("You must specify just one label path when using -p switch");
        yargs.showHelp();
        return USAGE_STATUS;
    }
    let passThru;
    if (yargsDict.L) try {
        passThru = parsePassThru(yargsDict.L);
    } catch (passThruE) {
        if (!(passThruE instanceof PassThruError)) throw passThruE;
        console.error(passThruE.message);
        return USAGE_STATUS;
    }
    if (yargsDict.t && !/^[a-z][\w.]*$/.test(yargsDict.t))
        throw new AppErr(`Target table from -t switch is invalid: ${yargsDict.t}`);
    let customRC;

    if (!fs.existsSync(RCFILE) || !fs.statSync(RCFILE).isFile(RCFILE))
        throw new AppErr(`'${RCFILE}' does not exist or is not a file`);
    const snesExports = require("./exports");
    if (!snesExports || !isPlainObject(snesExports))
        throw new AppErr(`${MODULE} does not have valid 'exports.js'`);
    joi.assert(snesExports, joi.object({
        configs: joi.object({
            servicenow: joi.object({
                settings: joi.object({
                    ootbTables: joi.object()
                }).unknown()
            }).unknown()
        }).unknown()
    }).unknown(), new AppErr(
        `${MODULE} exports.js missing 'configs.servicenow.settings.ootbTables' map`),
      { presence: "required" });
    const ootbTables = snesExports.configs.servicenow.settings.ootbTables;
    allTables = {};
    for (const t in ootbTables)
        if (Array.isArray(ootbTables[t])) {
            if (ootbTables[t].length < 1)
                throw new AppErr(`${MODULE} 'configs.servicenow.settings.ootbTables' `
                  + `length ${ootbTables[t].length}`);
            if (ootbTables[t].some(a => typeof a !== "string"))
                throw new AppErr(`${MODULE} 'configs.servicenow.settings.ootbTables' `
                  + "has a non-string element");
            allTables[t] = ootbTables[t];
        } else {
            throw new AppErr(`${MODULE} 'configs.servicenow.settings.ootbTables' `
              + `has unexpected type: ${typeof ootbTables[t]}`);
        }
    try {
        customRC = require("json-easy-strip")(RCFILE);
    } catch (parseE) {
        throw new AppErr(`'${RCFILE}' does not contain valid JSON: ${parseE}`);
    }
    if (!isPlainObject(customRC))
        throw new AppErr(`'${RCFILE}' does not contain JSON object but: ${typeof customRC}`);
    if ("settings" in customRC) {
        if (!isPlainObject(customRC.settings))
            throw new AppErr(`'${RCFILE}' 'settings' not a plain object`);
        if ("customTables" in customRC.settings) {
            const custTables = customRC.settings.customTables;
            if (!isPlainObject(custTables))
                throw new AppErr(`'${RCFILE}' optional 'settings.customTables' not a plain object`);
            for (const t in custTables)
                /* eslint-disable max-depth */
                if (Array.isArray(custTables[t])) {
                    if (custTables[t].length < 1)
                        throw new AppErr(`'${RCFILE}' 'settings.customTables' `
                          + `length ${custTables[t].length}`);
                    if (custTables[t].some(a => typeof a !== "string"))
                        throw new AppErr(`'${RCFILE}' 'settings.customTables' `
                          + "has a non-string element");
                    allTables[t] = custTables[t];
                } else {
                    throw new AppErr(`'${RCFILE}' 'settings.customTables' `
                      + `has unexpected type: ${typeof custTables[t]}`);
                }
                /* eslint-enable max-depth */
        }
    }
    engine = new LintEngine({
        configFile: RCFILE,
        plugin: snesExports,
        format: yargsDict.H ? "html" : "stylish",
        maxWarnings: yargsDict.r ? 0 : -1,
        passThru,
    });
    if (yargsDict.p) {
        await lintFile(yargsDict._[0],
          yargsDict.t ? yargsDict.t : path.basename(path.dirname(yargsDict._[0])),
          yargsDict.a, true);
        return finish(rejectionCount);
    }

    const files = [];
    yargsDict._.forEach(inputNode => {
        if (!fs.existsSync(inputNode)) throw new AppErr(`'${inputNode}' does not exist`);
        if (fs.statSync(inputNode).isDirectory(inputNode)) {
            Array.prototype.push.apply(files, jsFilesInBranch(fs.opendirSync(inputNode)));
        } else {
            files.push(inputNode);
        }
    });
    // eslint-disable-next-line prefer-template
    console.debug(files.length + " source file matches:\n" + files.join("\n"));
    if (files.length < 1)
        throw new AppErr(`Found no '*.js' files to lint in: ${yargsDict._.join(", ")}`);
    if (files.length > 1 && engine.isHtml && !yargsDict.I) {
        console.error(`Can't write one HTML report for ${files.length} input files.
Run snLint once for each input file to generate its HTML, then merge those HTML files with
'mergeEslintHtml.js'.`);
        return USAGE_STATUS;
    }
    // First validate input files
    files.forEach(srcFilePath => {
        const t = yargsDict.t ? yargsDict.t : path.basename(path.dirname(srcFilePath));
        if (!/^[a-z][\w.]*$/.test(t))
            throw new AppErr(`Target table from source file directory is invalid: ${t}`);
    });
    // Sequentially, so that the reports are in order
    for (const srcFilePath of files)
        await lintFile(srcFilePath,
          yargsDict.t ? yargsDict.t : path.basename(path.dirname(srcFilePath)), yargsDict.a);
    return finish(yargsDict.c ? rejectionCount : fileFailureCount);
}

/**
 * To be called only if every input has been linted
 */
function finish(count) {
    if (yargsDict.I) process.stdout.write(`${errorCount}\n${warnCount}\n${lineCount}\n`);
    return Math.min(count, MAX_COUNT_STATUS);
}

main().then(status => { process.exitCode ||= status; }, reportFailure);
