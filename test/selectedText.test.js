import { jest } from "@jest/globals";
import { handleSelectedText } from "../lib/features/selectedText.js";

function createMockApp(overrides = {}) {
  const app = {
    settings: { "Gemini API Key": "test-key" },
    prompt: jest.fn(),
    alert: jest.fn().mockResolvedValue(undefined),
    writeClipboardData: jest.fn().mockResolvedValue(undefined),
    createNote: jest.fn().mockResolvedValue("new-uuid"),
    insertNoteContent: jest.fn().mockResolvedValue(undefined),
    navigate: jest.fn().mockResolvedValue(undefined),
    context: {},
    ...overrides
  };
  return app;
}

function stubGemini(text) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
    headers: { get: () => null }
  });
  return global.fetch;
}

const PROMPT_RESULT = ["gemini-3.1-flash-lite", "Summarize this text", "", "", "", "", "", ""];

describe("handleSelectedText — Happy Path", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("Replace returns the clean AI text for the selection", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("replace");
    stubGemini("REPLACED TEXT");
    const out = await handleSelectedText(app, "original selected");
    expect(out).toBe("REPLACED TEXT");
    expect(app.createNote).not.toHaveBeenCalled();
    expect(app.writeClipboardData).not.toHaveBeenCalled();
  });

  it("Copy writes the footer-annotated response to the clipboard", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("copytxt");
    stubGemini("AI RESULT");
    const out = await handleSelectedText(app, "original selected");
    expect(out).toBeNull();
    const saved = app.writeClipboardData.mock.calls[0][0];
    expect(saved).toContain("AI RESULT");
    expect(saved).toContain("> Text: original selected");
    expect(saved).toContain("Expand to Read more: Input Details:");
  });

  it("New Note creates a timestamped response note and navigates to it", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("newnote");
    stubGemini("AI RESULT");
    await handleSelectedText(app, "sel");
    expect(app.createNote.mock.calls[0][0]).toMatch(/^AI_Text_Res_\d{6}_\d{6}$/);
    expect(app.createNote.mock.calls[0][1]).toEqual(["-reports/-gemini-ai"]);
    expect(app.navigate).toHaveBeenCalledWith("https://www.amplenote.com/notes/new-uuid");
  });

  it("sends the selected text and prompting type to Gemini", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("replace");
    const fetchMock = stubGemini("X");
    await handleSelectedText(app, "UNIQUE_SELECTED_TEXT");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.contents[0].parts[0].text).toContain("Text: UNIQUE_SELECTED_TEXT");
    expect(body.contents[0].parts[0].text).toContain("Summarize this text.");
  });
});

describe("handleSelectedText — Edge Cases + Regression", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("cancelling the first dialog alerts and never calls Gemini", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    global.fetch = jest.fn();
    const out = await handleSelectedText(app, "sel");
    expect(out).toBeNull();
    expect(app.alert).toHaveBeenCalledWith("Operation has been cancelled. Tata! Bye Bye! Cya!");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("dismissing the response dialog returns null and saves nothing (regression: !result2 check)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue(undefined);
    stubGemini("AI RESULT");
    const out = await handleSelectedText(app, "sel");
    expect(out).toBeNull();
    expect(app.writeClipboardData).not.toHaveBeenCalled();
    expect(app.createNote).not.toHaveBeenCalled();
  });

  it("Gemini failure alerts the user and returns null", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    global.fetch = jest.fn().mockResolvedValue({
      ok: false, status: 400,
      json: async () => ({ error: { message: "bad request" } }),
      headers: { get: () => null }
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    const out = await handleSelectedText(app, "sel");
    expect(out).toBeNull();
    expect(app.alert.mock.calls.some(([m]) => String(m).includes("Gemini AI failed"))).toBe(true);
  });

  it("prompt rejection and save rejection are caught (no unhandled rejection)", async () => {
    const app = createMockApp();
    app.prompt.mockRejectedValue(new Error("dialog failed"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(await handleSelectedText(app, "sel")).toBeNull();
    expect(app.alert.mock.calls.some(([m]) => String(m).includes("dialog failed"))).toBe(true);

    const saveApp = createMockApp();
    saveApp.prompt.mockResolvedValue(PROMPT_RESULT);
    saveApp.alert.mockResolvedValue("newnote");
    saveApp.insertNoteContent.mockRejectedValue(new Error("insert failed"));
    stubGemini("AI RESULT");
    expect(await handleSelectedText(saveApp, "sel")).toBeNull();
    expect(saveApp.alert.mock.calls.some(([m]) => String(m).includes("insert failed"))).toBe(true);
  });
});
