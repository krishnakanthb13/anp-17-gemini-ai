import { jest } from "@jest/globals";
import { handlePluginCall, handleGeminiEmbedCall } from "../lib/features/pluginCall.js";

function stubGemini(text) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
    headers: { get: () => null }
  });
  return global.fetch;
}

const KEY = { "Gemini API Key": "test-key" };

describe("handlePluginCall — Regression (deny-by-default allowlist)", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("rejects callers when no Trusted Plugin Callers setting exists", async () => {
    stubGemini("SHOULD NOT RUN");
    const out = await handlePluginCall({ settings: { ...KEY } }, { uuid: "caller-1" }, "hi");
    expect(out).toEqual({ error: expect.stringContaining("disabled for this caller") });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("rejects callers not on the allowlist", async () => {
    const app = { settings: { ...KEY, "Trusted Plugin Callers": "someone-else" } };
    const out = await handlePluginCall(app, { uuid: "caller-1" }, "hi");
    expect(out.error).toContain("disabled");
  });

  it("allows a caller whose UUID is listed and returns plain text", async () => {
    stubGemini("generated!");
    const app = { settings: { ...KEY, "Trusted Plugin Callers": "other, caller-1" } };
    const out = await handlePluginCall(app, { uuid: "caller-1" }, "hi");
    expect(out).toBe("generated!");
  });

  it("allows a caller whose source token is listed (setting name case-insensitive)", async () => {
    stubGemini("generated!");
    const app = { settings: { ...KEY, "trusted plugin callers": "tok-9" } };
    const out = await handlePluginCall(app, { source: "tok-9" }, { prompt: "hi" });
    expect(out).toBe("generated!");
  });

  it("rejects empty payloads without calling Gemini", async () => {
    stubGemini("X");
    const app = { settings: { ...KEY, "Trusted Plugin Callers": "caller-1" } };
    const out = await handlePluginCall(app, { uuid: "caller-1" }, {});
    expect(out.error).toContain("Expected a prompt");
  });

  it("rejects whitespace-only prompts", async () => {
    const fetchMock = stubGemini("X");
    const app = { settings: { ...KEY, "Trusted Plugin Callers": "caller-1" } };
    const out = await handlePluginCall(app, { uuid: "caller-1" }, "   \n  ");
    expect(out.error).toContain("Expected a prompt");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("matches caller UUIDs case-insensitively", async () => {
    stubGemini("ok");
    const app = { settings: { ...KEY, "Trusted Plugin Callers": "CALLER-1" } };
    expect(await handlePluginCall(app, { uuid: "caller-1" }, "hi")).toBe("ok");
  });

  it("falls back to the default model for unknown/legacy model ids and caps system instructions", async () => {
    const fetchMock = stubGemini("ok");
    const app = { settings: { ...KEY, "Trusted Plugin Callers": "caller-1" } };
    await handlePluginCall(app, { uuid: "caller-1" }, {
      prompt: "hi",
      model: "evil-model",
      systemInstruction: "s".repeat(20000)
    });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("/models/gemini-3.1-flash-lite:");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.systemInstruction.parts[0].text).toHaveLength(10000);
  });
});

describe("handleGeminiEmbedCall — Happy Path (own UI, not allowlist-gated)", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("returns {text} without any Trusted Plugin Callers setting", async () => {
    stubGemini("embed answer");
    const out = await handleGeminiEmbedCall({ settings: { ...KEY } }, { prompt: "question", model: "gemma-4-31b-it" });
    expect(out).toEqual({ text: "embed answer" });
  });

  it("returns {error} on Gemini failure", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false, status: 400,
      json: async () => ({ error: { message: "bad request" } }),
      headers: { get: () => null }
    });
    const out = await handleGeminiEmbedCall({ settings: { ...KEY } }, { prompt: "x" });
    expect(out.error).toContain("Gemini error 400");
  });
});

// NOTE: rate-limiter state is module-level; this suite runs last in the file.
describe("headless generation limits — Regression", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("rejects prompts over 20000 chars before generating", async () => {
    stubGemini("X");
    const app = { settings: { ...KEY, "Trusted Plugin Callers": "caller-1" } };
    const out = await handlePluginCall(app, { uuid: "caller-1" }, "z".repeat(20001));
    expect(out.error).toContain("character limit");
  });

  it("engages the 30/min rate limiter", async () => {
    stubGemini("ok");
    const app = { settings: { ...KEY, "Trusted Plugin Callers": "caller-1" } };
    let rateLimited = false;
    for (let i = 0; i < 40 && !rateLimited; i++) {
      const out = await handlePluginCall(app, { uuid: "caller-1" }, "hello");
      const err = typeof out === "string" ? "" : (out?.error || "");
      if (/Rate limit/.test(err)) rateLimited = true;
    }
    expect(rateLimited).toBe(true);
  });
});
