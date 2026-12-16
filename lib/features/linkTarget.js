/**
 * linkTarget — invoked when a plugin://<plugin UUID>?... link is clicked.
 * Saved General/Grounding responses contain a "Re-run" plugin link whose
 * query is a URL-encoded JSON preset {inputText, modelVariant, promptSelect};
 * linkTarget re-opens the General AI Text dialog pre-filled with it (the
 * user still confirms via the dialog). A plain-text query is treated as
 * the input text.
 */
import { handleGeneralText } from "./generalText.js";
import { buildModelOptions } from "../constants/models.js";
import { SELECTED_TEXT_PROMPT_TYPES } from "../constants/prompts.js";

/** Bounds for click-supplied presets (a shared note can carry crafted plugin:// links). */
const MAX_PRESET_INPUT_CHARS = 5000;
const MAX_PRESET_FIELD_CHARS = 2000;
const MAX_PRESET_SYSTEM_CHARS = 5000;

function cleanPresetString(value, maxChars) {
    return typeof value === "string" ? value.slice(0, maxChars) : "";
}

function sanitizePreset(preset) {
    const validModels = new Set(buildModelOptions().map(option => option.value));
    const validPromptSelects = new Set(SELECTED_TEXT_PROMPT_TYPES.map(option => option.value));
    const result = {
        inputText: cleanPresetString(preset.inputText, MAX_PRESET_INPUT_CHARS)
    };
    if (validModels.has(preset.modelVariant)) result.modelVariant = preset.modelVariant;
    if (typeof preset.promptSelect === "string" && validPromptSelects.has(preset.promptSelect)) {
        result.promptSelect = preset.promptSelect;
    }
    const optionalFields = {
        systemInstruction: MAX_PRESET_SYSTEM_CHARS,
        promptContext: MAX_PRESET_FIELD_CHARS,
        promptConstraint: MAX_PRESET_FIELD_CHARS,
        promptFormat: MAX_PRESET_FIELD_CHARS,
        promptTone: MAX_PRESET_FIELD_CHARS,
        promptOther: MAX_PRESET_FIELD_CHARS
    };
    for (const [field, maxChars] of Object.entries(optionalFields)) {
        const value = cleanPresetString(preset[field], maxChars);
        if (value) result[field] = value;
    }
    return result;
}

function parseJsonPreset(text) {
    try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch { /* not JSON */ }
    return null;
}

function presetFromParsedObject(parsed) {
    return sanitizePreset({
        inputText: parsed.inputText || parsed.text || parsed.prompt || "",
        modelVariant: parsed.modelVariant || parsed.model || undefined,
        promptSelect: parsed.promptSelect || undefined,
        systemInstruction: parsed.systemInstruction,
        promptContext: parsed.promptContext,
        promptConstraint: parsed.promptConstraint,
        promptFormat: parsed.promptFormat,
        promptTone: parsed.promptTone,
        promptOther: parsed.promptOther
    });
}

/** Pure parsing of linkTarget query args into a generalText preset. */
export function parseLinkTargetArgs(args) {
    const raw = (args || [])
        .filter(arg => arg !== undefined && arg !== null && arg !== "")
        .map(String)
        .join("?");
    if (!raw) return {};

    // Try the raw query first (some runtimes hand it over already decoded),
    // then the percent-decoded form; plain text falls through.
    const parsedRaw = parseJsonPreset(raw);
    if (parsedRaw) return presetFromParsedObject(parsedRaw);

    let decoded = raw;
    if (raw.includes("%")) {
        try { decoded = decodeURIComponent(raw); } catch { /* keep raw */ }
    }
    const parsedDecoded = parseJsonPreset(decoded);
    if (parsedDecoded) return presetFromParsedObject(parsedDecoded);

    return sanitizePreset({ inputText: decoded });
}

/**
 * @param {object} app - Amplenote app interface.
 * @param {...string} args - Query-string argument(s) from the plugin:// link.
 * @returns {Promise<void>}
 */
export async function handleLinkTarget(app, ...args) {
    const preset = parseLinkTargetArgs(args);
    if (!preset.inputText) {
        await app.alert("This Gemini plugin link carries no prompt text to run.");
        return;
    }
    return handleGeneralText(app, preset);
}
