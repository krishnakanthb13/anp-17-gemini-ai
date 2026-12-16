/**
 * Pure helpers for suggestScheduledTasks: heuristic slot-finding (shown
 * progressively while Gemini thinks) and validation of Gemini's proposals.
 * All timestamps are Unix seconds (Amplenote convention).
 */

const DAY_START_HOUR = 6;
const DAY_END_HOUR = 22;
const DEFAULT_DURATION_SEC = 3600;
const MAX_DURATION_SEC = 8 * 3600;
const QUARTER_HOUR_SEC = 900;
/** Cap applied to model-provided suggestion explanations. */
const EXPLANATION_MAX_LENGTH = 300;

/**
 * @param {number} ts - Unix seconds.
 * @returns {number} ts rounded up to the next quarter hour.
 */
export function alignUpToQuarterHour(ts) {
    return Math.ceil(ts / QUARTER_HOUR_SEC) * QUARTER_HOUR_SEC;
}

/**
 * Next timestamp >= ts that falls in local daytime hours [6, 22).
 * @param {number} ts - Unix seconds.
 * @returns {number} Unix seconds at/after ts within daytime hours.
 */
export function nextDaytime(ts) {
    const date = new Date(ts * 1000);
    const hour = date.getHours();
    if (hour >= DAY_START_HOUR && hour < DAY_END_HOUR) return ts;
    const next = new Date(date);
    if (hour < DAY_START_HOUR) {
        next.setHours(DAY_START_HOUR, 0, 0, 0);
    } else {
        next.setDate(next.getDate() + 1);
        next.setHours(DAY_START_HOUR, 0, 0, 0);
    }
    return Math.round(next.getTime() / 1000);
}

function daytimeEnd(ts) {
    const date = new Date(ts * 1000);
    date.setHours(DAY_END_HOUR, 0, 0, 0);
    return Math.round(date.getTime() / 1000);
}

/**
 * Duration of a task in seconds: its existing schedule if set, else 1 hour (clamped).
 * @param {object} task - Amplenote task (may be nullish).
 * @param {number} [fallback] - Duration when the task has no valid schedule.
 * @returns {number} Duration in seconds.
 */
export function taskDurationSec(task, fallback = DEFAULT_DURATION_SEC) {
    if (task?.startAt != null && task?.endAt != null && task.endAt > task.startAt) {
        return Math.min(Math.max(task.endAt - task.startAt, QUARTER_HOUR_SEC), MAX_DURATION_SEC);
    }
    return fallback;
}

/**
 * Busy intervals [{startAt, endAt}] from scheduled tasks (unscheduled/odd entries skipped).
 * @param {Array<object>} tasks - Amplenote tasks.
 * @returns {Array<{startAt: number, endAt: number}>} Sorted busy intervals.
 */
export function busyIntervalsOf(tasks) {
    return (tasks || [])
        .filter(task => task?.startAt != null && task?.endAt != null && task.endAt > task.startAt)
        .map(task => ({ startAt: task.startAt, endAt: task.endAt }))
        .sort((a, b) => a.startAt - b.startAt);
}

/**
 * First start >= earliest where [start, start+duration) fits before latest without overlapping busy.
 * @param {Array<{startAt: number, endAt: number}>} busy - Busy intervals.
 * @param {number} earliest - Earliest acceptable start (Unix seconds).
 * @param {number} latest - Latest acceptable end (Unix seconds).
 * @param {number} durationSec - Required slot length in seconds.
 * @returns {number|null} Slot start, or null when nothing fits.
 */
export function findFreeSlot(busy, earliest, latest, durationSec) {
    let candidate = earliest;
    const sorted = [...busy].sort((a, b) => a.startAt - b.startAt);
    for (const interval of sorted) {
        if (candidate + durationSec <= interval.startAt) return candidate;
        if (candidate < interval.endAt) candidate = interval.endAt;
    }
    return candidate + durationSec <= latest ? candidate : null;
}

function compareForScheduling(a, b) {
    const deadlineA = a.deadline || Number.POSITIVE_INFINITY;
    const deadlineB = b.deadline || Number.POSITIVE_INFINITY;
    if (deadlineA !== deadlineB) return deadlineA - deadlineB;
    if (!!a.urgent !== !!b.urgent) return a.urgent ? -1 : 1;
    if (!!a.important !== !!b.important) return a.important ? -1 : 1;
    return (b.score || 0) - (a.score || 0);
}

/**
 * Instant heuristic suggestions: earliest daytime free slot per task,
 * ordered by deadline/urgency/importance/score. Used as the progressive
 * display while Gemini computes its own suggestions.
 */
