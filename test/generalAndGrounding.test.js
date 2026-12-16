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
    insertNoteContent: jest.fn().mockResolvedValue(undefined),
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

  it("percent-encodes parentheses so the Markdown link is not broken", () => {
    const link = buildRerunLink("plug-1", { inputText: "Cost (USD) estimate", modelVariant: "gemini-3.1-flash-lite" });
    expect(link).toContain("%28");
    expect(link).toContain("%29");
    expect(link.trimEnd().endsWith(")")).toBe(true);
    const query = link.split("?")[1].replace(/\)$/, "");
    expect(decodeURIComponent(query)).toContain("Cost (USD) estimate");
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

  it("re-run link preserves system/context/constraint/format/tone/additional fields", async () => {
    const app = createMockApp({ context: { pluginUUID: "plug-9" } });
    app.prompt.mockResolvedValue([
      "tell me about Amplenote", "gemini-3.1-flash-lite", "Summarize this text",
      "sys instruction", "ctx", "short", "bullets", "formal", "examples"
    ]);
    app.alert.mockResolvedValue("copytxt");
    stubGemini("GENERAL AI");
    await handleGeneralText(app);
    const saved = app.writeClipboardData.mock.calls[0][0];
    const query = saved.split("plugin://plug-9?")[1].split(")")[0];
    const preset = JSON.parse(decodeURIComponent(query));
    expect(preset).toMatchObject({
      systemInstruction: "sys instruction", promptContext: "ctx", promptConstraint: "short",
      promptFormat: "bullets", promptTone: "formal", promptOther: "examples"
    });
  });

  it("prefills the extended dialog fields from a preset", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(GENERAL_RESULT);
    app.alert.mockResolvedValue("copytxt");
    stubGemini("GENERAL AI");
    await handleGeneralText(app, {
      inputText: "t", promptSelect: "Summarize this text",
      systemInstruction: "be brief", promptContext: "ctx", promptConstraint: "short",
      promptFormat: "bullets", promptTone: "formal", promptOther: "examples"
    });
    const inputs = app.prompt.mock.calls[0][1].inputs;
    expect(inputs[3].value).toBe("be brief");
    expect(inputs[4].value).toBe("ctx");
    expect(inputs[5].value).toBe("short");
    expect(inputs[6].value).toBe("bullets");
    expect(inputs[7].value).toBe("formal");
    expect(inputs[8].value).toBe("examples");
  });

  it("alerts and skips Gemini when the submitted input is blank", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(["   ", "gemini-3.1-flash-lite", "Summarize this text", "", "", "", "", "", ""]);
    global.fetch = jest.fn();
    await handleGeneralText(app);
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("enter some text"));
    expect(global.fetch).not.toHaveBeenCalled();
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

  it("grounding model picker excludes models without grounding support (Gemma)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValueOnce("Yes").mockResolvedValueOnce(GROUNDING_RESULT);
    app.alert.mockResolvedValue("copytxt");
    stubGemini("GROUNDED");
    await handleGroundingSearch(app);
    const modelField = app.prompt.mock.calls[1][1].inputs[1];
    const ids = modelField.options.map((o) => o.value);
    expect(ids).toContain("gemini-3.1-flash-lite");
    expect(ids).not.toContain("gemma-4-31b-it");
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
    const saved = app.insertNoteContent.mock.calls[0][1];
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
