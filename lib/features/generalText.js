/**
 * appOption["General AI Text Generation"] — free-text prompt entered by the user.
 * Accepts an optional preset ({inputText, modelVariant, promptSelect}) used
 * by linkTarget to pre-fill the dialog from a plugin:// re-run link.
 * Saved responses include such a re-run link when the plugin UUID is known.
 */
import { DISCLAIMER, SELECTED_TEXT_PROMPT_TYPES, SYSTEM_INSTRUCTION_FIELD, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename } from "../utils/index.js";
import { generateText } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, showAiResponse, saveAiResponse } from "../api/amplenoteApi.js";

/**
 * plugin:// link that re-opens this dialog pre-filled (handled by linkTarget).
 * @param {string} pluginUUID - This plugin's note UUID (app.context.pluginUUID).
 * @param {object} preset - {inputText, modelVariant, promptSelect} dialog preset.
 * @returns {string} Footer line with the re-run link, or "" when unknown.
 */
export function buildRerunLink(pluginUUID, preset) {
    if (!pluginUUID) return "";
    const encoded = encodeURIComponent(JSON.stringify(preset))
        .replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    return `\n> Re-run: [Gemini AI](plugin://${pluginUUID}?${encoded})`;
}

function withValue(field, value) {
    return value ? { ...field, value } : field;
}

/**
 * @param {object} app - Amplenote app interface.
 * @param {object} [preset] - Optional dialog preset from linkTarget.
 * @returns {Promise<void>}
 */
export async function handleGeneralText(app, preset = {}) {
    try {
        const extraFieldValues = [
            preset.promptContext, preset.promptConstraint, preset.promptFormat, preset.promptTone, preset.promptOther
        ];
        const promptResult = await app.prompt(`Do a Simple General AI Text Search. ${DISCLAIMER}`, {
            inputs: [
                {
                    label: "Input / Paste your Text to be sent to Gemini AI for Text Generation",
                    placeholder: "Eg: Tell me about Amplenote note taking methods.",
                    type: "text",
                    ...(preset.inputText ? { value: preset.inputText } : {})
                },
                buildModelField(preset.modelVariant),
                buildPromptingTypeField(SELECTED_TEXT_PROMPT_TYPES, preset.promptSelect || "Summarize this text"),
                withValue(SYSTEM_INSTRUCTION_FIELD, preset.systemInstruction),
                ...STANDARD_EXTRA_FIELDS.map((field, index) => withValue(field, extraFieldValues[index]))
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return;
        }

        const [inputText, modelVariant, promptSelect, systemInstruction, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;

        if (!String(inputText || "").trim()) {
            await app.alert("Please enter some text to send to Gemini.");
            return;
        }

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            textSuffix: `\nText: ${inputText}`
        });

        let finalAIResponse = await generateText(app, { modelVariant, systemInstruction, prompt: promptAI });

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Copy", value: "copytxt" },
            { label: "New Note", value: "newnote" }
        ]);

        if (!responseAction) { return; }

        const filename = makeResponseFilename("AI_General_Res_");

        finalAIResponse += buildInputDetailsFooter({
            sourceLines: `> Text: ${inputText}\n`,
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            extraDetailLines: buildRerunLink(app.context?.pluginUUID, {
                inputText, modelVariant, promptSelect, systemInstruction,
                promptContext, promptConstraint, promptFormat, promptTone, promptOther
            })
        });

        await saveAiResponse(app, responseAction, filename, finalAIResponse);
    } catch (error) {
        alertGeminiError(app, error);
    }
}
