import { jest } from "@jest/globals";
import { handleImageText } from "../lib/features/imageText.js";
import { handleLinkAnalysis } from "../lib/features/linkAnalysis.js";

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

function geminiResponse(text) {
  return {
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
    headers: { get: () => null }
  };
}
function bytesResponse(bytes, contentType) {
  return {
    ok: true, status: 200,
    headers: { get: (n) => n.toLowerCase() === "content-type" ? contentType : null },
    arrayBuffer: async () => bytes
  };
}
function failResponse() {
  return { ok: false, status: 404, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
}

const STD_RESULT = ["gemini-3.1-flash-lite", "Describe this image in detail", "", "", "", "", "", ""];
const IMAGE = { src: "https://images.amplenote.com/pic.png", caption: "a cat", text: "OCR TEXT", index: 0 };

describe("handleImageText — Happy Path (vision)", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("sends image bytes as inlineData and completes the footer (regression: energyLevels crash)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(STD_RESULT);
    app.alert.mockResolvedValue("newnote");
    const pngBytes = new Uint8Array([137, 80, 78, 71]).buffer;
    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.includes("generativelanguage.googleapis.com")) return geminiResponse("A CAT IMAGE");
      return bytesResponse(pngBytes, "image/png");
    });
    await handleImageText(app, IMAGE); // must not throw (previously ReferenceError on energyLevels)
    const geminiCall = global.fetch.mock.calls.find((c) => String(c[0]).includes("generativelanguage"));
    const body = JSON.parse(geminiCall[1].body);
    expect(body.contents[0].parts[1].inlineData.mimeType).toBe("image/png");
    expect(body.contents[0].parts[0].text).toContain("Caption: a cat.");
    expect(body.contents[0].parts[0].text).toContain("OCR Text: OCR TEXT.");
    const saved = app.insertNoteContent.mock.calls[0][1];
    expect(saved).toContain("A CAT IMAGE");
    expect(saved).toContain("Mode: Image sent to Gemini (vision)");
    expect(saved).toContain("> Image: https://images.amplenote.com/pic.png");
  });

  it("Update Caption writes the clean response via context.updateImage", async () => {
    const app = createMockApp({ context: { updateImage: jest.fn().mockResolvedValue(undefined) } });
    app.prompt.mockResolvedValue(STD_RESULT);
    app.alert.mockResolvedValue("caption");
    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.includes("generativelanguage.googleapis.com")) return geminiResponse("NEW CAPTION");
      return bytesResponse(new Uint8Array([1, 2]).buffer, "image/png");
    });
    await handleImageText(app, IMAGE);
    expect(app.context.updateImage).toHaveBeenCalledWith({ caption: "NEW CAPTION" });
    expect(app.createNote).not.toHaveBeenCalled();
  });
});

describe("handleImageText — Edge Cases (fallback)", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("falls back to caption+OCR when image bytes cannot load, and says so in prompt+footer", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(STD_RESULT);
    app.alert.mockResolvedValue("copytxt");
    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.includes("generativelanguage.googleapis.com")) return geminiResponse("FROM OCR");
      return failResponse();
    });
    await handleImageText(app, IMAGE);
    const geminiCall = global.fetch.mock.calls.find((c) => String(c[0]).includes("generativelanguage"));
    const body = JSON.parse(geminiCall[1].body);
    expect(body.contents[0].parts).toHaveLength(1); // text only, no inlineData
    expect(body.contents[0].parts[0].text).toContain("could not be loaded");
    const saved = app.writeClipboardData.mock.calls[0][0];
    expect(saved).toContain("Mode: Caption + OCR text only (image bytes unavailable)");
  });

  it("cancel alerts and skips Gemini", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    global.fetch = jest.fn();
    await handleImageText(app, IMAGE);
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("cancelled"));
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

const LINK_RESULT = ["https://example.com/article", "gemini-3.1-flash-lite", "Obtain Title and Summarize the data in Website from the URL", "", "", "", "", "", ""];
const LINK = { href: "https://example.com/article", description: "user footnote text" };

