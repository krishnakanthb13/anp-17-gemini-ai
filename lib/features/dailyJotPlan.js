/**
 * dailyJotOption["Plan Today"] — plan the day (by energy level) and insert
 * the result into the current Daily Jot note, or save it as a new note.
 *
 * Saving as a new note also appends a link to that note into the Daily Jot.
 * The Jot's UUID comes straight from the invoked noteHandle (previously a
 * fragile filterNotes lookup whose first result was taken unguarded).
 */
import { DISCLAIMER, ENERGY_LEVELS, DAILY_JOT_PROMPT_TYPES, SYSTEM_INSTRUCTION_FIELD, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { REPORT_TAG } from "../constants/models.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename } from "../utils/index.js";
import { generateText } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, showAiResponse } from "../api/amplenoteApi.js";

/**
 * @param {object} app - Amplenote app interface.
 * @param {object} noteHandle - The invoked Daily Jot note handle.
 * @returns {Promise<void>}
 */
export async function handleDailyJotPlan(app, noteHandle) {
    try {
        const currentNoteUUID = typeof noteHandle === "string" ? noteHandle : noteHandle?.uuid;
        if (!currentNoteUUID) {
            await app.alert("Could not determine the current Daily Jot note.");
            return;
        }

        const promptResult = await app.prompt(`What do you want to Search AI Today. ${DISCLAIMER}`, {
            inputs: [
                { label: "Input your Task / Plan For Today.", placeholder: "Eg: Cleaning my Cupboard, Rest Day, Movie Time, Family Time, Self-reflecting Day", type: "text" },
                buildModelField(),
                {
                    label: "Energy Levels",
                    type: "select",
                    options: ENERGY_LEVELS,
                    value: "Normal - Calm, Relaxed"
                },
                buildPromptingTypeField(DAILY_JOT_PROMPT_TYPES, "Outline a detailed plan for the entire day in point format for the rest of the day."),
                SYSTEM_INSTRUCTION_FIELD,
                ...STANDARD_EXTRA_FIELDS
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return;
        }

        const [inputText, modelVariant, energyLevels, promptSelect, systemInstruction, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;

        const now = new Date();
        const filename = makeResponseFilename("AI_2DaysJot_Res_", now);

        let finalAIResponse = `**Gemini Ai: ${filename}**\n\n`;

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            energyLevels,
            constraintDefault: "Keep it as short as possible.",
            formatDefault: "Simple Markdown based on Prompt",
            textSuffix: `\nCurrent Time: ${now}.\nTask or Plan: ${inputText}. P.S.: The response is to dive deep into a task or plan for the day, consider the energy levels too, and give an affirmation based on task, plan and energy levels.`
        });

        finalAIResponse += await generateText(app, { modelVariant, systemInstruction, prompt: promptAI });

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Copy", value: "copytxt" },
            { label: "Insert", value: "insert" },
            { label: "New Note", value: "newnote" }
        ]);

        if (!responseAction) { return; }

        if (responseAction === "insert") {
            await app.insertNoteContent({ uuid: currentNoteUUID }, finalAIResponse, { atEnd: true });
            return;
        }

        const footer = buildInputDetailsFooter({
            sourceLines: `> Text: ${inputText}\n`,
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            energyLevels,
            constraintDefault: "Keep it as short as possible.",
            formatDefault: "Simple Markdown based on Prompt"
        });
        const savedResponse = finalAIResponse + footer;

        if (responseAction === "copytxt") {
            await app.writeClipboardData(savedResponse);
        } else if (responseAction === "newnote") {
            const noteUUIDNew = await app.createNote(`${filename}`, [REPORT_TAG]);
            await app.insertNoteContent({ uuid: noteUUIDNew }, savedResponse);
            const newNoteLink = `- [${filename}](https://www.amplenote.com/notes/${noteUUIDNew})`;
            await app.insertNoteContent({ uuid: currentNoteUUID }, newNoteLink, { atEnd: true });
        }
    } catch (error) {
        alertGeminiError(app, error);
    }
}
