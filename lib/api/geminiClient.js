/**
 * Google Gemini REST client (generativelanguage.googleapis.com).
 *
 * Migrated from the @google/generative-ai SDK (previously dynamic-imported
 * from esm.run) so no third-party JavaScript executes in the plugin
 * sandbox — only data requests to Google with the user's own API key.
 * Pattern standardized with anp-30-quotes (lib/api/gemini.js): header key
 * auth, abort timeout, text-part extraction, retry on transient failures.
 */
import { GEMINI_BASE_URL, DEFAULT_GEMINI_MODEL } from "../constants/models.js";
import { getApiKey } from "./amplenoteApi.js";

const GEMINI_TIMEOUT_MS = 45000;
const GEMINI_RETRY_ATTEMPTS = 2;
const GEMINI_RETRY_DELAY_MS = 800;
const ERROR_MESSAGE_MAX_LENGTH = 300;

/** Grounding dynamic-retrieval threshold (0.7, as in the original plugin). */
const GROUNDING_DYNAMIC_THRESHOLD = 0.7;

const RETRYABLE_STATUSES = new Set([0, 429, 500, 502, 503, 504]);

/**
 * Safety settings applied to every request — standardized with anp-30-quotes
 * (models.md: block low and above, four categories).
 * @returns {Array<object>} Fresh safety-settings array for the REST body.
 */