export function buildHeuristicSuggestions({ schedulableTasks, scheduledTasks, startAt, endAt, nowSec, maxSuggestions = 10 }) {
    if (!Array.isArray(schedulableTasks) || !schedulableTasks.length || !endAt) return [];
    const busy = busyIntervalsOf(scheduledTasks);
    const earliest = Math.max(startAt || 0, alignUpToQuarterHour(nowSec || Math.round(Date.now() / 1000)));
    const ordered = [...schedulableTasks].filter(task => task?.uuid).sort(compareForScheduling);
    const suggestions = [];

    for (const task of ordered) {
        if (suggestions.length >= maxSuggestions) break;
        const durationSec = taskDurationSec(task);
        const latest = task.deadline ? Math.min(endAt, task.deadline) : endAt;
        let candidate = earliest;
        let slot = null;
        for (let attempt = 0; attempt < 40 && candidate < latest; attempt++) {
            candidate = nextDaytime(candidate);
            slot = findFreeSlot(busy, candidate, latest, durationSec);
            if (slot === null) break;
            if (slot + durationSec <= daytimeEnd(slot)) break;
            candidate = slot + durationSec;
            slot = null;
        }
        if (slot === null) continue;
        busy.push({ startAt: slot, endAt: slot + durationSec });
        busy.sort((a, b) => a.startAt - b.startAt);
        suggestions.push({
            startAt: slot,
            endAt: slot + durationSec,
            taskUUID: task.uuid,
            explanation: "Earliest open daytime slot (heuristic — Gemini suggestions incoming).",
            geminiSuggestion: false
        });
    }
    return suggestions;
}

/**
 * Validate/normalize Gemini-proposed suggestions. Drops unknown tasks,
 * out-of-window times, and overlaps (against scheduled tasks and earlier
 * accepted proposals). Returns at most maxSuggestions, sorted by startAt.
 */
export function validateGeminiSuggestions(raw, { candidateUUIDs, scheduledTasks, startAt, endAt, maxSuggestions = 10, tasksByUUID, nowSec = Math.round(Date.now() / 1000) }) {
    if (!Array.isArray(raw)) return [];
    const windowStart = Number.isFinite(startAt) ? startAt : nowSec;
    const windowEnd = Number.isFinite(endAt) ? endAt : Number.POSITIVE_INFINITY;
    const busy = [...busyIntervalsOf(scheduledTasks)];
    const valid = [];
    const seenTaskUUIDs = new Set();

    for (const item of raw) {
        if (valid.length >= maxSuggestions) break;
        const taskUUID = item?.taskUUID;
        if (!taskUUID || !candidateUUIDs?.has(taskUUID)) continue;
        if (seenTaskUUIDs.has(taskUUID)) continue;
        const suggestionStart = Number(item?.startAt);
        if (!Number.isFinite(suggestionStart) || !Number.isInteger(suggestionStart)) continue;
        if (suggestionStart < windowStart || suggestionStart >= windowEnd) continue;
        const startHour = new Date(suggestionStart * 1000).getHours();
        if (startHour < DAY_START_HOUR || startHour >= DAY_END_HOUR) continue;

        const task = tasksByUUID instanceof Map ? tasksByUUID.get(taskUUID) : tasksByUUID?.[taskUUID];
        const durationSec = taskDurationSec(task);
        if (task?.deadline && suggestionStart >= task.deadline) continue;

        let suggestionEnd;
        const rawEnd = Number(item?.endAt);
        if (item?.endAt != null && item?.endAt !== "" && Number.isFinite(rawEnd) && Number.isInteger(rawEnd)
            && rawEnd > suggestionStart && rawEnd <= windowEnd) {
            suggestionEnd = rawEnd;
        }
        const effectiveEnd = suggestionEnd !== undefined ? suggestionEnd : suggestionStart + durationSec;
        if (effectiveEnd > windowEnd) continue;
        if (effectiveEnd > daytimeEnd(suggestionStart)) continue;
        if (busy.some(interval => suggestionStart < interval.endAt && effectiveEnd > interval.startAt)) continue;

        const suggestion = {
            startAt: suggestionStart,
            taskUUID,
            explanation: String(item?.explanation || "").slice(0, EXPLANATION_MAX_LENGTH),
            geminiSuggestion: true
        };
        if (suggestionEnd !== undefined) suggestion.endAt = suggestionEnd;
        valid.push(suggestion);
        seenTaskUUIDs.add(taskUUID);
        busy.push({ startAt: suggestionStart, endAt: effectiveEnd });
    }
    return valid.sort((a, b) => a.startAt - b.startAt);
}
