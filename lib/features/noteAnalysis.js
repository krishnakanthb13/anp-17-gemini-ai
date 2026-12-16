/**
 * noteOption["Note"] — run a Gemini prompt over a note's cleaned markdown.
 */
import { DISCLAIMER, NOTE_PROMPT_TYPES, SYSTEM_INSTRUCTION_FIELD, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename, truncateText } from "../utils/index.js";
import { generateText } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, showAiResponse, saveAiResponse, getCleanedNoteContent } from "../api/amplenoteApi.js";

/** Bound note content sent to the model. */
const MAX_NOTE_CHARS = 100000;

/**
 * @param {object} app - Amplenote app interface.
 * @param {string} noteUUID - UUID of the note invoked on.
 * @returns {Promise<void>}
 */
export async function handleNoteAnalysis(app, noteUUID) {
    try {
        const promptResult = await app.prompt(`What do you want to do with this Note. ${DISCLAIMER}`, {
            inputs: [
                buildModelField(),
                buildPromptingTypeField(NOTE_PROMPT_TYPES, "Summarize this text"),
                SYSTEM_INSTRUCTION_FIELD,
                ...STANDARD_EXTRA_FIELDS
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return;
        }

        const [modelVariant, promptSelect, systemInstruction, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;

        // Fetch and clean markdown content from the note
        const cleanedMarkdown = await getCleanedNoteContent(app, noteUUID);

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            textSuffix: `\nText: ${truncateText(cleanedMarkdown, MAX_NOTE_CHARS)}`
        });

        let finalAIResponse = await generateText(app, { modelVariant, systemInstruction, prompt: promptAI });

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Copy", value: "copytxt" },
            { label: "New Note", value: "newnote" }
        ]);

        if (!responseAction) { return; }

        const filename = makeResponseFilename("AI_Note_Res_");

        finalAIResponse += buildInputDetailsFooter({
            sourceLines: `> Note: ${noteUUID}\n`,
            // Preserved exactly from original (no space after "Context:")
            promptLine: `> Prompt: ${promptSelect}.\n> Context:${promptContext || "None"}.\n> Constraint: ${promptConstraint || "None"}.\n> Format: ${promptFormat || "Markdown"}.\n> Tone: ${promptTone || "None"}.\n> Additional Details: ${promptOther || "None"}.`
        });

        await saveAiResponse(app, responseAction, filename, finalAIResponse);
    } catch (error) {
        alertGeminiError(app, error);
    }
}