export function buildSafetySettings() {
    return [
        { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_LOW_AND_ABOVE" },
        { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_LOW_AND_ABOVE" },
        { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_LOW_AND_ABOVE" },
        { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_LOW_AND_ABOVE" }
    ];
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function describeError(status, data) {
    const apiMessage = String(data?.error?.message || "").slice(0, ERROR_MESSAGE_MAX_LENGTH);
    const blocked = String(data?.promptFeedback?.blockReason || "").slice(0, ERROR_MESSAGE_MAX_LENGTH);
    if (status === 401) {
        return 'Gemini rejected the API key. Check the "Gemini API Key" setting in the plugin note.';
    }
    if (status === 403) {
        if (apiMessage) return `Gemini denied access (403): ${apiMessage}`;
        return 'Gemini denied access (403). The API key may lack permission for this model/feature, or billing may not be enabled for it.';
    }
    if (status === 429) {
        return "Gemini rate limit reached. Wait a moment or switch to a model with a higher free-tier limit.";
    }
    if (blocked) {
        return `Gemini blocked this request (${blocked}). Try a different prompt or model.`;
    }
    if (apiMessage) {
        return `Gemini error ${status}: ${apiMessage}`;
    }
    return `Gemini request failed with status ${status}.`;
}

function errorWithStatus(message, status) {
    const error = new Error(message);
    error.status = status;
    return error;
}

/**
 * Extracts all non-thought text parts from a generateContent response.
 * @param {object} data - Parsed API response.
 * @returns {string} Concatenated text content ("" when absent).
 */
export function extractResponseText(data) {
    const parts = data?.candidates?.[0]?.content?.parts || [];
    return parts
        .filter((part) => typeof part?.text === "string" && part?.thought !== true)
        .map((part) => part.text)
        .join("")
        .trim();
}

function describeEmptyResponse(data) {
    const reason = String(data?.candidates?.[0]?.finishReason || "").slice(0, ERROR_MESSAGE_MAX_LENGTH);
    if (reason === "MAX_TOKENS") {
        return "Gemini hit the output token limit before finishing. Try again or pick a model with a larger budget.";
    }
    if (["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"].includes(reason)) {
        return `Gemini blocked this response (${reason}). Try a different prompt or model.`;
    }
    if (reason === "MALFORMED_FUNCTION_CALL") {
        return "Gemini produced a malformed function call. Try again or switch models.";
    }
    return "Gemini returned an empty response. Try a different prompt or model.";
}

/**
 * @param {string|Array<string|object>} prompt - Text prompt or REST parts
 *   (strings become text parts; objects like {inlineData} pass through).
 * @returns {Array<object>} REST content parts.
 */
function normalizeParts(prompt) {
    if (typeof prompt === "string") return [{ text: prompt }];
    if (Array.isArray(prompt)) {
        return prompt
            .filter((part) => part !== null && part !== undefined)
            .map((part) => typeof part === "string" ? { text: part } : part);
    }
    return [{ text: String(prompt ?? "") }];
}

async function postGenerateContent(app, { modelVariant, prompt, systemInstruction, safetySettings, generationConfig, tools }) {
    const apiKey = getApiKey(app?.settings);
    if (!apiKey) {
        throw errorWithStatus('No Gemini API key configured. Add a "Gemini API Key" setting to the plugin note.', 401);
    }

    const url = `${GEMINI_BASE_URL}/models/${encodeURIComponent(modelVariant)}:generateContent`;
    const body = { contents: [{ role: "user", parts: normalizeParts(prompt) }] };
    if (systemInstruction) {
        body.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
    }
    if (safetySettings) {
        body.safetySettings = safetySettings;
    }
    if (generationConfig) {
        body.generationConfig = generationConfig;
    }
    if (tools) {
        body.tools = tools;
    }

    let lastError = null;
    for (let attempt = 1; attempt <= GEMINI_RETRY_ATTEMPTS; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
        try {
            let response;
            try {
                response = await fetch(url, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "x-goog-api-key": apiKey
                    },
                    body: JSON.stringify(body),
                    signal: controller.signal
                });
            } catch (err) {
                if (err?.name === "AbortError") {
                    const timeoutError = errorWithStatus(`Gemini did not respond within ${Math.round(GEMINI_TIMEOUT_MS / 1000)}s. Try again or pick a faster model.`, 504);
                    timeoutError.code = "TIMEOUT";
                    throw timeoutError;
                }
                throw errorWithStatus(err?.message ? `Could not reach Gemini: ${String(err.message).slice(0, ERROR_MESSAGE_MAX_LENGTH)}` : "Could not reach Gemini.", 0);
            }

            let data = null;
            try {
                data = await response.json();
            } catch {
                data = null; // Non-JSON body; handled by the status/empty checks below.
            }

            if (!response.ok) {
                const apiError = errorWithStatus(describeError(response.status, data), response.status);
                const retryAfter = Number(response.headers?.get?.("retry-after"));
                if (Number.isFinite(retryAfter) && retryAfter > 0) {
                    apiError.retryAfterMs = Math.min(retryAfter * 1000, 5000);
                }
                throw apiError;
            }
            if (data?.promptFeedback?.blockReason) {
                throw errorWithStatus(describeError(response.status, data), response.status);
            }
            return data;
        } catch (err) {
            lastError = err;
            const status = err?.status ?? 0;
            if (err?.code === "TIMEOUT" || !RETRYABLE_STATUSES.has(status) || attempt >= GEMINI_RETRY_ATTEMPTS) {
                throw err;
            }
            await delay(err?.retryAfterMs ?? GEMINI_RETRY_DELAY_MS * attempt);
        } finally {
            clearTimeout(timer);
        }
    }
    throw lastError;
}

/**
 * Standard text generation.
 * @param {object} app - Amplenote app interface (settings source).
 * @param {object} params - {modelVariant?, prompt, systemInstruction?, safetySettings?}.
 *   prompt may be a string or REST parts array (e.g. text + inlineData image).
 * @returns {Promise<string>} Generated text.
 */
export async function generateText(app, { modelVariant = DEFAULT_GEMINI_MODEL, prompt, systemInstruction, safetySettings = buildSafetySettings() }) {
    const data = await postGenerateContent(app, { modelVariant, prompt, systemInstruction, safetySettings });
    const text = extractResponseText(data);
    if (!text) {
        throw errorWithStatus(describeEmptyResponse(data), 200);
    }
    return text;
}

/**
 * JSON-schema text generation (responseMimeType: application/json).
 * @param {object} app - Amplenote app interface (settings source).
 * @param {object} params - {modelVariant?, prompt, schema, systemInstruction?}.
 * @returns {Promise<string>} Raw JSON text (callers parse/validate it).
 */
export async function generateJsonText(app, { modelVariant = DEFAULT_GEMINI_MODEL, prompt, schema, systemInstruction }) {
    const data = await postGenerateContent(app, {
        modelVariant,
        prompt,
        systemInstruction,
        safetySettings: buildSafetySettings(),
        generationConfig: { responseMimeType: "application/json", responseSchema: schema }
    });
    const text = extractResponseText(data);
    if (!text) {
        throw errorWithStatus(describeEmptyResponse(data), 200);
    }
    return text;
}

/**
 * Grounded generation (Google Search retrieval tool). Safety settings are
 * intentionally not sent here, matching the original SDK behavior.
 * @param {object} app - Amplenote app interface (settings source).
 * @param {object} params - {modelVariant?, prompt}.
 * @returns {Promise<{text: string, groundingQueries: Array<string>}>}
 */
export async function generateGroundedText(app, { modelVariant = DEFAULT_GEMINI_MODEL, prompt }) {
    const data = await postGenerateContent(app, {
        modelVariant,
        prompt,
        tools: [{
            googleSearchRetrieval: {
                dynamicRetrievalConfig: {
                    mode: "MODE_DYNAMIC",
                    dynamicThreshold: GROUNDING_DYNAMIC_THRESHOLD
                }
            }
        }]
    });
    const text = extractResponseText(data);
    if (!text) {
        throw errorWithStatus(describeEmptyResponse(data), 200);
    }
    const queries = data?.candidates?.[0]?.groundingMetadata?.webSearchQueries;
    return { text, groundingQueries: Array.isArray(queries) ? queries : [] };
}

/**
 * Schema for "Note Name Tag" results (list of {name, tag} items).
 * @returns {object} REST response schema.
 */
export function buildNoteNameTagSchema() {
    return {
        description: "List of items with names and tags",
        type: "array",
        items: {
            type: "object",
            properties: {
                name: {
                    type: "string",
                    description: "Name of the item",
                    nullable: true
                },
                tag: {
                    type: "string",
                    description: "Tag associated with the item",
                    nullable: true
                }
            }
            // required: ["name"], // Make "name" required, "tag" optional
        }
    };
}

/**
 * One-shot text generation with no UI. Used by onPluginCall and the chat
 * embed's onEmbedCall so other plugins/embeds can reuse this plugin's key.
 * @param {object} app - Amplenote app interface.
 * @param {object} params - {prompt, modelVariant?, systemInstruction?}.
 * @returns {Promise<string>} Generated text.
 */
export async function askGemini(app, { prompt, modelVariant = DEFAULT_GEMINI_MODEL, systemInstruction }) {
    return generateText(app, { prompt, modelVariant, systemInstruction });
}
