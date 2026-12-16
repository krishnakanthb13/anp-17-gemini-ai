/**
 * Gemini model catalog — standardized with anp-30-quotes (lib/constants.js).
 * `value` is the real API model id; `label` carries the free-tier limits.
 * `legacy: true` marks models that are retired or scheduled for shutdown;
 * buildModelOptions() hides them so a selection cannot hard-fail with a 404.
 */

const GEMINI_CAPABILITIES = {
    systemInstruction: true,
    jsonSchema: true,
    grounding: true,
    vision: true
};

const GEMMA_CAPABILITIES = {
    systemInstruction: true,
    jsonSchema: false,
    grounding: false,
    vision: true
};

export const GEMINI_MODELS = [
    {
        label: "Gemini 3.1 Flash Lite (15 RPM / 500 RPD) - Recommended",
        value: "gemini-3.1-flash-lite",
        capabilities: GEMINI_CAPABILITIES
    },
    {
        label: "Gemini 3.5 Flash Lite (15 RPM / 500 RPD)",
        value: "gemini-3.5-flash-lite",
        capabilities: GEMINI_CAPABILITIES
    },
    {
        label: "Gemini 4 Hydrogen (5 RPM / 20 RPD) - Newest",
        value: "gemini-4-hydrogen",
        capabilities: GEMINI_CAPABILITIES
    },
    {
        label: "Gemini 3.8 Flash (5 RPM / 20 RPD)",
        value: "gemini-3.8-flash",
        capabilities: GEMINI_CAPABILITIES
    },
    {
        label: "Gemini 3 Flash (5 RPM / 20 RPD)",
        value: "gemini-3-flash-preview",
        capabilities: GEMINI_CAPABILITIES
    },
    {
        label: "Gemma 4 31B (30 RPM / 16K TPM / 14.4K RPD)",
        value: "gemma-4-31b-it",
        capabilities: GEMMA_CAPABILITIES
    },
    {
        label: "Gemma 4 26B (30 RPM / 16K TPM / 14.4K RPD)",
        value: "gemma-4-26b-it",
        capabilities: GEMMA_CAPABILITIES
    },
    {
        label: "Gemini 3.6 Flash (5 RPM / 20 RPD) - Legacy, shutting down Jan 28 2027",
        value: "gemini-3.6-flash",
        legacy: true,
        capabilities: GEMINI_CAPABILITIES
    },
    {
        label: "Gemini 2.5 Flash Lite (10 RPM / 20 RPD) - Legacy, retired",
        value: "gemini-2.5-flash-lite",
        legacy: true,
        capabilities: GEMINI_CAPABILITIES
    }
];

export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";

/**
 * Model options for the picker. `legacy` entries are hidden (see above).
 * Optionally filter by a capability key (e.g. "grounding", "jsonSchema").
 * Returns fresh {label, value} objects on every call.
 * @param {string|null} [capability] - Required capability key, or null for all.
 */
export function buildModelOptions(capability = null) {
    return GEMINI_MODELS
        .filter((model) => !model.legacy && (!capability || model.capabilities?.[capability] !== false))
        .map(({ label, value }) => ({ label, value }));
}

export const API_KEY_SETTING = "Gemini API Key";

/**
 * Optional setting gating onPluginCall: comma/space-separated caller plugin
 * UUIDs or public source tokens. Empty/unset = onPluginCall disabled.
 */
export const TRUSTED_CALLERS_SETTING = "Trusted Plugin Callers";

/** Google Generative Language REST API base (v1beta, for grounding tools). */
export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

/** Tag applied to every response note created by this plugin. */
export const REPORT_TAG = "-reports/-gemini-ai";
