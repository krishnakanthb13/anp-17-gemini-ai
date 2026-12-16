/**
 * taskOption["Task"] and eventOption["AI Task Analysis"] — run a Gemini
 * prompt over a task's details. Saving as a new note also appends a link
 * to that note onto the task content.
 * eventOption receives only a taskUUID (calendar event popup); the task is
 * loaded with app.getTask and the same flow runs.
 */
import { DISCLAIMER, TASK_PROMPT_TYPES, SYSTEM_INSTRUCTION_FIELD, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { REPORT_TAG } from "../constants/models.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename } from "../utils/index.js";
import { generateText } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, showAiResponse } from "../api/amplenoteApi.js";

/**
 * Shared task-analysis flow for taskOption and eventOption.
 * @param {object} app - Amplenote app interface.
 * @param {object} taskInfo - Amplenote task object.
 * @returns {Promise<void>}
 */
async function runTaskAnalysis(app, taskInfo) {
    try {
        const promptResult = await app.prompt(`What do you want to do with this Task. ${DISCLAIMER}`, {
            inputs: [
                buildModelField(),
                buildPromptingTypeField(TASK_PROMPT_TYPES, "Outline reasons to accomplish this task, adding motivational quotes, affirmations, or positive reinforcements bullet points."),
                SYSTEM_INSTRUCTION_FIELD,
                ...STANDARD_EXTRA_FIELDS
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return;
        }

        const [modelVariant, promptSelect, systemInstruction, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            textSuffix: `\n\nTask Details\nTask Content: ${taskInfo.content || "None"}.\nImportant: ${taskInfo.important || "No"}.\nUrgent: ${taskInfo.urgent || "No"}.\nStartsAt: ${taskInfo.startAt || "None"}.\nEndsAt: ${taskInfo.endAt || "None"}.\nTaskScore: ${taskInfo.score || 0}`
        });

        let finalAIResponse = await generateText(app, { modelVariant, systemInstruction, prompt: promptAI });

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Copy", value: "copytxt" },
            { label: "Linked New Note", value: "newnote" }
        ]);

        if (!responseAction) { return; }

        const filename = makeResponseFilename("AI_Task_Res_");

        finalAIResponse += buildInputDetailsFooter({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            extraDetailLines: `\n\n> **Task Details**\n> Task Content: ${taskInfo.content || "None"}.\n> Important: ${taskInfo.important || "No"}.\n> Urgent: ${taskInfo.urgent || "No"}.\n> StartsAt: ${taskInfo.startAt || "None"}.\n> EndsAt: ${taskInfo.endAt || "None"}.\n> TaskScore: ${taskInfo.score || 0}`
        });

        if (responseAction === "copytxt") {
            await app.writeClipboardData(finalAIResponse);
        } else if (responseAction === "newnote") {
            const noteUUIDNew = await app.createNote(`${filename}`, [REPORT_TAG]);
            await app.insertNoteContent({ uuid: noteUUIDNew }, finalAIResponse);
            const latestTask = await app.getTask(taskInfo.uuid);
            if (!latestTask) {
                await app.alert("The response note was created, but the task no longer exists so the link could not be added.");
                return;
            }
            const taskNewContent = `${latestTask.content || ""} [${filename}](https://www.amplenote.com/notes/${noteUUIDNew})`;
            const updated = await app.updateTask(taskInfo.uuid, { content: taskNewContent });
            if (updated === false) {
                await app.alert("The response note was created, but the link could not be added to the task.");
            }
        }
    } catch (error) {
        alertGeminiError(app, error);
    }
}

/**
 * @param {object} app - Amplenote app interface.
 * @param {object} task - Amplenote task object (taskOption argument).
 * @returns {Promise<void>}
 */
export async function handleTaskAnalysis(app, task) {
    return runTaskAnalysis(app, task);
}

/**
 * eventOption: invoked from a calendar event popup with only the task UUID.
 * @param {object} app - Amplenote app interface.
 * @param {string} taskUUID - UUID of the calendar event's task.
 * @returns {Promise<void>}
 */
export async function handleEventTaskAnalysis(app, taskUUID) {
    let task;
    try {
        task = await app.getTask(taskUUID);
    } catch (error) {
        alertGeminiError(app, error);
        return;
    }
    if (!task) {
        await app.alert("Could not load that task.");
        return;
    }
    return runTaskAnalysis(app, task);
}
