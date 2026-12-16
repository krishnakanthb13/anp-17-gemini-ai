/**
 * onPluginCall / onEmbedCall — headless Gemini generation service.
 *
 * Other installed plugins can call this plugin via app.callPlugin({uuid},
 * {prompt, model?, systemInstruction?}) (or a plain prompt string) and get
 * back the generated text (or {error}). The chat embed's onEmbedCall uses
 * the same generation core; it wraps the result as {text} / {error} for
 * the embed page.
 */
import { DEFAULT_GEMINI_MODEL, TRUSTED_CALLERS_SETTING, buildModelOptions } from "../constants/models.js";
import { askGemini } from "../api/geminiClient.js";
import { getSettingValue } from "../api/amplenoteApi.js";

/** Abuse bounds for headless generation (any installed plugin / the embed can call): */
const MAX_PROMPT_CHARS = 20000;
const MAX_SYSTEM_INSTRUCTION_CHARS = 10000;
const RATE_LIMIT_MAX_CALLS = 30;
const RATE_LIMIT_WINDOW_MS = 60000;
const ERROR_MAX_CHARS = 300;
const generationTimestamps = [];

/** Sliding-window limiter; counts attempts (successful or not). */
function isRateLimited(nowMs = Date.now()) {
    while (generationTimestamps.length && nowMs - generationTimestamps[0] > RATE_LIMIT_WINDOW_MS) {
        generationTimestamps.shift();
    }
    if (generationTimestamps.length >= RATE_LIMIT_MAX_CALLS) return true;
    generationTimestamps.push(nowMs);
    return false;
}

function resolveModelVariant(value) {
    const valid = new Set(buildModelOptions().map(option => option.value));
    if (typeof value === "string" && valid.has(value)) return value;
    return DEFAULT_GEMINI_MODEL;
}

function firstNonEmptyString(...values) {
    for (const value of values) {
        if (typeof value === "string" && value) return value;
    }
    return "";
}

function extractRequest(payload) {
    if (typeof payload === "string") return { prompt: payload };
    if (payload && typeof payload === "object") {
        const systemInstruction = payload.systemInstruction == null
            ? undefined
            : String(payload.systemInstruction).slice(0, MAX_SYSTEM_INSTRUCTION_CHARS);
        return {
            prompt: firstNonEmptyString(payload.prompt, payload.text, payload.inputText),
            modelVariant: resolveModelVariant(payload.modelVariant ?? payload.model),
            systemInstruction
        };
    }
    return { prompt: "" };
}

/**
 * onPluginCall is deny-by-default: the caller (plugin UUID or public source
 * token, supplied by the Amplenote runtime) must be listed in the
 * "Trusted Plugin Callers" setting (comma/space-separated). The chat
 * embed's onEmbedCall is exempt — it is this plugin's own UI.
 * @param {object} app - Amplenote app interface.
 * @param {object} sourcePlugin - Calling plugin identity ({uuid, source}).
 * @returns {boolean}
 */
function isTrustedCaller(app, sourcePlugin) {
    const allowed = getSettingValue(app?.settings, TRUSTED_CALLERS_SETTING)
        .split(/[\s,]+/)
        .filter(Boolean);
    if (!allowed.length) return false;
    const callerUuid = typeof sourcePlugin?.uuid === "string" ? sourcePlugin.uuid.toLowerCase() : null;
    if (callerUuid && allowed.some(entry => entry.toLowerCase() === callerUuid)) return true;
    return typeof sourcePlugin?.source === "string" && allowed.includes(sourcePlugin.source);
}

async function runGeneration(app, payload) {
    const { prompt, modelVariant, systemInstruction } = extractRequest(payload);
    if (typeof prompt !== "string" || !prompt.trim()) {
        return { error: "Expected a prompt string or {prompt, model?, systemInstruction?}." };
    }
    if (prompt.length > MAX_PROMPT_CHARS) {
        return { error: `Prompt exceeds the ${MAX_PROMPT_CHARS}-character limit for plugin/embed calls.` };
    }
    if (isRateLimited()) {
        return { error: `Rate limit exceeded (${RATE_LIMIT_MAX_CALLS} generations per minute). Try again shortly.` };
    }
    try {
        const text = await askGemini(app, { prompt, modelVariant, systemInstruction });
        return { text };
    } catch (error) {
        return { error: String(error?.message || error).slice(0, ERROR_MAX_CHARS) };
    }
}

/**
 * Other plugins: app.callPlugin({uuid: <this plugin>}, {prompt, ...}) → text | {error}.
 * @param {object} app - Amplenote app interface.
 * @param {object} sourcePlugin - Calling plugin identity ({uuid, source}).
 * @param {...*} args - First arg: prompt string or {prompt, model?, systemInstruction?}.
 * @returns {Promise<string|{error: string}>}
 */
export async function handlePluginCall(app, sourcePlugin, ...args) {
    if (!isTrustedCaller(app, sourcePlugin)) {
        return { error: `onPluginCall is disabled for this caller. Add its UUID or source token to the "${TRUSTED_CALLERS_SETTING}" setting.` };
    }
    const result = await runGeneration(app, args[0]);
    return result.error ? result : result.text;
}

/**
 * Chat embed: window.callAmplenotePlugin({prompt, model?}) → {text} | {error}.
 * @param {object} app - Amplenote app interface.
 * @param {...*} args - First arg: {prompt, model?} from the embed page.
 * @returns {Promise<{text: string}|{error: string}>}
 */
export async function handleGeminiEmbedCall(app, ...args) {
    return runGeneration(app, args[0]);
}
