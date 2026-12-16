import { jest } from "@jest/globals";
import {
  getApiKey,
  getSettingValue,
  alertCancelled,
  alertGeminiError,
  getCleanedNoteContent,
  showAiResponse,
  saveAiResponse
} from "../lib/api/amplenoteApi.js";

function createMockApp(overrides = {}) {
  return {
    settings: { "Gemini API Key": "secret-from-settings" },
    alert: jest.fn().mockResolvedValue(undefined),
    getNoteContent: jest.fn().mockResolvedValue("# Note <!-- c --> <mark>x</mark>"),
    writeClipboardData: jest.fn().mockResolvedValue(undefined),
    createNote: jest.fn().mockResolvedValue("new-uuid"),
    insertNoteContent: jest.fn().mockResolvedValue(undefined),
    navigate: jest.fn().mockResolvedValue(undefined),
    ...overrides
  };
}

describe("getSettingValue / getApiKey — Happy Path + Edge Cases", () => {
  it("reads the API key exactly and case-insensitively", () => {
    expect(getApiKey({ "Gemini API Key": "abc" })).toBe("abc");
    expect(getApiKey({ "gemini api key": "abc" })).toBe("abc");
    expect(getApiKey({ "GEMINI API KEY": " abc " })).toBe("abc");
  });

  it("returns empty string for missing/nullish settings", () => {
    expect(getApiKey({})).toBe("");
    expect(getApiKey(null)).toBe("");
    expect(getApiKey(undefined)).toBe("");
    expect(getSettingValue(null, "X")).toBe("");
  });

  it("getSettingValue reads arbitrary settings case-insensitively", () => {
    expect(getSettingValue({ "Trusted Plugin Callers": "a, b" }, "trusted plugin callers")).toBe("a, b");
  });
});

describe("alertCancelled / alertGeminiError — Happy Path", () => {
  it("alerts the exact cancellation message", () => {
    const app = createMockApp();
    alertCancelled(app);
    expect(app.alert).toHaveBeenCalledWith("Operation has been cancelled. Tata! Bye Bye! Cya!");
  });

  it("alerts a truncated error message and logs to console", () => {
    const app = createMockApp();
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    alertGeminiError(app, new Error("x".repeat(500)));
    expect(app.alert.mock.calls[0][0]).toMatch(/^Gemini AI failed: x{300}$/);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("handles non-Error throwables", () => {
    const app = createMockApp();
    jest.spyOn(console, "error").mockImplementation(() => {});
    alertGeminiError(app, "plain failure");
    expect(app.alert).toHaveBeenCalledWith("Gemini AI failed: plain failure");
  });

  it("alert failures do not produce unhandled rejections", async () => {
    const app = createMockApp({ alert: jest.fn().mockRejectedValue(new Error("host gone")) });
    jest.spyOn(console, "error").mockImplementation(() => {});
    await expect(alertGeminiError(app, new Error("boom"))).resolves.toBeUndefined();
    expect(alertCancelled(app)).resolves.toBeUndefined();
  });
});

describe("getCleanedNoteContent / showAiResponse — Happy Path", () => {
  it("fetches and cleans note content", async () => {
    const app = createMockApp();
    const out = await getCleanedNoteContent(app, "uuid-1");
    expect(app.getNoteContent).toHaveBeenCalledWith({ uuid: "uuid-1" });
    expect(out).toBe("# Note  x");
  });

  it("showAiResponse alerts with the response and returns the chosen action", async () => {
    const app = createMockApp({ alert: jest.fn().mockResolvedValue("copytxt") });
    const actions = [{ label: "Copy", value: "copytxt" }];
    const out = await showAiResponse(app, "RESP", actions);
    expect(out).toBe("copytxt");
    expect(app.alert).toHaveBeenCalledWith("Gemini AI Response: RESP", { actions });
  });
});

describe("saveAiResponse — Happy Path + Edge Cases", () => {
  it("copytxt writes to clipboard only", async () => {
    const app = createMockApp();
    await saveAiResponse(app, "copytxt", "F", "BODY");
    expect(app.writeClipboardData).toHaveBeenCalledWith("BODY");
    expect(app.createNote).not.toHaveBeenCalled();
  });

  it("newnote creates the tagged note, inserts, and navigates", async () => {
    const app = createMockApp();
    await saveAiResponse(app, "newnote", "AI_X_RES_1", "BODY");
    expect(app.createNote).toHaveBeenCalledWith("AI_X_RES_1", ["-reports/-gemini-ai"]);
    expect(app.insertNoteContent).toHaveBeenCalledWith({ uuid: "new-uuid" }, "BODY");
    expect(app.navigate).toHaveBeenCalledWith("https://www.amplenote.com/notes/new-uuid");
  });

  it("newnote rejects oversized responses before creating an empty note", async () => {
    const app = createMockApp();
    await expect(saveAiResponse(app, "newnote", "AI_X_RES_1", "x".repeat(100001))).rejects.toThrow(/too large/);
    expect(app.createNote).not.toHaveBeenCalled();
  });

  it("unknown actions are a no-op", async () => {
    const app = createMockApp();
    await saveAiResponse(app, undefined, "F", "BODY");
    expect(app.writeClipboardData).not.toHaveBeenCalled();
    expect(app.createNote).not.toHaveBeenCalled();
  });
});
