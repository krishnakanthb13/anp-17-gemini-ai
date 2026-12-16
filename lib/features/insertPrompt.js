/**
 * insertText["Insert"] — free-topic Gemini prompt.
 * The handler awaits generation so choosing "Insert" can RETURN the clean
 * AI text to be inserted at the {expression} (return null = insert nothing).
 * Copy / New Note use the footer-annotated version, as before.
 */
import { DISCLAIMER, INSERT_PROMPT_TYPES, SYSTEM_INSTRUCTION_FIELD, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename } from "../utils/index.js";
import { generateText } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, showAiResponse, saveAiResponse } from "../api/amplenoteApi.js";

/**
 * @param {object} app - Amplenote app interface.
 * @returns {Promise<string|null>} Text to insert for "Insert", else null.
 */
export async function handleInsertPrompt(app) {
    try {
        const promptResult = await app.prompt(`What do you want to Search AI Today. ${DISCLAIMER}`, {
            inputs: [
                { label: "Input your Topic / Prompt of Interest.", placeholder: "Eg: Learning something New / I am feeling Lucky / How to use Amplenote.", type: "text" },
                buildModelField(),
                buildPromptingTypeField(INSERT_PROMPT_TYPES, "Explain or Define this text as points"),
                SYSTEM_INSTRUCTION_FIELD,
                ...STANDARD_EXTRA_FIELDS
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return null;
        }

        const [inputText, modelVariant, promptSelect, systemInstruction, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            constraintDefault: "Keep it as short as possible.",
            formatDefault: "Simple Markdown based on Prompt",
            textSuffix: `\nText: ${inputText}`
        });

        let finalAIResponse = await generateText(app, { modelVariant, systemInstruction, prompt: promptAI });

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Copy", value: "copytxt" },
            { label: "Insert", value: "insert" },
            { label: "New Note", value: "newnote" }
        ]);

        if (!responseAction) { return null; }

        // Insert the clean AI response at the cursor (no footer).
        if (responseAction === "insert") {
            return finalAIResponse;
        }

        const filename = makeResponseFilename("AI_Insert_Res_");
        finalAIResponse += buildInputDetailsFooter({
            sourceLines: `> Text: ${inputText}\n`,
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            constraintDefault: "Keep it as short as possible.",
            formatDefault: "Simple Markdown based on Prompt"
        });

        await saveAiResponse(app, responseAction, filename, finalAIResponse);
        return null;
    } catch (error) {
        alertGeminiError(app, error);
        return null;
    }
}
