/**
 * Network fetching for linkOption page content and imageOption image bytes.
 *
 * Plugin code runs in a sandboxed iframe/WebView, so fetches are subject to
 * CORS. Strategy: try a direct fetch first (works for CORS-permissive hosts),
 * then fall back to Amplenote's CORS proxy (works only for its allowlisted
 * hosts — which include images.amplenote.com and the attachment S3 buckets,
 * i.e. exactly where Amplenote note images live). All failures degrade
 * gracefully to null; callers fall back to OCR/footnote text.
 */
import { extractTextFromHtml, truncateText } from "../utils/webText.js";

export const CORS_PROXY_URL = "https://plugins.amplenote.com/cors-proxy";

export const LINK_PAGE_TIMEOUT_MS = 12000;
export const LINK_PAGE_MAX_CHARS = 12000;
/** Raw page-body byte cap, enforced while streaming (before text extraction). */
export const LINK_PAGE_MAX_BYTES = 2 * 1024 * 1024;
/** Keep inline image payloads comfortably under Gemini's request limit. */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;

const MIME_BY_EXTENSION = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp"
};

/**
 * @param {*} value - Candidate URL.
 * @returns {boolean} True when value parses as an http(s) URL.
 */
export function isHttpUrl(value) {
    try {
        const url = new URL(String(value || ""));
        return url.protocol === "http:" || url.protocol === "https:";
    } catch {
        return false;
    }
}

function isPrivateIpv4(hostname) {
    const parts = hostname.split(".");
    if (parts.length !== 4 || parts.some(part => !/^\d{1,3}$/.test(part))) return false;
    const octets = parts.map(Number);
    if (octets.some(octet => octet > 255)) return false;
    const [a, b, c] = octets;
    return a === 0 || a === 10 || a === 127
        || (a === 100 && b >= 64 && b <= 127)
        || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 168)
        || (a === 169 && b === 254)
        || (a === 198 && (b === 18 || b === 19))
        || (a === 192 && b === 0 && c === 0)
        || a >= 224;
}

/**
 * True for http(s) URLs whose host is not a private/local target (loopback,
 * LAN, link-local, .local/.internal suffixes, IPv6 loopback/ULA/link-local).
 * Guards the user-initiated link/image fetches against intranet requests from
 * crafted shared-note links. DNS names resolving to private IPs (rebinding)
 * cannot be ruled out client-side; browser Private-Network-Access also applies.
 * @param {*} value - Candidate URL.
 * @returns {boolean}
 */
export function isPublicHttpUrl(value) {
    if (!isHttpUrl(value)) return false;
    let hostname;
    try {
        const url = new URL(String(value));
        if (url.username || url.password) return false;
        hostname = url.hostname.toLowerCase().replace(/\.+$/, "");
    } catch {
        return false;
    }
    if (!hostname || hostname === "localhost") return false;
    if (hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".home") || hostname.endsWith(".lan")) return false;
    const bare = hostname.replace(/^\[|\]$/g, "");
    if (bare === "::" || bare === "::1") return false;
    if (bare.startsWith("::ffff:")) return false;
    if (bare.startsWith("fe80:") || /^f[cd][0-9a-f]{2}:/i.test(bare) || /^ff/i.test(bare)) return false;
    if (!bare.includes(".") && bare.includes(":")) {
        // Expanded all-zero loopback/unspecified forms (e.g. 0:0:0:0:0:0:0:1).
        const groups = bare.split(":");
        if (groups.every(group => /^0+$/.test(group))) return false;
        if (groups.slice(0, -1).every(group => /^0+$/.test(group)) && groups[groups.length - 1] === "1") return false;
    }
    return !isPrivateIpv4(bare);
}

/**
 * @param {string} url - URL to inspect.
 * @returns {string|null} MIME type guessed from the URL extension, or null.
 */
export function mimeTypeFromUrl(url) {
    const match = String(url || "").split("?")[0].match(/\.([a-z0-9]+)$/i);
    return match ? (MIME_BY_EXTENSION[match[1].toLowerCase()] || null) : null;
}

/**
 * True for mime types the Gemini vision API accepts as inline data.
 * @param {string} mimeType - MIME type to check (parameters tolerated).
 * @returns {boolean}
 */
export function isSupportedImageMimeType(mimeType) {
    let type = String(mimeType || "").split(";")[0].trim().toLowerCase();
    if (type === "image/jpg") type = "image/jpeg";
    return ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(type);
}

function sniffImageMimeType(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
    if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
    return null;
}

