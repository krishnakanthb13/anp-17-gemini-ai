import { jest } from "@jest/globals";
import { parseLinkTargetArgs, handleLinkTarget } from "../lib/features/linkTarget.js";
import { validateGeminiSettings } from "../lib/features/validateSettings.js";

function createMockApp(overrides = {}) {
  return {
    settings: { "Gemini API Key": "test-key" },
    prompt: jest.fn(),
    alert: jest.fn().mockImplementation(async (msg, opts) => (opts?.actions ? "copytxt" : undefined)),
    writeClipboardData: jest.fn().mockResolvedValue(undefined),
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

describe("parseLinkTargetArgs — Happy Path", () => {
  it("parses a JSON preset", () => {
    const out = parseLinkTargetArgs([encodeURIComponent(JSON.stringify({ inputText: "hi there", modelVariant: "gemma-4-31b-it", promptSelect: "Rephrase this text" }))]);
    expect(out).toEqual({ inputText: "hi there", modelVariant: "gemma-4-31b-it", promptSelect: "Rephrase this text" });
  });

  it("accepts text/prompt aliases and model alias", () => {
    const out = parseLinkTargetArgs([encodeURIComponent(JSON.stringify({ text: "aliased", model: "gemma-4-26b-it" }))]);
    expect(out.inputText).toBe("aliased");
    expect(out.modelVariant).toBe("gemma-4-26b-it");
  });

  it("treats plain (non-JSON) query text as the input", () => {
    expect(parseLinkTargetArgs(["plain%20text"]).inputText).toBe("plain text");
  });

  it("returns {} for empty args", () => {
    expect(parseLinkTargetArgs([])).toEqual({});
    expect(parseLinkTargetArgs([null, ""])).toEqual({});
  });
});

describe("parseLinkTargetArgs — Regression (preset sanitization)", () => {
  it("drops unknown models and caps input at 5000 chars", () => {
    const out = parseLinkTargetArgs([encodeURIComponent(JSON.stringify({ inputText: "x".repeat(6000), modelVariant: "evil-model" }))]);
    expect(out.inputText).toHaveLength(5000);
    expect(out.modelVariant).toBeUndefined();
  });

  it("caps plain-text presets too", () => {
    expect(parseLinkTargetArgs(["y".repeat(6000)]).inputText).toHaveLength(5000);
  });

  it("legacy/retired models are not valid presets", () => {
    const out = parseLinkTargetArgs([encodeURIComponent(JSON.stringify({ inputText: "hi", modelVariant: "gemini-2.5-flash-lite" }))]);
    expect(out.modelVariant).toBeUndefined();
  });
});

describe("handleLinkTarget — Happy Path + Edge Cases", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("empty link alerts and never prompts", async () => {
    const app = createMockApp();
    await handleLinkTarget(app);
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("carries no prompt text"));
    expect(app.prompt).not.toHaveBeenCalled();
  });

  it("valid preset opens the general dialog pre-filled and completes", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(["preset text", "gemini-3.1-flash-lite", "Summarize this text", "", "", "", "", "", ""]);
    stubGemini("LINK RESULT");
    const arg = encodeURIComponent(JSON.stringify({ inputText: "preset text", modelVariant: "gemini-3.1-flash-lite" }));
    await handleLinkTarget(app, arg);
    const inputs = app.prompt.mock.calls[0][1].inputs;
    expect(inputs[0].value).toBe("preset text");
    expect(app.writeClipboardData.mock.calls[0][0]).toContain("LINK RESULT");
  });
});

describe("validateGeminiSettings — Happy Path + Error Handling", () => {
  it("errors when the key is missing or blank", () => {
    expect(validateGeminiSettings({}, {})).toEqual([expect.stringContaining("Gemini API Key is required")]);
    expect(validateGeminiSettings({}, { "Gemini API Key": "   " })).toEqual([expect.stringContaining("required")]);
  });

  it("passes when a key is present (case-insensitive setting name)", () => {
    expect(validateGeminiSettings({}, { "Gemini API Key": "abc123" })).toBeNull();
    expect(validateGeminiSettings({}, { "gemini api key": "abc123" })).toBeNull();
  });
});
