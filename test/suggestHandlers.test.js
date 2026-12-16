import { jest } from "@jest/globals";
import { suggestScheduledTasks } from "../lib/features/suggestScheduledTasks.js";
import { suggestTaskTargetNotes } from "../lib/features/suggestTaskTargetNotes.js";

const sec = (d) => Math.round(d.getTime() / 1000);
const at = (day, h = 0, min = 0) => sec(new Date(2026, 11, day, h, min, 0));
const WINDOW = { startAt: at(14), endAt: at(17), nowSec: at(14, 8) };
const KEY_SETTINGS = { "Gemini API Key": "test-key" };

function stubGeminiJson(payload) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }),
    headers: { get: () => null }
  });
  return global.fetch;
}

describe("suggestScheduledTasks.check — Happy Path + Regression", () => {
  it("hides the Suggest button when no API key is configured", () => {
    expect(suggestScheduledTasks.check({ settings: {} }, { previousSuggestions: [] })).toBe(false);
  });

  it("hides after 3 dismissals, shows before that (regression: previousSuggestions handling)", () => {
    const dismissed = (n) => Array.from({ length: n }, () => ({ decision: "dismissed", suggestion: { taskUUID: "x" } }));
    expect(suggestScheduledTasks.check({ settings: KEY_SETTINGS }, { previousSuggestions: dismissed(3) })).toBe(false);
    expect(suggestScheduledTasks.check({ settings: KEY_SETTINGS }, { previousSuggestions: dismissed(2) })).toBe(true);
    expect(suggestScheduledTasks.check({ settings: KEY_SETTINGS }, { previousSuggestions: [] })).toBe(true);
  });
});

describe("suggestScheduledTasks.run — Happy Path (heuristic fallback)", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  const tasks = [
    { uuid: "t1", content: "First", urgent: true },
    { uuid: "t2", content: "Second" }
  ];

  it("without an API key returns heuristic suggestions and pushes them progressively", async () => {
    const setScheduledTasks = jest.fn().mockResolvedValue(undefined);
    const app = { settings: {}, context: { setScheduledTasks } };
    global.fetch = jest.fn();
    const out = await suggestScheduledTasks.run(app, {
      ...WINDOW, previousSuggestions: [], schedulableTasks: tasks, scheduledTasks: []
    });
    expect(out).toHaveLength(2);
    expect(out.every((s) => s.geminiSuggestion === false)).toBe(true);
    expect(setScheduledTasks).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ taskUUID: "t1" })]));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("never re-suggests dismissed tasks (regression)", async () => {
    const app = { settings: {}, context: {} };
    const out = await suggestScheduledTasks.run(app, {
      ...WINDOW,
      previousSuggestions: [{ decision: "dismissed", suggestion: { taskUUID: "t1" } }],
      schedulableTasks: tasks, scheduledTasks: []
    });
    expect(out.map((s) => s.taskUUID)).toEqual(["t2"]);
  });

  it("returns [] when nothing is schedulable", async () => {
    const app = { settings: KEY_SETTINGS, context: {} };
    expect(await suggestScheduledTasks.run(app, { ...WINDOW, previousSuggestions: [], schedulableTasks: [], scheduledTasks: [] })).toEqual([]);
  });
});

