/**
 * Pure markdown helpers.
 */
export function cleanMarkdown(markdown) {
    return markdown
        .replace(/<!--[\s\S]*?-->/g, "")   // Remove HTML comments
        .replace(/<mark[^>]*>/g, "")       // Remove opening <mark> tags with any attributes
        .replace(/<\/mark>/g, "")          // Remove closing </mark> tags
        .replace(/^\s*[\r\n]/gm, "");      // Remove empty lines (including those with only whitespace)
}

export const AI_SUMMARY_HEADING = "### AI Summary";

/**
 * Merge an AI summary into a link's Rich Footnote description (linkOption
 * "Update Footnote"). Re-running replaces the previous AI section instead
 * of appending duplicates; user content above the heading is preserved.
 */
export function mergeAiSummaryIntoFootnote(description, summary) {
    const cleanSummary = String(summary || "").trim();
    const existing = String(description || "").trim();
    const section = `${AI_SUMMARY_HEADING}\n${cleanSummary}`;
    const headingIndex = existing.indexOf(AI_SUMMARY_HEADING);
    if (headingIndex === -1) {
        return existing ? `${existing}\n\n${section}` : section;
    }
    const before = existing.slice(0, headingIndex).trimEnd();
    return before ? `${before}\n\n${section}` : section;
}
