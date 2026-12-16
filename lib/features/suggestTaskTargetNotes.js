/**
 * suggestTaskTargetNotes {check, run} — when the user adds a task, rank the
 * candidate target notes by relevance to the task content using Gemini.
 * Candidates are the handles Amplenote already suggests (capped at 25 for
 * the prompt); results are validated against that set, unranked candidates
 * keep their original order afterwards, and any failure returns the
 * original order untouched. Rankings are cached in-memory per task text
 * so repeated invocations for the same task do not re-bill the API.
 */
import { DEFAULT_GEMINI_MODEL } from "../constants/models.js";
import { getApiKey } from "../api/amplenoteApi.js";
import { generateJsonText } from "../api/geminiClient.js";
import { UNTRUSTED_CONTENT_INSTRUCTION, UNTRUSTED_CONTENT_REMINDER } from "../utils/index.js";

const MAX_CANDIDATES_FOR_PROMPT = 25;
/** Session cache bound — oldest entry evicted first (Map insertion order). */
const MAX_CACHE_ENTRIES = 50;
const rankingCache = new Map();

function cacheRanking(cacheKey, rankedUUIDs) {
    if (rankingCache.size >= MAX_CACHE_ENTRIES) {
        rankingCache.delete(rankingCache.keys().next().value);
    }
    rankingCache.set(cacheKey, rankedUUIDs);
}

function uuidOf(handle) {
    return typeof handle === "string" ? handle : handle?.uuid;
}

function assembleRanked(handles, rankedUUIDs) {
    const byUUID = new Map();
    for (const handle of handles) {
        const uuid = uuidOf(handle);
        if (uuid && !byUUID.has(uuid)) byUUID.set(uuid, handle);
    }
    const ranked = [];
    for (const uuid of rankedUUIDs || []) {
        if (byUUID.has(uuid)) {
            ranked.push(byUUID.get(uuid));
            byUUID.delete(uuid);
        }
    }
    return [...ranked, ...byUUID.values()];
}

export const suggestTaskTargetNotes = {
    check(app) {
        return !!getApiKey(app?.settings);
    },

    async run(app, task, suggestedNoteHandles) {
        const handles = Array.isArray(suggestedNoteHandles) ? suggestedNoteHandles : [];
        if (!handles.length || !getApiKey(app.settings || {})) return handles;

        const candidates = handles
            .map(handle => ({ handle, uuid: uuidOf(handle) }))
            .filter(entry => entry.uuid)
            .slice(0, MAX_CANDIDATES_FOR_PROMPT);
        if (!candidates.length) return handles;

        const candidateSignature = candidates.map(entry => {
            const handle = entry.handle;
            const name = typeof handle === "object" ? (handle?.name || "") : "";
            const tags = typeof handle === "object" && Array.isArray(handle?.tags) ? handle.tags.join(",") : "";
            return `${entry.uuid}:${name}:${tags}`;
        }).join("|");
        const cacheKey = `${task?.content || ""}||${candidateSignature}`;
        if (rankingCache.has(cacheKey)) {
            return assembleRanked(handles, rankingCache.get(cacheKey));
        }

        try {
            const schema = { type: "array", items: { type: "string" } };

            const candidateLines = candidates.map(({ handle, uuid }) => {
                const name = typeof handle === "object" ? (handle.name || "(untitled)") : uuid;
                const tags = typeof handle === "object" && Array.isArray(handle.tags) ? handle.tags.join(", ") : "";
                return `- ${uuid} | ${name} | tags: ${tags}`;
            });
            const promptAI = [
                UNTRUSTED_CONTENT_INSTRUCTION,
                "Rank these Amplenote notes by relevance to the task being added. Most relevant first.",
                `Task: ${task?.content || ""}`,
                "",
                "Candidate notes (uuid | name | tags):",
                candidateLines.join("\n"),
                "",
                UNTRUSTED_CONTENT_REMINDER,
                "Return only a JSON array of the candidate uuids, ordered most relevant first. Include every uuid exactly once."
            ].join("\n");

            const rawText = await generateJsonText(app, { modelVariant: DEFAULT_GEMINI_MODEL, prompt: promptAI, schema });
            const parsed = JSON.parse(rawText);
            if (!Array.isArray(parsed)) return handles;

            const rankedUUIDs = parsed
                .filter(uuid => typeof uuid === "string")
                .map(uuid => uuid.trim())
                .filter(Boolean);
            cacheRanking(cacheKey, rankedUUIDs);
            return assembleRanked(handles, rankedUUIDs);
        } catch (error) {
            console.error("suggestTaskTargetNotes: Gemini ranking failed, keeping original order:", error);
            return handles;
        }
    }
};
