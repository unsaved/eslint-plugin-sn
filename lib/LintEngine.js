"use strict";

const path = require("path");
const { AppErr } = require("@admc.com/apputil");

// ESLint reports these problems with the configuration as if they were problems with the source
const MISSING_RULE_PAT =
  /^(?:Definition for rule '.+' was not found|Rule '.+' was removed and replaced)/;
const APPROXIMATE_NOTE = "[approximate position]";
const ES5_MODE_RULE = "@admc.com/sn/es5-mode-syntax";
const isSuspect = message => Boolean(message.fatal) || MISSING_RULE_PAT.test(message.message);

/**
 * @returns copy of an ESLint message about preprocessed code, with the position in user's source
 */
function correctMessage(message, map) {
    const corrected = { ...message };
    // Fixes and suggestions would edit the preprocessed code
    for (const name of ["line", "column", "endLine", "endColumn", "fix", "suggestions"])
        delete corrected[name];
    const { isApproximate, ...position } = map.locate(message);
    if (isApproximate) corrected.message = `${message.message} ${APPROXIMATE_NOTE}`;
    return Object.assign(corrected, position);
}

const comparePositions = (a, b) =>
    (a.line || 0) - (b.line || 0) || (a.column || 0) - (b.column || 0);

/**
 * @param map  The SourceMap that produced the code that the ESLint LintResult is about
 * @param pseudoPath  Identifies the input in reports, because it shows the table and alt
 * @returns LintResult about the user's source
 */
function correctResult(result, map, pseudoPath) {
    const { output, ...corrected } = result;  // eslint-disable-line no-unused-vars
    const correctAll = messages =>
        messages.map(message => correctMessage(message, map)).sort(comparePositions);
    return {
        ...corrected,
        filePath: pseudoPath,
        source: map.original,
        messages: correctAll(result.messages),
        suppressedMessages: correctAll(result.suppressedMessages || []),
        fixableErrorCount: 0,
        fixableWarningCount: 0,
    };
}

/**
 * @param config  From ESLint.calculateConfigForFile
 */
function isParsedAsEs5({ env = {}, parser, parserOptions = {} }) {
    if (parser) return false;
    if (parserOptions.ecmaVersion !== undefined) return parserOptions.ecmaVersion <= 5;
    return !Object.keys(env).some(name => env[name] && /^es\d+$/.test(name));
}

/**
 * Runs ESLint in this process, using only the specified config file.
 */
module.exports = class LintEngine {
    #eslint;
    #es5ModeEslint;
    #configFile;
    #format;
    #maxWarnings;

    /**
     * @param plugin  The exports of this module.  We supply it to ESLint so that ESLint doesn't
     *                have to find it by package name.
     * @param passThru  Return value of 'parsePassThru'
     */
    constructor({ configFile, plugin, format = "stylish", maxWarnings = -1, passThru = {} }) {
        const { ESLint } = require("eslint");
        this.#configFile = configFile;
        this.#format = passThru.format || format;
        this.#maxWarnings = passThru.maxWarnings === undefined ? maxWarnings : passThru.maxWarnings;
        const options = {
            useEslintrc: false,
            overrideConfigFile: configFile,
            plugins: { "@admc.com/sn": plugin },
            // For other plugins, required for global installs
            resolvePluginsRelativeTo: path.join(__dirname, "../.."),
            ignore: false,  // User specified what to lint, so .eslintignore can't apply
            overrideConfig: { rules: passThru.rules || {} },
            allowInlineConfig: passThru.allowInlineConfig !== false,
            reportUnusedDisableDirectives: passThru.reportUnusedDisableDirectives || null,
        };
        this.#eslint = new ESLint(options);
        // ESLint can't parse const, template literals or arrow functions as ES5, but ServiceNow's
        // ES5 mode runs them.  So we parse as ES6, and a rule prohibits what that mode doesn't run.
        this.#es5ModeEslint = new ESLint({
            ...options,
            // The user's config file has precedence over this
            baseConfig: { plugins: ["@admc.com/sn"], rules: { [ES5_MODE_RULE]: "error" } },
            overrideConfig: {
                // The reason for rule no-case-declarations is block scope, which this mode lacks
                rules: { "no-case-declarations": "off", ...options.overrideConfig.rules },
                parserOptions: { ecmaVersion: 6 },
                settings: { snEs5Mode: true },
            },
        });
    }

    get isHtml() { return this.#format === "html"; }

    static async #lintText(eslint, code, pseudoPath) {
        const results = await eslint.lintText(code, { filePath: pseudoPath });
        // ESLint always ignores dot files
        if (results.length !== 1) throw new AppErr(`ESLint refuses to lint a file named '${
            path.basename(pseudoPath)}'`);
        return results[0];
    }

    /**
     * Throws if problems like missing rules or bad parser options are present even with no source
     */
    async #validateConfig(eslint, pseudoPath) {
        const { messages } = await LintEngine.#lintText(eslint, "", pseudoPath);
        const configProblem = messages.find(isSuspect);
        if (configProblem) throw new AppErr(
          `Bad ESLint configuration in '${this.#configFile}' for '${pseudoPath}': ${
              configProblem.message}`);
    }

    /**
     * @param map  SourceMap with the preprocessed code
     * @param pseudoPath  Determines which configuration applies, and is the name in the report
     * @returns { result, isRejected, tooManyWarnings }, where 'result' is an ESLint LintResult
     *          for the source from before preprocessing
     */
    async lint(map, pseudoPath) {
        const config = await this.#eslint.calculateConfigForFile(pseudoPath);
        const eslint = config && isParsedAsEs5(config) ? this.#es5ModeEslint : this.#eslint;
        const result = await LintEngine.#lintText(eslint, map.output, pseudoPath);
        if ([...result.messages, ...result.suppressedMessages || []].some(isSuspect))
            await this.#validateConfig(eslint, pseudoPath);
        const tooManyWarnings =
          this.#maxWarnings >= 0 && result.warningCount > this.#maxWarnings;
        if (tooManyWarnings && result.errorCount < 1)
            console.error(`ESLint found too many warnings (maximum: ${this.#maxWarnings}).`);
        return {
            result: correctResult(result, map, pseudoPath),
            tooManyWarnings,
            isRejected: result.errorCount > 0 || tooManyWarnings,
        };
    }

    /**
     * @returns report text, empty string if format is 'stylish' and there are no findings
     */
    async report(result) {
        const formatter = await this.#eslint.loadFormatter(this.#format);
        const text = await formatter.format([result]);
        return text ? `${text}\n` : "";
    }
};
