/**
 * appOption["Include Multiple Notes For AI Prompting"] — concatenate up to
 * 7 selected notes (separated by #0000#) into a single Gemini prompt.
 * Note contents are fetched in parallel (Promise.all preserves note order).
 */
import { DISCLAIMER, MULTI_NOTE_PROMPT_TYPES, SYSTEM_INSTRUCTION_FIELD, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename, cleanMarkdown, truncateText } from "../utils/index.js";
import { generateText } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, showAiResponse, saveAiResponse } from "../api/amplenoteApi.js";

/** Bound per-note content sent to the model. */
const MAX_NOTE_CHARS = 50000;

/**
 * @param {object} app - Amplenote app interface.
 * @returns {Promise<void>}
 */
export async function handleMultiNote(app) {
    try {
        const notesSelection = await app.prompt(`Select the Notes, that you want to do AI analysis for. ${DISCLAIMER}`, {
            inputs: [
                { label: "Select the Note 1", type: "note" },
                { label: "Select the Note 2", type: "note" },
                { label: "Select the Note 3", type: "note" },
                { label: "Select the Note 4", type: "note" },
                { label: "Select the Note 5", type: "note" },
                { label: "Select the Note 6", type: "note" },
                { label: "Select the Note 7", type: "note" }
            ]
        });

        if (!notesSelection) {
            alertCancelled(app);
            return;
        }

        const [note1, note2, note3, note4, note5, note6, note7] = notesSelection;
        const notes = [note1, note2, note3, note4, note5, note6, note7];
        if (!notes.some(Boolean)) {
            await app.alert("No notes were selected. Nothing was sent to Gemini.");
            return;
        }

        const promptResult = await app.prompt(`What do you want to do with this Notes. ${DISCLAIMER}`, {
            inputs: [
                buildModelField(),
                buildPromptingTypeField(MULTI_NOTE_PROMPT_TYPES, "Summarize these Multiple Notes"),
                SYSTEM_INSTRUCTION_FIELD,
                ...STANDARD_EXTRA_FIELDS
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return;
        }

        const [modelVariant, promptSelect, systemInstruction, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;

        // Fetch note contents in parallel; Promise.all preserves selection order.
        const noteSections = await Promise.all(notes.map(async (note) => {
            if (!note) return "";
            const noteContent = await app.getNoteContent({ uuid: note.uuid }) || "";
            return `#0000#\n${note.name}\n${truncateText(noteContent, MAX_NOTE_CHARS)}`;
        }));
        const cleanedMarkdown = cleanMarkdown(noteSections.join(""));

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            textSuffix: `\nNote Info: Each Note is separated by #0000#\nNote Collection: ${cleanedMarkdown}`
        });

        let finalAIResponse = await generateText(app, { modelVariant, systemInstruction, prompt: promptAI });

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Copy", value: "copytxt" },
            { label: "New Note", value: "newnote" }
        ]);

        if (!responseAction) { return; }

        const filename = makeResponseFilename("AI_MultiNote_Res_");

        let sourceLines = "";
        for (let i = 0; i < notes.length; i++) {
            const note = notes[i];
            if (note) {
                sourceLines += `> note${i + 1}: ${note.name || ""}, ${note.tags || ""}\n`;
            }
        }

        finalAIResponse += buildInputDetailsFooter({
            sourceLines,
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther
        });

        await saveAiResponse(app, responseAction, filename, finalAIResponse);
    } catch (error) {
        alertGeminiError(app, error);
    }
}