async function fetchWithTimeout(url, { timeoutMs = LINK_PAGE_TIMEOUT_MS, ...init } = {}) {
    if (typeof AbortController === "undefined") return fetch(url, init);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

function proxyUrlFor(url) {
    const proxy = new URL(CORS_PROXY_URL);
    proxy.searchParams.set("apiurl", url);
    return proxy.toString();
}

/**
 * Direct fetch (HTTPS targets only — certificate-validated public hosts),
 * then CORS-proxy fetch. Plain-HTTP targets go through the proxy only,
 * whose server-side allowlist governs them. Returns a Response or null.
 */
async function fetchWithFallbacks(url, init) {
    if (String(url).startsWith("https://")) {
        try {
            const response = await fetchWithTimeout(url, init);
            // The direct request reached the server; don't mask its HTTP error with a proxy retry.
            return response.ok ? response : null;
        } catch {
            // Network/CORS failure — try the proxy below.
        }
    }
    try {
        const response = await fetchWithTimeout(proxyUrlFor(url), init);
        return response.ok ? response : null;
    } catch {
        return null;
    }
}

/**
 * Read a response body with a hard byte cap (streaming when supported), so
 * oversized pages/images are rejected during download, not after allocation.
 * @param {Response} response - Fetch response.
 * @param {number} maxBytes - Maximum accepted body size in bytes.
 * @returns {Promise<ArrayBuffer|null>} Body bytes, or null when over the cap.
 */
async function readBytesWithCap(response, maxBytes) {
    const declared = Number(response.headers?.get?.("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) return null;

    if (!response.body?.getReader) {
        const buffer = await response.arrayBuffer();
        return buffer && buffer.byteLength <= maxBytes ? buffer : null;
    }

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
                try { await reader.cancel(); } catch { /* best-effort cancel */ }
                return null;
            }
            chunks.push(value);
        }
    } catch (error) {
        try { await reader.cancel(); } catch { /* best-effort cancel */ }
        throw error;
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return merged.buffer;
}

function decodeBytes(buffer) {
    if (typeof globalThis.TextDecoder !== "undefined") {
        return new globalThis.TextDecoder().decode(buffer);
    }
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i += BASE64_CHUNK_SIZE) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + BASE64_CHUNK_SIZE));
    }
    return binary;
}

/**
 * Fetch a web page's readable text (HTML stripped), or null when the page
 * cannot be fetched from the sandbox (CORS/non-allowlisted host/offline).
 * @param {string} url - Page URL to fetch.
 * @returns {Promise<string|null>} Extracted page text (capped), or null.
 */
export async function fetchPageText(url) {
    if (!isPublicHttpUrl(url)) return null;
    const response = await fetchWithFallbacks(url, {
        headers: { "Accept": "text/html, text/plain, */*" }
    });
    if (!response) return null;
    try {
        const buffer = await readBytesWithCap(response, LINK_PAGE_MAX_BYTES);
        if (!buffer) return null;
        const body = decodeBytes(buffer);
        const contentType = response.headers?.get?.("content-type") || "";
        const isHtml = contentType.includes("html") || /^\s*<(?:!doctype|html)/i.test(body);
        const text = isHtml ? extractTextFromHtml(body) : String(body || "").trim();
        return text ? truncateText(text, LINK_PAGE_MAX_CHARS) : null;
    } catch {
        return null;
    }
}

/**
 * Fetch image bytes for Gemini vision. Returns {data: base64, mimeType} or
 * null (unfetchable, oversized, or an unsupported image type — e.g. SVG/HEIC).
 * @param {string} src - Image URL to fetch.
 * @returns {Promise<{data: string, mimeType: string}|null>}
 */
export async function fetchImageBytesAsBase64(src) {
    if (!isPublicHttpUrl(src)) return null;
    const response = await fetchWithFallbacks(src, {});
    if (!response) return null;
    try {
        const buffer = await readBytesWithCap(response, IMAGE_MAX_BYTES);
        if (!buffer || buffer.byteLength === 0) return null;
        const headerMime = (response.headers?.get?.("content-type") || "").split(";")[0].trim().toLowerCase();
        const sniffedMime = sniffImageMimeType(buffer);
        let mimeType = sniffedMime
            || (isSupportedImageMimeType(headerMime) ? headerMime : mimeTypeFromUrl(src));
        if (mimeType === "image/jpg") mimeType = "image/jpeg";
        if (!isSupportedImageMimeType(mimeType)) return null;
        if (!sniffedMime && headerMime.includes("html")) return null;
        return { data: arrayBufferToBase64(buffer), mimeType };
    } catch {
        return null;
    }
}

/** Bytes per chunk when base64-encoding without Buffer (stack safety). */
const BASE64_CHUNK_SIZE = 0x8000;

/**
 * ArrayBuffer -> base64, chunked to avoid call-stack limits on large images.
 * @param {ArrayBuffer} buffer - Bytes to encode.
 * @returns {string} Base64 string.
 */
export function arrayBufferToBase64(buffer) {
    if (typeof globalThis.Buffer !== "undefined") {
        return globalThis.Buffer.from(buffer).toString("base64");
    }
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i += BASE64_CHUNK_SIZE) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + BASE64_CHUNK_SIZE));
    }
    return globalThis.btoa(binary);
}
