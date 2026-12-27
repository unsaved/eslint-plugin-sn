"use strict";

/**
 * Due to ServiceNow PRB1971520, the platform runs the global scripts of some tables in ES5 mode
 * even if their "Turn on ECMAScript 2021 (ES12) mode" toggle is on.
 */

const ENV_VARIABLE = "SN_LINT_RESTRICT_ES_OVERRIDE";
const NEVER_WORKS = ["sys_processor", "sys_atf_step_config.step_execution_generator"];
const FIXED_IN_BRAZIL = ["cert_audit", "sysauto_script", "sys_script_fix"];

/**
 * @param env: Object with environment variables
 *
 * @returns why the platform can't run the table's scripts as the alt says, or undefined if it can
 */
module.exports = (table, alt, env) => {
    if (alt !== "global-es12") return undefined;
    const isNever = NEVER_WORKS.includes(table);
    if (!isNever && !(env[ENV_VARIABLE] && FIXED_IN_BRAZIL.includes(table))) return undefined;
    return `Can't lint table ${table} as '${alt}', because ServiceNow ${
        isNever ? "" : "before Brazil "}runs its global scripts in ES5 mode even if their ES12 `
      + `toggle is on (PRB1971520).  Use alt 'global'${isNever ? "." :
          `, or unset env variable ${ENV_VARIABLE} if all of your instances are Brazil or later.`}`;
};
