import { jest } from "@jest/globals";
import { handleInsertPrompt } from "../lib/features/insertPrompt.js";

function createMockApp(overrides = {}) {
  return {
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
}

function stubGemini(text) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
    headers: { get: () => null }
  });
  return global.fetch;
}

// [inputText, model, promptSelect, system, context, constraint, format, tone, other]
const PROMPT_RESULT = ["my topic", "gemini-3.1-flash-lite", "Explain or Define this text as points", "", "", "", "", "", ""];

describe("handleInsertPrompt — Happy Path", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("Insert returns the clean AI text (regression: live insert branch actually returns)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("insert");
    stubGemini("INSERTED TEXT");
    const out = await handleInsertPrompt(app);
    expect(out).toBe("INSERTED TEXT");
    expect(out).not.toContain("Input Details");
    expect(app.createNote).not.toHaveBeenCalled();
  });

  it("Copy saves the footer-annotated version with short defaults", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("copytxt");
    stubGemini("AI RESULT");
    const out = await handleInsertPrompt(app);
    expect(out).toBeNull();
    const saved = app.writeClipboardData.mock.calls[0][0];
    expect(saved).toContain("> Text: my topic");
    expect(saved).toContain("Keep it as short as possible.");
    expect(saved).toContain("Simple Markdown based on Prompt");
  });

  it("New Note creates AI_Insert_Res_ note and navigates", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue("newnote");
    stubGemini("AI RESULT");
    await handleInsertPrompt(app);
    expect(app.createNote.mock.calls[0][0]).toMatch(/^AI_Insert_Res_\d{6}_\d{6}$/);
    expect(app.navigate).toHaveBeenCalled();
  });
});

describe("handleInsertPrompt — Edge Cases", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("cancel returns null and alerts", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    global.fetch = jest.fn();
    expect(await handleInsertPrompt(app)).toBeNull();
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("cancelled"));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("dismissing the response dialog inserts nothing (regression: !result2 check)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(PROMPT_RESULT);
    app.alert.mockResolvedValue(undefined);
    stubGemini("AI RESULT");
    expect(await handleInsertPrompt(app)).toBeNull();
    expect(app.writeClipboardData).not.toHaveBeenCalled();
    expect(app.createNote).not.toHaveBeenCalled();
  });

  it("prompt rejection is caught and returns null", async () => {
    const app = createMockApp();
    app.prompt.mockRejectedValue(new Error("dialog failed"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(await handleInsertPrompt(app)).toBeNull();
    expect(app.alert.mock.calls.some(([m]) => String(m).includes("dialog failed"))).toBe(true);
  });
});
