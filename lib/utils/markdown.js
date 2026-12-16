/**
 * Pure markdown helpers.
 */
export function cleanMarkdown(markdown) {
    return String(markdown ?? "")
        .replace(/<!--[\s\S]*?-->/g, "")   // Remove HTML comments
        .replace(/<mark[^>]*>/g, "")       // Remove opening <mark> tags with any attributes
        .replace(/<\/mark>/g, "")          // Remove closing </mark> tags
        .replace(/^\s*[\r\n]/gm, "");      // Remove empty lines (including those with only whitespace)
}

export const AI_SUMMARY_HEADING = "### AI Summary";

/**
 * Merge an AI summary into a link's Rich Footnote description (linkOption
 * "Update Footnote"). Re-running replaces the previous AI section instead
 * of appending duplicates; user content above the heading (and any sections
 * headed below the AI section) is preserved.
 */
export function mergeAiSummaryIntoFootnote(description, summary) {
    const cleanSummary = String(summary || "").trim();
    const existing = String(description || "").trim();
    const section = `${AI_SUMMARY_HEADING}\n${cleanSummary}`;
    const headingMatch = /^### AI Summary[ \t]*$/m.exec(existing);
    if (!headingMatch) {
        return existing ? `${existing}\n\n${section}` : section;
    }
    const before = existing.slice(0, headingMatch.index).trimEnd();
    const tail = existing.slice(headingMatch.index + headingMatch[0].length);
    const nextHeadingMatch = /\n(#{1,6}[ \t][^\n]*)/.exec(tail);
    const after = nextHeadingMatch ? tail.slice(nextHeadingMatch.index + 1).trim() : "";
    const head = before ? `${before}\n\n${section}` : section;
    return after ? `${head}\n\n${after}` : head;
}
