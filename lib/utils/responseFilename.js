/**
 * Timestamped response-note filename, e.g. "AI_Text_Res_261215_093045".
 * Same YYMMDD/HHMMSS construction the original handlers repeated inline.
 * @param {string} prefix - e.g. "AI_Text_Res_"
 * @param {Date} [now] - defaults to the current date/time
 */
export function makeResponseFilename(prefix, now = new Date()) {
    const safeDate = Number.isNaN(now?.getTime?.()) ? new Date() : now;
    const iso = safeDate.toISOString();
    const YYMMDD = iso.slice(2, 10).replace(/-/g, "");
    const HHMMSS = iso.slice(11, 19).replace(/:/g, "");
    return `${prefix}${YYMMDD}_${HHMMSS}`;
}
