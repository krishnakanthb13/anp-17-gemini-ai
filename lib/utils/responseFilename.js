/**
 * Timestamped response-note filename, e.g. "AI_Text_Res_261215_093045".
 * Same YYMMDD/HHMMSS construction the original handlers repeated inline.
 * @param {string} prefix - e.g. "AI_Text_Res_"
 * @param {Date} [now] - defaults to the current date/time
 */
export function makeResponseFilename(prefix, now = new Date()) {
    const YYMMDD = now.toISOString().slice(2, 10).replace(/-/g, '');
    const HHMMSS = now.toTimeString().slice(0, 8).replace(/:/g, '');
    return `${prefix}${YYMMDD}_${HHMMSS}`;
}
