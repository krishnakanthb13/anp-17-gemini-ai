/**
 * replaceText["Selected Text"] — prompt for an action on the selected text,
 * generate via Gemini, then Replace the selection (returns the text), or
 * Copy / save as a new note. Returns null to leave the selection unchanged.
 */
import { DISCLAIMER, SELECTED_TEXT_PROMPT_TYPES, SYSTEM_INSTRUCTION_FIELD, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename, truncateText } from "../utils/index.js";
import { generateText } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, showAiResponse, saveAiResponse } from "../api/amplenoteApi.js";

/** Bound selected-text content sent to the model. */
const MAX_SELECTION_CHARS = 100000;

/**
 * @param {object} app - Amplenote app interface.
 * @param {string} text - The currently selected text.
 * @returns {Promise<string|null>} Replacement text for "Replace", else null.
 */
export async function handleSelectedText(app, text) {
    try {
        const promptResult = await app.prompt(`What do you want to do with this selected Text. ${DISCLAIMER}`, {
            inputs: [
                buildModelField(),
                buildPromptingTypeField(SELECTED_TEXT_PROMPT_TYPES, "Summarize this text"),
                SYSTEM_INSTRUCTION_FIELD,
                ...STANDARD_EXTRA_FIELDS
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return null;
        }

        const [modelVariant, promptSelect, systemInstruction, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            textSuffix: `\nText: ${truncateText(text, MAX_SELECTION_CHARS)}`
        });

        let finalAIResponse = await generateText(app, { modelVariant, systemInstruction, prompt: promptAI });

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Replace", value: "replace" },
            { label: "Copy", value: "copytxt" },
            { label: "New Note", value: "newnote" }
        ]);

        if (!responseAction) { return null; }

        // Replace the selected text with the clean AI response (no footer).
        if (responseAction === "replace") {
            return finalAIResponse;
        }

        const filename = makeResponseFilename("AI_Text_Res_");
        finalAIResponse += buildInputDetailsFooter({
            sourceLines: `> Text: ${text}\n`,
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther
        });

        await saveAiResponse(app, responseAction, filename, finalAIResponse);
        return null;
    } catch (error) {
        alertGeminiError(app, error);
        return null;
    }
}
