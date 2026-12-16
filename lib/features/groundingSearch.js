/**
 * appOption["Grounding with Google Search (Paid*)"] — Gemini with Google
 * Search retrieval grounding (paid feature, see the in-dialog caution).
 * The collected prompting fields are included in the prompt, the response
 * text (not the raw groundingMetadata object) is saved, and any grounding
 * search queries are listed under the response.
 */
import { DISCLAIMER, SELECTED_TEXT_PROMPT_TYPES, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename } from "../utils/index.js";
import { generateGroundedText } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, showAiResponse, saveAiResponse } from "../api/amplenoteApi.js";
import { buildRerunLink } from "./generalText.js";

/**
 * @param {object} app - Amplenote app interface.
 * @returns {Promise<void>}
 */
export async function handleGroundingSearch(app) {
    try {
        const confirmResult = await app.prompt(`Caution: This is a Paid Feature: [$35 / 1K grounding requests (for up to 5K requests per day)]. For latest and additional details visit: https://ai.google.dev/pricing. ${DISCLAIMER}`, {
            inputs: [
                {
                    label: "Do you like to proceed?",
                    type: "radio",
                    options: [
                        { label: "Yes", value: "Yes" },
                        { label: "No", value: "No" }
                    ]
                }
            ]
        });

        if (!confirmResult) { return; }
        if (confirmResult !== "Yes") { return; }

        const promptResult = await app.prompt(`Do a Simple General AI Text Search. ${DISCLAIMER}`, {
            inputs: [
                { label: "Input / Paste your Text to be sent to Gemini AI for Text Generation", placeholder: "Eg: Tell me about Amplenote note taking methods.", type: "text" },
                buildModelField(undefined, "grounding"),
                buildPromptingTypeField(SELECTED_TEXT_PROMPT_TYPES, "Summarize this text"),
                // No "AI System Instructions" field in this handler (as originally)
                ...STANDARD_EXTRA_FIELDS
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return;
        }

        const [inputText, modelVariant, promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;

        if (!String(inputText || "").trim()) {
            await app.alert("Please enter some text to send to Gemini.");
            return;
        }

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            textSuffix: `\nText: ${inputText}`
        });

        const { text, groundingQueries } = await generateGroundedText(app, { modelVariant, prompt: promptAI });
        let finalAIResponse = text;
        if (Array.isArray(groundingQueries) && groundingQueries.length) {
            finalAIResponse += `\n\nGrounding Searches: ${groundingQueries.join(", ")}`;
        }

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Copy", value: "copytxt" },
            { label: "New Note", value: "newnote" }
        ]);

        if (!responseAction) { return; }

        const filename = makeResponseFilename("AI_GSearch_Res_");

        finalAIResponse += buildInputDetailsFooter({
            sourceLines: `> Text: ${inputText}\n`,
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            extraDetailLines: buildRerunLink(app.context?.pluginUUID, { inputText, modelVariant, promptSelect })
        });

        await saveAiResponse(app, responseAction, filename, finalAIResponse);
    } catch (error) {
        alertGeminiError(app, error);
    }
}