describe("suggestScheduledTasks.run — Gemini Path + Error Handling", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  const tasks = [
    { uuid: "t1", content: "First" },
    { uuid: "t2", content: "Second" }
  ];
  const scheduled = [{ uuid: "busy", content: "Busy", startAt: at(14, 9), endAt: at(14, 10) }];

  it("validates Gemini proposals: unknown/overlap/out-of-window dropped", async () => {
    const app = { settings: KEY_SETTINGS, context: {} };
    stubGeminiJson([
      { taskUUID: "t1", startAt: at(14, 11), endAt: at(14, 12), explanation: "morning slot" },
      { taskUUID: "ghost", startAt: at(14, 13) },
      { taskUUID: "t2", startAt: at(14, 9, 30), endAt: at(14, 10, 30) },
      { taskUUID: "t2", startAt: at(18, 9) }
    ]);
    const out = await suggestScheduledTasks.run(app, {
      ...WINDOW, previousSuggestions: [], schedulableTasks: tasks, scheduledTasks: scheduled
    });
    expect(out).toHaveLength(2);
    expect(out.find((s) => s.taskUUID === "t1")).toMatchObject({ geminiSuggestion: true, explanation: "morning slot" });
    // Partial Gemini result: t2 is filled by a non-overlapping heuristic suggestion.
    expect(out.find((s) => s.taskUUID === "t2")).toMatchObject({ geminiSuggestion: false });
  });

  it("keeps heuristic fallback for all tasks when Gemini returns nothing valid", async () => {
    const app = { settings: KEY_SETTINGS, context: {} };
    stubGeminiJson([{ taskUUID: "ghost", startAt: at(14, 11) }]);
    const out = await suggestScheduledTasks.run(app, {
      ...WINDOW, previousSuggestions: [], schedulableTasks: tasks, scheduledTasks: scheduled
    });
    expect(out).toHaveLength(2);
    expect(out.every((s) => s.geminiSuggestion === false)).toBe(true);
  });

  it("falls back to heuristic suggestions when Gemini fails", async () => {
    const app = { settings: KEY_SETTINGS, context: {} };
    global.fetch = jest.fn().mockResolvedValue({
      ok: false, status: 400,
      json: async () => ({ error: { message: "bad" } }),
      headers: { get: () => null }
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    const out = await suggestScheduledTasks.run(app, {
      ...WINDOW, previousSuggestions: [], schedulableTasks: tasks, scheduledTasks: scheduled
    });
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((s) => s.geminiSuggestion === false)).toBe(true);
  });
});

describe("suggestTaskTargetNotes — Happy Path + Regression", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  const handles = [
    { uuid: "n1", name: "Cats", tags: ["pets"] },
    { uuid: "n2", name: "Work", tags: [] }
  ];
  const keyApp = () => ({ settings: KEY_SETTINGS });

  it("check requires an API key", () => {
    expect(suggestTaskTargetNotes.check({ settings: {} })).toBe(false);
    expect(suggestTaskTargetNotes.check({ settings: KEY_SETTINGS })).toBe(true);
  });

  it("without a key returns the original handles untouched (same reference)", async () => {
    const out = await suggestTaskTargetNotes.run({ settings: {} }, { content: "feed cat" }, handles);
    expect(out).toBe(handles);
  });

  it("ranks candidates via Gemini and caches the ranking", async () => {
    const fetchMock = stubGeminiJson(["n2", "n1"]);
    const out = await suggestTaskTargetNotes.run(keyApp(), { content: "feed the cat tonight" }, handles);
    expect(out.map((h) => h.uuid)).toEqual(["n2", "n1"]);
    const out2 = await suggestTaskTargetNotes.run(keyApp(), { content: "feed the cat tonight" }, handles);
    expect(out2.map((h) => h.uuid)).toEqual(["n2", "n1"]);
    expect(fetchMock).toHaveBeenCalledTimes(1); // cache hit on second run
  });

  it("filters unknown uuids from model output and appends the rest in original order", async () => {
    stubGeminiJson(["n1", "bogus-uuid"]);
    const out = await suggestTaskTargetNotes.run(keyApp(), { content: "clean the litter box" }, handles);
    expect(out.map((h) => h.uuid)).toEqual(["n1", "n2"]);
  });

  it("any Gemini failure returns the original order (regression: passthrough)", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("network down"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    const out = await suggestTaskTargetNotes.run(keyApp(), { content: "a completely different task xyz" }, handles);
    expect(out).toBe(handles);
  });

  it("re-ranks when candidate names/tags change (cache key includes metadata)", async () => {
    const fetchMock = stubGeminiJson(["n1", "n2"]);
    const content = "task for cache metadata test zzz";
    await suggestTaskTargetNotes.run(keyApp(), { content }, handles);
    const renamed = [
      { uuid: "n1", name: "Cats Renamed", tags: ["pets"] },
      { uuid: "n2", name: "Work", tags: [] }
    ];
    await suggestTaskTargetNotes.run(keyApp(), { content }, renamed);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
