/**
 * Gemini model catalog — standardized with anp-30-quotes (lib/constants.js).
 * `value` is the real API model id; `label` carries the free-tier limits.
 * `legacy: true` marks models that are retired or scheduled for shutdown;
 * buildModelOptions() hides them so a selection cannot hard-fail with a 404.
 */

export const GEMINI_MODELS = [
    {
        label: "Gemini 3.1 Flash Lite (15 RPM / 500 RPD) - Recommended",
        value: "gemini-3.1-flash-lite"
    },
    {
        label: "Gemini 3.5 Flash Lite (15 RPM / 500 RPD)",
        value: "gemini-3.5-flash-lite"
    },
    {
        label: "Gemini 4 Hydrogen (5 RPM / 20 RPD) - Newest",
        value: "gemini-4-hydrogen"
    },
    {
        label: "Gemini 3.8 Flash (5 RPM / 20 RPD)",
        value: "gemini-3.8-flash"
    },
    {
        label: "Gemini 3 Flash (5 RPM / 20 RPD)",
        value: "gemini-3-flash-preview"
    },
    {
        label: "Gemma 4 31B (30 RPM / 16K TPM / 14.4K RPD)",
        value: "gemma-4-31b-it"
    },
    {
        label: "Gemma 4 26B (30 RPM / 16K TPM / 14.4K RPD)",
        value: "gemma-4-26b-it"
    },
    {
        label: "Gemini 3.6 Flash (5 RPM / 20 RPD) - Legacy, shutting down Jan 28 2027",
        value: "gemini-3.6-flash",
        legacy: true
    },
    {
        label: "Gemini 2.5 Flash Lite (10 RPM / 20 RPD) - Legacy, retired",
        value: "gemini-2.5-flash-lite",
        legacy: true
    }
];

export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";

/**
 * Model options for the picker. `legacy` entries are hidden (see above).
 * Returns fresh {label, value} objects on every call.
 */
export function buildModelOptions() {
    return GEMINI_MODELS.filter((model) => !model.legacy).map(({ label, value }) => ({ label, value }));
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
