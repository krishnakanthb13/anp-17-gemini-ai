import { jest } from "@jest/globals";
import { handleNoteNameTag } from "../lib/features/noteNameTag.js";

const ALL_NOTES = [
  { uuid: "u-alpha", name: "Alpha Note", tags: ["a"] },
  { uuid: "u-beta", name: "Beta Note", tags: ["b"] }
];
const SAME_TAG_NOTES = [{ uuid: "u-same", name: "Alpha Note", tags: ["a"] }];

function createMockApp(overrides = {}) {
  return {
    settings: { "Gemini API Key": "test-key" },
    prompt: jest.fn(),
    alert: jest.fn().mockResolvedValue(undefined),
    findNote: jest.fn().mockResolvedValue({ uuid: "target-1", name: "Old Name", tags: ["a"] }),
    getNoteContent: jest.fn().mockResolvedValue("My note body content."),
    filterNotes: jest.fn(async (opts = {}) => (opts.tag ? SAME_TAG_NOTES : ALL_NOTES)),
    setNoteName: jest.fn().mockResolvedValue(true),
    addNoteTag: jest.fn().mockResolvedValue(true),
    context: {},
    ...overrides
  };
}

function stubGeminiJson(payloadText) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: payloadText }] } }] }),
    headers: { get: () => null }
  });
  return global.fetch;
}

describe("handleNoteNameTag — Happy Path", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("applies the picked name and tag, and prompts with name lists (not whole-note JSON)", async () => {
    const app = createMockApp();
    app.prompt
      .mockResolvedValueOnce(["gemini-3.1-flash-lite", "nametagcontent", "existtagcontent"])
      .mockResolvedValueOnce(["New Name", "new/tag"]);
    const fetchMock = stubGeminiJson('[{"name":"New Name","tag":"new/tag"}]');
    await handleNoteNameTag(app, "target-1");

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const promptText = body.contents[0].parts[0].text;
    expect(promptText).toContain("Alpha Note"); // from the computed noteNames list
    expect(promptText).not.toContain("u-same"); // whole-note objects no longer stringified in (regression)
    expect(body.generationConfig.responseMimeType).toBe("application/json");

    expect(app.setNoteName).toHaveBeenCalledWith(expect.objectContaining({ uuid: "target-1" }), "New Name");
    expect(app.addNoteTag).toHaveBeenCalledWith({ uuid: "target-1" }, "new/tag");
    expect(app.alert.mock.calls.map((c) => c[0])).toContain("Note Name Updated");
    expect(app.alert.mock.calls.map((c) => c[0])).toContain("Tag added");
  });

  it("content-based mode includes the cleaned note content in the prompt", async () => {
    const app = createMockApp();
    app.prompt
      .mockResolvedValueOnce(["gemini-3.1-flash-lite", "content", "nothing"])
      .mockResolvedValueOnce(["Picked", undefined]);
    const fetchMock = stubGeminiJson('[{"name":"Picked"}]');
    await handleNoteNameTag(app, "target-1");
    const promptText = JSON.parse(fetchMock.mock.calls[0][1].body).contents[0].parts[0].text;
    expect(promptText).toContain("My note body content.");
    expect(app.setNoteName).toHaveBeenCalled();
    expect(app.addNoteTag).not.toHaveBeenCalled();
  });
});

describe("handleNoteNameTag — Error Handling + Regression", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("unusable model output alerts and changes nothing (regression: undefined options guard)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValueOnce(["gemini-3.1-flash-lite", "content", "content"]);
    stubGeminiJson("not json at all");
    jest.spyOn(console, "error").mockImplementation(() => {});
    await handleNoteNameTag(app, "target-1");
    expect(app.alert.mock.calls.some(([m]) => String(m).includes("did not return a usable"))).toBe(true);
    expect(app.setNoteName).not.toHaveBeenCalled();
    expect(app.addNoteTag).not.toHaveBeenCalled();
    expect(app.prompt).toHaveBeenCalledTimes(1); // decide dialog never shown with undefined options
  });

  it("cancelling the first dialog stops before note fetches", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    await handleNoteNameTag(app, "target-1");
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("cancelled"));
    expect(app.filterNotes).not.toHaveBeenCalled();
  });

  it("cancelling the decide dialog applies nothing", async () => {
    const app = createMockApp();
    app.prompt
      .mockResolvedValueOnce(["gemini-3.1-flash-lite", "content", "content"])
      .mockResolvedValueOnce(null);
    stubGeminiJson('[{"name":"X","tag":"y"}]');
    await handleNoteNameTag(app, "target-1");
    expect(app.setNoteName).not.toHaveBeenCalled();
    expect(app.addNoteTag).not.toHaveBeenCalled();
  });
});
