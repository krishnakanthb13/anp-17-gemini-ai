import { jest } from "@jest/globals";
import { renderGeminiChatEmbed, handleOpenGeminiChat } from "../lib/features/geminiChatEmbed.js";
import { buildModelOptions, DEFAULT_GEMINI_MODEL } from "../lib/constants/models.js";

describe("renderGeminiChatEmbed — Happy Path", () => {
  it("renders a full HTML page with heading, prompt box, and all picker models", () => {
    const html = renderGeminiChatEmbed({});
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("<h3>Gemini AI</h3>");
    expect(html).toContain('id="prompt"');
    expect(html).toContain('id="model"');
    for (const model of buildModelOptions()) {
      expect(html).toContain(`value="${model.value}"`);
    }
    expect(html).toContain(`value="${DEFAULT_GEMINI_MODEL}" selected`);
  });
});

describe("renderGeminiChatEmbed — UI (prettify pass)", () => {
  it("has hover and disabled button states and sans-serif typography", () => {
    const html = renderGeminiChatEmbed({});
    expect(html).toContain("button:hover");
    expect(html).toContain("button:disabled");
    expect(html).toContain("font-family: sans-serif");
  });

  it("never injects via innerHTML; results render through textContent", () => {
    const html = renderGeminiChatEmbed({});
    expect(html).not.toContain("innerHTML");
    expect(html).toContain("textContent");
    expect(html).toContain("window.callAmplenotePlugin");
    expect(html).toContain("Promise.resolve().then");
  });

  it("uses descriptive element variable names (regression: q/m rename)", () => {
    const html = renderGeminiChatEmbed({});
    expect(html).toContain("promptInput");
    expect(html).toContain("modelSelect");
    expect(html).not.toContain('getElementById("q")');
  });
});

describe("handleOpenGeminiChat — Happy Path + Edge Cases", () => {
  it("opens the sidebar embed with no alert on success", async () => {
    const app = {
      openSidebarEmbed: jest.fn().mockResolvedValue(true),
      alert: jest.fn().mockResolvedValue(undefined)
    };
    await handleOpenGeminiChat(app);
    expect(app.openSidebarEmbed).toHaveBeenCalledWith({ aspectRatio: 0.75, id: "gemini-chat" });
    expect(app.alert).not.toHaveBeenCalled();
  });

  it("alerts the fallback guidance when the client cannot show the embed", async () => {
    const app = {
      openSidebarEmbed: jest.fn().mockResolvedValue(false),
      alert: jest.fn().mockResolvedValue(undefined)
    };
    await handleOpenGeminiChat(app);
    expect(app.alert.mock.calls[0][0]).toContain("not available on this client");

    const undefinedApp = {
      openSidebarEmbed: jest.fn().mockResolvedValue(undefined),
      alert: jest.fn().mockResolvedValue(undefined)
    };
    await handleOpenGeminiChat(undefinedApp);
    expect(undefinedApp.alert.mock.calls[0][0]).toContain("not available on this client");
  });

  it("alerts instead of throwing when opening fails", async () => {
    const app = {
      openSidebarEmbed: jest.fn().mockRejectedValue(new Error("peek unavailable")),
      alert: jest.fn().mockResolvedValue(undefined)
    };
    await handleOpenGeminiChat(app); // must not throw
    expect(app.alert.mock.calls[0][0]).toContain("Could not open");
  });
});
