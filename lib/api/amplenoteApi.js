/**
 * Amplenote `app.*` wrappers shared by the feature handlers.
 * (The only modules besides the entry point that may reference `app`.)
 */
import { CANCELLED_MESSAGE } from "../constants/prompts.js";
import { API_KEY_SETTING, REPORT_TAG } from "../constants/models.js";
import { cleanMarkdown } from "../utils/markdown.js";

/** Cap applied to error text shown in alerts. */
const ERROR_MESSAGE_MAX_LENGTH = 300;
/** app.insertNoteContent throws above this size; fail with a clear message first. */
const MAX_NOTE_CONTENT_CHARS = 100000;

function safeAlert(app, message) {
    try {
        return Promise.resolve(app.alert(message)).catch(() => {});
    } catch {
        return Promise.resolve();
    }
}

/**
 * Read a setting by name (case-insensitive per the plugin docs).
 * @param {object} settings - Settings object to read from.
 * @param {string} settingName - Setting name to look up.
 * @returns {string} Trimmed setting value, or "" when unset.
 */
export function getSettingValue(settings, settingName) {
    if (!settings || typeof settings !== "object") return "";
    const wanted = String(settingName).toLowerCase();
    for (const [key, value] of Object.entries(settings)) {
        if (key.toLowerCase() === wanted) return value == null ? "" : String(value).trim();
    }
    return "";
}

/**
 * Read the Gemini API key from a settings object (app.settings or the object
 * handed to validateSettings).
 * @param {object} settings - Settings object to read from.
 * @returns {string} Trimmed API key, or "" when unset.
 */
export function getApiKey(settings) {
    return getSettingValue(settings, API_KEY_SETTING);
}

/**
 * "Operation has been cancelled..." alert (called without await, as originally).
 * @param {object} app - Amplenote app interface.
 * @returns {void}
 */
export function alertCancelled(app) {
    return safeAlert(app, CANCELLED_MESSAGE);
}

/**
 * Surface a Gemini/library failure to the user (the original handlers only
 * console.error'd, leaving the user staring at a dialog that did nothing).
 * @param {object} app - Amplenote app interface.
 * @param {*} error - The caught error.
 * @returns {Promise<void>}
 */
export function alertGeminiError(app, error) {
    console.error("Gemini AI failed:", error);
    const message = String(error?.message || error || "Unknown error").slice(0, ERROR_MESSAGE_MAX_LENGTH);
    return safeAlert(app, `Gemini AI failed: ${message}`);
}

/**
 * Fetch a note's markdown and strip comments/<mark>/blank lines.
 * @param {object} app - Amplenote app interface.
 * @param {string} noteUUID - UUID of the note to read.
 * @returns {Promise<string>} Cleaned markdown.
 */
export async function getCleanedNoteContent(app, noteUUID) {
    const markdown = await app.getNoteContent({ uuid: noteUUID });
    return cleanMarkdown(markdown);
}

/**
 * Present the AI response with Copy / New Note actions and return the
 * chosen action value. Action lists differ per handler, so they are passed in.
 * @param {object} app - Amplenote app interface.
 * @param {string} finalAIResponse - Response text to show.
 * @param {Array<object>} actions - Alert action buttons ({label, value}).
 * @returns {Promise<string|undefined>} Chosen action value, or undefined if dismissed.
 */
export async function showAiResponse(app, finalAIResponse, actions) {
    return app.alert(`Gemini AI Response: ${finalAIResponse}`, { actions });
}

/**
 * Standard response handling: copy to clipboard, or save as a new tagged note and navigate to it.
 * @param {object} app - Amplenote app interface.
 * @param {string} actionResult - "copytxt" or "newnote".
 * @param {string} filename - New-note name (for "newnote").
 * @param {string} finalAIResponse - Response text to save.
 * @returns {Promise<void>}
 */
export async function saveAiResponse(app, actionResult, filename, finalAIResponse) {
    if (actionResult === "copytxt") {
        await app.writeClipboardData(finalAIResponse);
    } else if (actionResult === "newnote") {
        if (String(finalAIResponse || "").length > MAX_NOTE_CONTENT_CHARS) {
            throw new Error(`Response is too large to save as a note (>${MAX_NOTE_CONTENT_CHARS} characters).`);
        }
        const noteUUIDNew = await app.createNote(`${filename}`, [REPORT_TAG]);
        await app.insertNoteContent({ uuid: noteUUIDNew }, finalAIResponse);
        await app.navigate(`https://www.amplenote.com/notes/${noteUUIDNew}`);
    }
}
