import { jest } from "@jest/globals";
import {
  generateText,
  generateJsonText,
  generateGroundedText,
  buildSafetySettings,
  buildNoteNameTagSchema,
  extractResponseText,
  askGemini
} from "../lib/api/geminiClient.js";

function createMockApp(overrides = {}) {
  return { settings: { "Gemini API Key": "test-key-123" }, ...overrides };
}

function okResponse(data) {
  return { ok: true, status: 200, json: async () => data, headers: { get: () => null } };
}
function textData(text, candidateExtra = {}) {
  return { candidates: [{ content: { parts: [{ text }] }, ...candidateExtra }] };
}
function errorResponse(status, message) {
  return { ok: false, status, json: async () => ({ error: { message } }), headers: { get: () => null } };
}

describe("geminiClient REST — Happy Path", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("generateText posts to the model URL with header key and extracts text (thoughts filtered)", async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse({
      candidates: [{ content: { parts: [{ text: "Hello " }, { text: "thinking", thought: true }, { text: "world" }] } }]
    }));
    const out = await generateText(createMockApp(), { modelVariant: "gemma-4-31b-it", prompt: "hi", systemInstruction: "be a cat" });
    expect(out).toBe("Hello world");
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemma-4-31b-it:generateContent");
    expect(init.headers["x-goog-api-key"]).toBe("test-key-123");
    const body = JSON.parse(init.body);
    expect(body.contents).toEqual([{ role: "user", parts: [{ text: "hi" }] }]);
    expect(body.systemInstruction).toEqual({ parts: [{ text: "be a cat" }] });
    expect(body.safetySettings).toHaveLength(4);
    expect(body.safetySettings[0]).toEqual({ category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_LOW_AND_ABOVE" });
  });

  it("omits systemInstruction when empty (no literal 'undefined' like the SDK path)", async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(textData("ok")));
    await generateText(createMockApp(), { modelVariant: "gemini-3.1-flash-lite", prompt: "x", systemInstruction: "" });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect("systemInstruction" in body).toBe(false);
  });

  it("passes inlineData image parts through verbatim", async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(textData("a cat")));
    await generateText(createMockApp(), {
      modelVariant: "gemini-3.1-flash-lite",
      prompt: ["describe", { inlineData: { mimeType: "image/png", data: "QUJD" } }]
    });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.contents[0].parts).toEqual([{ text: "describe" }, { inlineData: { mimeType: "image/png", data: "QUJD" } }]);
  });

  it("generateJsonText sends JSON generationConfig and returns raw text", async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(textData('[{"name":"a"}]')));
    const out = await generateJsonText(createMockApp(), {
      modelVariant: "gemini-3.1-flash-lite", prompt: "p",
      schema: { type: "array", items: { type: "object" } }
    });
    expect(out).toBe('[{"name":"a"}]');
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseSchema.type).toBe("array");
  });

  it("generateGroundedText sends the search tool and returns grounding queries", async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse({
      candidates: [{
        content: { parts: [{ text: "answer" }] },
        groundingMetadata: { webSearchQueries: ["q1", "q2"] }
      }]
    }));
    const out = await generateGroundedText(createMockApp(), { modelVariant: "gemini-3.1-flash-lite", prompt: "news?" });
    expect(out).toEqual({ text: "answer", groundingQueries: ["q1", "q2"] });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.tools[0].googleSearchRetrieval.dynamicRetrievalConfig).toEqual({ mode: "MODE_DYNAMIC", dynamicThreshold: 0.7 });
    expect("safetySettings" in body).toBe(false);
  });

  it("askGemini delegates to generateText with the default model", async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(textData("done")));
    await askGemini(createMockApp(), { prompt: "x" });
    expect(global.fetch.mock.calls[0][0]).toContain("/models/gemini-3.1-flash-lite:");
  });
});

