import { jest } from "@jest/globals";
import { handleDailyJotPlan } from "../lib/features/dailyJotPlan.js";

function createMockApp(overrides = {}) {
  return {
    settings: { "Gemini API Key": "test-key" },
    prompt: jest.fn(),
    alert: jest.fn().mockResolvedValue(undefined),
    writeClipboardData: jest.fn().mockResolvedValue(undefined),
    createNote: jest.fn().mockResolvedValue("new-uuid"),
    insertContent: jest.fn().mockResolvedValue(undefined),
    insertNoteContent: jest.fn().mockResolvedValue(undefined),
    findNote: jest.fn().mockResolvedValue({ uuid: "new-uuid" }),
    filterNotes: jest.fn(),
    context: {},
    ...overrides
  };
}

function stubGemini(text) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
    headers: { get: () => null }
  });
  return global.fetch;
}

// [inputText, model, energyLevels, promptSelect, system, context, constraint, format, tone, other]
const PROMPT_RESULT = ["clean the cupboard", "gemini-3.1-flash-lite", "Normal - Calm, Relaxed", "Outline a detailed plan for the entire day in point format for the rest of the day.", "", "", "", "", "", ""];
const JOT = { uuid: "jot-1", name: "2026-12-15", tags: ["daily"] };

describe("handleDailyJotPlan — Happy Path", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("Insert appends the plan into the current Jot (no filterNotes lookup)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("insert");
    stubGemini("DAY PLAN");
    await handleDailyJotPlan(app, JOT);
    expect(app.filterNotes).not.toHaveBeenCalled();
    expect(app.insertNoteContent).toHaveBeenCalledWith({ uuid: "jot-1" }, expect.stringContaining("DAY PLAN"), { atEnd: true });
    const inserted = app.insertNoteContent.mock.calls[0][1];
    expect(inserted).toContain("**Gemini Ai: AI_2DaysJot_Res_");
    expect(inserted).toContain("**\n\nDAY PLAN");
    expect(inserted).not.toContain("Expand to Read more: Input Details:");
  });

  it("New Note links into the Jot using the NEW note's uuid (regression: wrong-uuid link bug)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("newnote");
    stubGemini("DAY PLAN");
    await handleDailyJotPlan(app, JOT);
    expect(app.createNote.mock.calls[0][0]).toMatch(/^AI_2DaysJot_Res_\d{6}_\d{6}$/);
    expect(app.insertNoteContent).toHaveBeenCalledWith({ uuid: "new-uuid" }, expect.stringContaining("DAY PLAN"));
    const linkCall = app.insertNoteContent.mock.calls.find(([, content]) => String(content).includes("https://www.amplenote.com/notes/"));
    expect(linkCall[0]).toEqual({ uuid: "jot-1" });
    expect(linkCall[1]).toContain("https://www.amplenote.com/notes/new-uuid");
    expect(linkCall[1]).not.toContain("notes/jot-1");
    expect(linkCall[2]).toEqual({ atEnd: true });
  });

  it("accepts a bare uuid string as the noteHandle shorthand", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("insert");
    stubGemini("DAY PLAN");
    await handleDailyJotPlan(app, "jot-string-uuid");
    expect(app.insertNoteContent).toHaveBeenCalledWith({ uuid: "jot-string-uuid" }, expect.any(String), { atEnd: true });
  });

  it("prompt includes energy level and the current-time suffix", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("copytxt");
    const fetchMock = stubGemini("PLAN");
    await handleDailyJotPlan(app, JOT);
    const promptText = JSON.parse(fetchMock.mock.calls[0][1].body).contents[0].parts[0].text;
    expect(promptText).toContain("Energy Level: Normal - Calm, Relaxed.");
    expect(promptText).toContain("Current Time:");
    expect(promptText).toContain("Task or Plan: clean the cupboard.");
  });
});

describe("handleDailyJotPlan — Regression + Edge Cases", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("missing Jot uuid alerts cleanly instead of crashing (regression: unguarded [0].uuid)", async () => {
    const app = createMockApp();
    global.fetch = jest.fn();
    await handleDailyJotPlan(app, {}); // must not throw
    expect(app.alert).toHaveBeenCalledWith("Could not determine the current Daily Jot note.");
    expect(app.prompt).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("cancel alerts and skips Gemini", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    global.fetch = jest.fn();
    await handleDailyJotPlan(app, JOT);
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("cancelled"));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("dismissing the response dialog inserts nothing (regression: !result2 check)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue(undefined);
    stubGemini("PLAN");
    await handleDailyJotPlan(app, JOT);
    expect(app.insertNoteContent).not.toHaveBeenCalled();
    expect(app.writeClipboardData).not.toHaveBeenCalled();
  });
});
