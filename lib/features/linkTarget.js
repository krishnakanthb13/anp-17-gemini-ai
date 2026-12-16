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

/** Bounds for click-supplied presets (a shared note can carry crafted plugin:// links). */
const MAX_PRESET_INPUT_CHARS = 5000;

function sanitizePreset(preset) {
    const validModels = new Set(buildModelOptions().map(option => option.value));
    return {
        inputText: String(preset.inputText || "").slice(0, MAX_PRESET_INPUT_CHARS),
        modelVariant: validModels.has(preset.modelVariant) ? preset.modelVariant : undefined,
        promptSelect: preset.promptSelect || undefined
    };
}

/** Pure parsing of linkTarget query args into a generalText preset. */
export function parseLinkTargetArgs(args) {
    const raw = (args || [])
        .filter(arg => arg !== undefined && arg !== null && arg !== "")
        .map(String)
        .join("?");
    if (!raw) return {};

    let decoded = raw;
    try { decoded = decodeURIComponent(raw); } catch { /* keep raw */ }

    try {
        const parsed = JSON.parse(decoded);
        if (parsed && typeof parsed === "object") {
            return sanitizePreset({
                inputText: String(parsed.inputText || parsed.text || parsed.prompt || ""),
                modelVariant: parsed.modelVariant || parsed.model || undefined,
                promptSelect: parsed.promptSelect || undefined
            });
        }
    } catch { /* not JSON — plain text below */ }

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