describe("handleLinkAnalysis — Happy Path (page fetched)", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  function routerFetch({ pageOk = true } = {}) {
    return jest.fn(async (url) => {
      const u = String(url);
      if (u.includes("generativelanguage.googleapis.com")) return geminiResponse("PAGE SUMMARY");
      if (!pageOk) return failResponse();
      const html = new globalThis.TextEncoder().encode("<html><body><article>Fetched page body here.</article></body></html>").buffer;
      return bytesResponse(html, "text/html");
    });
  }

  it("sends URL + footnote + fetched page text; footer records Page Fetched: yes", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(LINK_RESULT);
    app.alert.mockResolvedValue("newnote");
    global.fetch = routerFetch();
    await handleLinkAnalysis(app, LINK);
    const geminiCall = global.fetch.mock.calls.find((c) => String(c[0]).includes("generativelanguage"));
    const promptText = JSON.parse(geminiCall[1].body).contents[0].parts[0].text;
    expect(promptText).toContain("URL: https://example.com/article");
    expect(promptText).toContain("Link Footnote: user footnote text");
    expect(promptText).toContain("Fetched page body here.");
    const saved = app.insertNoteContent.mock.calls[0][1];
    expect(saved).toContain("PAGE SUMMARY");
    expect(saved).toContain("> Page Fetched: yes");
  });

  it("Update Footnote merges the summary into the Rich Footnote description (regression: live branch)", async () => {
    const app = createMockApp({ context: { updateLink: jest.fn().mockResolvedValue(undefined) } });
    app.prompt.mockResolvedValue(LINK_RESULT);
    app.alert.mockResolvedValue("footnote");
    global.fetch = routerFetch();
    await handleLinkAnalysis(app, LINK);
    const desc = app.context.updateLink.mock.calls[0][0].description;
    expect(desc).toContain("user footnote text");
    expect(desc).toContain("### AI Summary");
    expect(desc).toContain("PAGE SUMMARY");
    expect(app.createNote).not.toHaveBeenCalled();
  });
});

describe("handleLinkAnalysis — Edge Cases (fetch fails)", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("falls back to URL+footnote with Page Fetched: no (regression: description now used)", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(LINK_RESULT);
    app.alert.mockResolvedValue("copytxt");
    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.includes("generativelanguage.googleapis.com")) return geminiResponse("FROM URL ONLY");
      return failResponse();
    });
    await handleLinkAnalysis(app, LINK);
    const geminiCall = global.fetch.mock.calls.find((c) => String(c[0]).includes("generativelanguage"));
    const promptText = JSON.parse(geminiCall[1].body).contents[0].parts[0].text;
    expect(promptText).toContain("Link Footnote: user footnote text");
    expect(promptText).toContain("could not be fetched");
    expect(app.writeClipboardData.mock.calls[0][0]).toContain("> Page Fetched: no");
  });

  it("cancel alerts and skips fetching/Gemini", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    global.fetch = jest.fn();
    await handleLinkAnalysis(app, LINK);
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("cancelled"));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("rejects a non-http(s) URL before fetching or calling Gemini", async () => {
    const app = createMockApp();
    const badResult = ["javascript:alert(1)", "gemini-3.1-flash-lite", "Summarize this text", "", "", "", "", "", ""];
    app.prompt.mockResolvedValue(badResult);
    global.fetch = jest.fn();
    await handleLinkAnalysis(app, LINK);
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("valid http(s) URL"));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("handles null href/description from the link object without printing null", async () => {
    const app = createMockApp();
    const nullLinkResult = ["", "gemini-3.1-flash-lite", "Obtain Title and Summarize the data in Website from the URL", "", "", "", "", "", ""];
    app.prompt.mockResolvedValue(nullLinkResult);
    app.alert.mockResolvedValue("copytxt");
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes("generativelanguage.googleapis.com")) return geminiResponse("NO URL SUMMARY");
      return failResponse();
    });
    await handleLinkAnalysis(app, { href: null, description: null });
    expect(app.prompt.mock.calls[0][1].inputs[0].value).toBe("");
    const promptText = JSON.parse(global.fetch.mock.calls.find((c) => String(c[0]).includes("generativelanguage"))[1].body)
      .contents[0].parts[0].text;
    expect(promptText).not.toContain("null");
    expect(promptText).toContain("could not be fetched");
  });
});