describe("geminiClient REST — Error Handling + Retry", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("retries once on 429 then succeeds", async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(errorResponse(429, "slow down"))
      .mockResolvedValueOnce(okResponse(textData("recovered")));
    const out = await generateText(createMockApp(), { modelVariant: "gemini-3.1-flash-lite", prompt: "x" });
    expect(out).toBe("recovered");
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("surfaces API error messages on hard failures", async () => {
    global.fetch = jest.fn().mockResolvedValue(errorResponse(400, "bad model"));
    await expect(generateText(createMockApp(), { modelVariant: "nope", prompt: "x" }))
      .rejects.toThrow(/bad model/);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects with a clear message when the API key is missing (no fetch)", async () => {
    global.fetch = jest.fn();
    await expect(generateText({ settings: {} }, { modelVariant: "gemini-3.1-flash-lite", prompt: "x" }))
      .rejects.toThrow(/No Gemini API key/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("throws a descriptive error on safety-blocked empty responses", async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse({
      candidates: [{ finishReason: "SAFETY", content: { parts: [] } }]
    }));
    await expect(generateText(createMockApp(), { modelVariant: "gemini-3.1-flash-lite", prompt: "x" }))
      .rejects.toThrow(/blocked/);
  });

  it("401 maps to the settings guidance message", async () => {
    global.fetch = jest.fn().mockResolvedValue(errorResponse(401, "unauthorized"));
    await expect(generateText(createMockApp(), { modelVariant: "gemini-3.1-flash-lite", prompt: "x" }))
      .rejects.toThrow(/rejected the API key/);
  });

  it("403 includes the upstream message instead of blaming the key unconditionally", async () => {
    global.fetch = jest.fn().mockResolvedValue(errorResponse(403, "billing disabled"));
    await expect(generateText(createMockApp(), { modelVariant: "gemini-3.1-flash-lite", prompt: "x" }))
      .rejects.toThrow(/denied access \(403\): billing disabled/);
  });

  it("does not retry a request that timed out", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    global.fetch = jest.fn().mockRejectedValue(abort);
    await expect(generateText(createMockApp(), { modelVariant: "gemini-3.1-flash-lite", prompt: "x" }))
      .rejects.toThrow(/did not respond/);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("maps BLOCKLIST finish reasons to a blocked-response message", async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse({ candidates: [{ finishReason: "BLOCKLIST", content: { parts: [] } }] }));
    await expect(generateText(createMockApp(), { modelVariant: "gemini-3.1-flash-lite", prompt: "x" }))
      .rejects.toThrow(/blocked this response \(BLOCKLIST\)/);
  });

  it("normalizeParts drops null/undefined parts", async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(textData("ok")));
    await generateText(createMockApp(), { modelVariant: "gemini-3.1-flash-lite", prompt: ["hi", null, undefined, { text: "there" }] });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.contents[0].parts).toEqual([{ text: "hi" }, { text: "there" }]);
  });
});

describe("buildSafetySettings / buildNoteNameTagSchema / extractResponseText — Happy Path + Edge Cases", () => {
  it("safety settings cover the four standardized categories, fresh array each call", () => {
    const a = buildSafetySettings();
    expect(a.map((s) => s.category)).toEqual([
      "HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH",
      "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"
    ]);
    expect(a.every((s) => s.threshold === "BLOCK_LOW_AND_ABOVE")).toBe(true);
    a[0].category = "mutated";
    expect(buildSafetySettings()[0].category).toBe("HARM_CATEGORY_HARASSMENT");
  });

  it("note-name-tag schema is an array of {name, tag} objects", () => {
    const schema = buildNoteNameTagSchema();
    expect(schema.type).toBe("array");
    expect(schema.items.type).toBe("object");
    expect(Object.keys(schema.items.properties)).toEqual(["name", "tag"]);
    expect(schema.items.properties.name.type).toBe("string");
    expect(schema.items.properties.tag.nullable).toBe(true);
  });

  it("extractResponseText is null-safe", () => {
    expect(extractResponseText(null)).toBe("");
    expect(extractResponseText({})).toBe("");
    expect(extractResponseText({ candidates: [] })).toBe("");
  });
});
