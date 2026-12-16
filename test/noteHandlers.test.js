import { jest } from "@jest/globals";
import { handleNoteAnalysis } from "../lib/features/noteAnalysis.js";
import { handleMultiNote } from "../lib/features/multiNote.js";

function createMockApp(overrides = {}) {
  return {
    settings: { "Gemini API Key": "test-key" },
    prompt: jest.fn(),
    alert: jest.fn().mockResolvedValue(undefined),
    getNoteContent: jest.fn(),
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

const STD_RESULT = ["gemini-3.1-flash-lite", "Summarize this text", "", "", "", "", "", ""];

describe("handleNoteAnalysis — Happy Path", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("sends cleaned note markdown (comments/marks stripped) and saves a new note", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(STD_RESULT);
    app.getNoteContent.mockResolvedValue("Real <!-- secret --> <mark>content</mark> here\n\n\nnext");
    app.alert.mockResolvedValue("newnote");
    const fetchMock = stubGemini("NOTE AI");
    await handleNoteAnalysis(app, "note-1");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const promptText = body.contents[0].parts[0].text;
    expect(promptText).toContain("Real  content here");
    expect(promptText).not.toContain("secret");
    expect(promptText).not.toContain("<mark>");
    expect(app.createNote.mock.calls[0][0]).toMatch(/^AI_Note_Res_\d{6}_\d{6}$/);
    const saved = app.insertNoteContent.mock.calls[0][1];
    expect(saved).toContain("> Note: note-1");
  });

  it("preserves the original footer quirk (no space after Context:)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(STD_RESULT);
    app.getNoteContent.mockResolvedValue("body");
    app.alert.mockResolvedValue("copytxt");
    stubGemini("X");
    await handleNoteAnalysis(app, "note-1");
    expect(app.writeClipboardData.mock.calls[0][0]).toContain("> Context:None.");
  });
});

describe("handleNoteAnalysis — Edge Cases", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("cancel alerts and does not fetch note content", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    await handleNoteAnalysis(app, "note-1");
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("cancelled"));
    expect(app.getNoteContent).not.toHaveBeenCalled();
  });

  it("note content fetch failure alerts instead of unhandled rejection (regression: preamble guard)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(STD_RESULT);
    app.getNoteContent.mockRejectedValue(new Error("offline"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    await handleNoteAnalysis(app, "note-1");
    expect(app.alert.mock.calls.some(([m]) => String(m).includes("Gemini AI failed"))).toBe(true);
  });
});

describe("handleMultiNote — Happy Path + Regression", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  const noteA = { uuid: "a", name: "Alpha", tags: ["x"] };
  const noteB = { uuid: "b", name: "Beta", tags: ["y"] };

  it("concatenates selected notes in order without the 'undefined' prefix (regression)", async () => {
    const app = createMockApp();
    app.prompt
      .mockResolvedValueOnce([noteA, null, noteB])
      .mockResolvedValueOnce(STD_RESULT);
    // B resolves first (no delay), A is delayed — Promise.all must still keep A before B
    app.getNoteContent.mockImplementation(async ({ uuid }) => {
      if (uuid === "a") await new Promise((r) => setTimeout(r, 20));
      return `content-${uuid}`;
    });
    app.alert.mockResolvedValue("copytxt");
    const fetchMock = stubGemini("MULTI AI");
    await handleMultiNote(app);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const promptText = body.contents[0].parts[0].text;
    expect(promptText).not.toContain("undefined#0000#");
    expect(promptText.indexOf("Alpha")).toBeLessThan(promptText.indexOf("Beta"));
    expect(promptText).toContain("Note Collection:");
    const saved = app.writeClipboardData.mock.calls[0][0];
    expect(saved).toContain("> note1: Alpha, x");
    expect(saved).toContain("> note3: Beta, y");
  });

  it("cancelling note selection stops before the second dialog", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    await handleMultiNote(app);
    expect(app.prompt).toHaveBeenCalledTimes(1);
    expect(app.getNoteContent).not.toHaveBeenCalled();
  });

  it("alerts and stops when no note slots were filled", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValueOnce([null, undefined, null]);
    global.fetch = jest.fn();
    await handleMultiNote(app);
    expect(app.prompt).toHaveBeenCalledTimes(1);
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("No notes were selected"));
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
