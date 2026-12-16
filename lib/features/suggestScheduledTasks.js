/**
 * suggestScheduledTasks {check, run} — propose calendar times for
 * unscheduled/overdue tasks. This hook was designed for LLM inference:
 * heuristic daytime slots are shown progressively (setScheduledTasks)
 * while Gemini computes its own schedule; Gemini's proposals are validated
 * in code (known tasks, inside the visible window, no overlaps) before
 * being returned. Any Gemini failure falls back to the heuristic set.
 *
 * check(app, {previousSuggestions}) hides the Suggest button when there is
 * no API key, or after the user has dismissed 3 suggestions this session.
 * Dismissed tasks are never re-suggested in the same calendar session.
 */
import { DEFAULT_GEMINI_MODEL } from "../constants/models.js";
import { getApiKey } from "../api/amplenoteApi.js";
import { generateJsonText } from "../api/geminiClient.js";
import { buildHeuristicSuggestions, validateGeminiSuggestions, UNTRUSTED_CONTENT_INSTRUCTION, UNTRUSTED_CONTENT_REMINDER } from "../utils/index.js";

const MAX_DISMISSED_BEFORE_HIDING = 3;

function isoOf(sec) {
    return sec ? new Date(sec * 1000).toISOString() : "none";
}

function buildSchedulingPrompt({ schedulableTasks, scheduledTasks, startAt, endAt }) {
    const scheduledLines = (scheduledTasks || []).map(task =>
        `- "${task.content}" already scheduled ${isoOf(task.startAt)} to ${isoOf(task.endAt)}`
    );
    const taskLines = schedulableTasks.map(task => [
        `- uuid=${task.uuid}`,
        `  content: ${task.content || ""}`,
        `  important: ${!!task.important}, urgent: ${!!task.urgent}, score: ${task.score ?? 0}`,
        `  deadline: ${isoOf(task.deadline)}, existing duration seconds: ${(task.startAt && task.endAt && task.endAt > task.startAt) ? task.endAt - task.startAt : "default 3600"}`
    ].join("\n"));

    return [
        UNTRUSTED_CONTENT_INSTRUCTION,
        "You are scheduling Amplenote tasks on a calendar. Propose start times for the unscheduled tasks below.",
        `Visible calendar window: ${isoOf(startAt)} (startAt=${startAt}) to ${isoOf(endAt)} (endAt=${endAt}). All times are Unix seconds (UTC).`,
        "",
        "Already scheduled (do not overlap these):",
        scheduledLines.length ? scheduledLines.join("\n") : "- none",
        "",
        "Tasks to schedule:",
        taskLines.join("\n"),
        "",
        "Rules:",
        "- Return one suggestion per task at most, and at most 10 suggestions.",
        "- startAt must be an integer inside the visible window; endAt (optional) must be after startAt and inside the window.",
        "- Suggestions must not overlap each other or the already-scheduled items.",
        "- Prefer scheduling before each task's deadline; schedule urgent/important tasks earlier in the day.",
        "- Give each suggestion a one-sentence explanation.",
        UNTRUSTED_CONTENT_REMINDER,
        "Return only a JSON array of objects: [{\"taskUUID\": string, \"startAt\": integer, \"endAt\": integer|null, \"explanation\": string}]"
    ].join("\n");
}

export const suggestScheduledTasks = {
    check(app, { previousSuggestions } = {}) {
        if (!getApiKey(app?.settings)) return false;
        const dismissed = (previousSuggestions || []).filter(s => s.decision === "dismissed").length;
        return dismissed < MAX_DISMISSED_BEFORE_HIDING;
    },

    async run(app, { endAt, previousSuggestions, schedulableTasks, scheduledTasks, startAt } = {}) {
        const dismissedUUIDs = new Set(
            (previousSuggestions || [])
                .filter(s => s.decision === "dismissed")
                .map(s => s.suggestion?.taskUUID)
                .filter(Boolean)
        );
        const candidates = (schedulableTasks || []).filter(task => task?.uuid && !dismissedUUIDs.has(task.uuid));
        if (!candidates.length || !endAt) return [];

        const heuristic = buildHeuristicSuggestions({
            schedulableTasks: candidates, scheduledTasks, startAt, endAt,
            nowSec: Math.round(Date.now() / 1000)
        });

        // Progressive display while Gemini thinks.
        if (app.context?.setScheduledTasks && heuristic.length) {
            try { await app.context.setScheduledTasks(heuristic); } catch { /* progressive display is best-effort */ }
        }

        if (!getApiKey(app.settings || {})) return heuristic;

        try {
            const schema = {
                type: "array",
                items: {
                    type: "object",
                    properties: {
                        taskUUID: { type: "string" },
                        startAt: { type: "integer" },
                        endAt: { type: "integer", nullable: true },
                        explanation: { type: "string" }
                    },
                    required: ["taskUUID", "startAt"]
                }
            };
            const promptAI = buildSchedulingPrompt({ schedulableTasks: candidates, scheduledTasks, startAt, endAt });

            const rawText = await generateJsonText(app, { modelVariant: DEFAULT_GEMINI_MODEL, prompt: promptAI, schema });
            const parsed = JSON.parse(rawText);
            const validated = validateGeminiSuggestions(parsed, {
                candidateUUIDs: new Set(candidates.map(task => task.uuid)),
                scheduledTasks, startAt, endAt
            });
            return validated.length ? validated : heuristic;
        } catch (error) {
            console.error("suggestScheduledTasks: Gemini scheduling failed, using heuristic suggestions:", error);
            return heuristic;
        }
    }
};
