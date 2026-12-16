import { jest } from "@jest/globals";
import { handleGeneralText, buildRerunLink } from "../lib/features/generalText.js";
import { handleGroundingSearch } from "../lib/features/groundingSearch.js";

function createMockApp(overrides = {}) {
  return {
    settings: { "Gemini API Key": "test-key" },
    prompt: jest.fn(),
    alert: jest.fn().mockResolvedValue(undefined),
    writeClipboardData: jest.fn().mockResolvedValue(undefined),
    createNote: jest.fn().mockResolvedValue("new-uuid"),
    insertContent: jest.fn().mockResolvedValue(undefined),
    navigate: jest.fn().mockResolvedValue(undefined),
    context: {},
    ...overrides
  };
}

function stubGemini(text, candidateExtra = {}) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] }, ...candidateExtra }] }),
    headers: { get: () => null }
  });
  return global.fetch;
}

// generalText: [inputText, model, promptSelect, system, context, constraint, format, tone, other]
const GENERAL_RESULT = ["tell me about Amplenote", "gemini-3.1-flash-lite", "Summarize this text", "", "", "", "", "", ""];
// grounding: [inputText, model, promptSelect, context, constraint, format, tone, other]
const GROUNDING_RESULT = ["what happened today?", "gemini-3.1-flash-lite", "Summarize this text", "", "", "", "", ""];

describe("buildRerunLink — Happy Path + Edge Cases", () => {
  it("builds a plugin:// link with the encoded preset", () => {
    const link = buildRerunLink("plug-1", { inputText: "a b", modelVariant: "gemma-4-31b-it" });
    expect(link).toContain("[Gemini AI](plugin://plug-1?");
    expect(decodeURIComponent(link)).toContain("gemma-4-31b-it");
  });

  it("returns empty string without a plugin UUID", () => {
    expect(buildRerunLink("", { inputText: "x" })).toBe("");
    expect(buildRerunLink(undefined, { inputText: "x" })).toBe("");
  });
});

describe("handleGeneralText — Happy Path", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("prefills dialog fields from a linkTarget preset", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(GENERAL_RESULT);
    app.alert.mockResolvedValue("copytxt");
    stubGemini("GENERAL AI");
    await handleGeneralText(app, { inputText: "preset text", modelVariant: "gemma-4-26b-it", promptSelect: "Rephrase this text" });
    const inputs = app.prompt.mock.calls[0][1].inputs;
    expect(inputs[0].value).toBe("preset text");
    expect(inputs[1].value).toBe("gemma-4-26b-it");
    expect(inputs[2].value).toBe("Rephrase this text");
  });

  it("saved copy includes a re-run link when the plugin UUID is known", async () => {
    const app = createMockApp({ context: { pluginUUID: "plug-9" } });
    app.prompt.mockResolvedValue(GENERAL_RESULT);
    app.alert.mockResolvedValue("copytxt");
    stubGemini("GENERAL AI");
    await handleGeneralText(app);
    const saved = app.writeClipboardData.mock.calls[0][0];
    expect(saved).toContain("plugin://plug-9?");
    expect(decodeURIComponent(saved)).toContain("tell me about Amplenote");
  });

  it("cancel alerts and skips Gemini", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    global.fetch = jest.fn();
    await handleGeneralText(app);
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("cancelled"));
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("handleGroundingSearch — Happy Path + Regression", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("declining the paid-feature caution stops before any fetch", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue("No");
    global.fetch = jest.fn();
    await handleGroundingSearch(app);
    expect(app.prompt).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("includes the collected fields in the prompt (regression: fields were ignored)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValueOnce("Yes").mockResolvedValueOnce(GROUNDING_RESULT);
    app.alert.mockResolvedValue("copytxt");
    const fetchMock = stubGemini("GROUNDED", { groundingMetadata: { webSearchQueries: ["today news"] } });
    await handleGroundingSearch(app);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const promptText = body.contents[0].parts[0].text;
    expect(promptText).toContain("Summarize this text.");
    expect(promptText).toContain("Text: what happened today?");
    expect(body.tools[0].googleSearchRetrieval).toBeDefined();
  });

  it("saves the response text + grounding queries, never [object Object] (regression)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValueOnce("Yes").mockResolvedValueOnce(GROUNDING_RESULT);
    app.alert.mockResolvedValue("newnote");
    stubGemini("GROUNDED ANSWER", { groundingMetadata: { webSearchQueries: ["q1", "q2"] } });
    await handleGroundingSearch(app);
    const saved = app.insertContent.mock.calls[0][1];
    expect(saved).toContain("GROUNDED ANSWER");
    expect(saved).toContain("Grounding Searches: q1, q2");
    expect(saved).not.toContain("[object Object]");
    expect(app.createNote.mock.calls[0][0]).toMatch(/^AI_GSearch_Res_/);
  });

  it("dismissing the response saves nothing (regression: !result2 check)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValueOnce("Yes").mockResolvedValueOnce(GROUNDING_RESULT);
    app.alert.mockResolvedValue(undefined);
    stubGemini("GROUNDED");
    await handleGroundingSearch(app);
    expect(app.createNote).not.toHaveBeenCalled();
    expect(app.writeClipboardData).not.toHaveBeenCalled();
  });
});
