/**
 * Pure HTML -> readable text extraction for fetched link pages.
 * Uses DOMParser when the host runtime provides it (plugin sandbox iframe /
 * embed), and falls back to regex stripping elsewhere (tests, WebView).
 */
function decodeCodePoint(code) {
    if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return "";
    try {
        return String.fromCodePoint(code);
    } catch {
        return "";
    }
}

/**
 * @param {string} html - Raw HTML document/string.
 * @returns {string} Readable extracted text ("" when nothing usable).
 */
export function extractTextFromHtml(html) {
    const raw = String(html || "");
    if (!raw.trim()) return "";

    if (typeof globalThis.DOMParser !== "undefined") {
        try {
            const doc = new globalThis.DOMParser().parseFromString(raw, "text/html");
            doc.querySelectorAll("script, style, nav, header, footer, aside, form, noscript, svg").forEach(el => el.remove());
            const root = doc.querySelector("main, article") || doc.body;
            const text = (root?.innerText || root?.textContent || "")
                .replace(/\u00a0/g, " ")
                .replace(/[ \t]+/g, " ")
                .replace(/\n{3,}/g, "\n\n")
                .trim();
            if (text) return text;
        } catch {
            // Fall through to the regex implementation.
        }
    }

    return raw
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&#(\d+);/g, (_, code) => decodeCodePoint(Number(code)))
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => decodeCodePoint(parseInt(hex, 16)))
        .replace(/&amp;/gi, "&")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * @param {string} text - Text to cap.
 * @param {number} maxLength - Maximum kept characters before truncation marker.
 * @returns {string}
 */
export function truncateText(text, maxLength) {
    const value = String(text || "");
    if (value.length <= maxLength) return value;
    return `${value.slice(0, maxLength)}\n...[truncated]`;
}
