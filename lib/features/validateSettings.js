/**
 * validateSettings — runs when plugin settings are saved. Requires the
 * "Gemini API Key" setting to be present (every flow in this plugin needs
 * it); returns an error list to block an invalid save, falsy when valid.
 */
import { getApiKey } from "../api/amplenoteApi.js";

/**
 * @param {object} app - Amplenote app interface (limited during validation).
 * @param {object} settings - Settings object that was saved.
 * @returns {Array<string>|null} Error strings, or null when valid.
 */
export function validateGeminiSettings(app, settings) {
    if (!getApiKey(settings || app?.settings)) {
        return ["Gemini API Key is required. Add a Google AI Studio API key in the plugin settings (setting: Gemini API Key)."];
    }
    return null;
}
