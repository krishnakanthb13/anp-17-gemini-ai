import plugin from "../gemini-ai.js";

describe("gemini-ai.js entry point — Happy Path", () => {
  it("registers all 16 Amplenote entry points", () => {
    expect(Object.keys(plugin).sort()).toEqual([
      "appOption", "dailyJotOption", "eventOption", "imageOption", "insertText",
      "linkOption", "linkTarget", "noteOption", "onEmbedCall", "onPluginCall",
      "renderEmbed", "replaceText", "suggestScheduledTasks", "suggestTaskTargetNotes",
      "taskOption", "validateSettings"
    ]);
  });

  it("named sub-actions keep their original labels", () => {
    expect(Object.keys(plugin.replaceText)).toEqual(["Selected Text"]);
    expect(Object.keys(plugin.noteOption)).toEqual(["Note", "Note Name Tag"]);
    expect(Object.keys(plugin.imageOption)).toEqual(["Text Image"]);
    expect(Object.keys(plugin.appOption)).toEqual([
      "Include Multiple Notes For AI Prompting",
      "Grounding with Google Search (Paid*)",
      "General AI Text Generation",
      "Gemini Chat"
    ]);
    expect(Object.keys(plugin.taskOption)).toEqual(["Task"]);
    expect(Object.keys(plugin.eventOption)).toEqual(["AI Task Analysis"]);
    expect(Object.keys(plugin.insertText)).toEqual(["Insert"]);
    expect(Object.keys(plugin.dailyJotOption)).toEqual(["Plan Today"]);
    expect(Object.keys(plugin.linkOption)).toEqual(["Link"]);
  });

  it("every named handler is a function", () => {
    const named = ["replaceText", "noteOption", "imageOption", "appOption", "taskOption", "eventOption", "insertText", "dailyJotOption", "linkOption"];
    for (const hook of named) {
      for (const handler of Object.values(plugin[hook])) {
        expect(typeof handler).toBe("function");
      }
    }
  });

  it("suggest hooks use the check/run object form", () => {
    for (const hook of ["suggestScheduledTasks", "suggestTaskTargetNotes"]) {
      expect(typeof plugin[hook].check).toBe("function");
      expect(typeof plugin[hook].run).toBe("function");
    }
  });

  it("lifecycle/communication/settings hooks are functions", () => {
    expect(typeof plugin.validateSettings).toBe("function");
    expect(typeof plugin.linkTarget).toBe("function");
    expect(typeof plugin.onPluginCall).toBe("function");
    expect(typeof plugin.renderEmbed).toBe("function");
    expect(typeof plugin.onEmbedCall).toBe("function");
  });

  it("does not register onNavigate/onNoteCreated (deliberately unused)", () => {
    expect(plugin.onNavigate).toBeUndefined();
    expect(plugin.onNoteCreated).toBeUndefined();
  });
});

describe("renderEmbed (entry) — Happy Path", () => {
  it("returns the chat HTML with model options and the default selected", () => {
    const html = plugin.renderEmbed({}, );
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("gemma-4-31b-it");
    expect(html).toContain('value="gemini-3.1-flash-lite" selected');
    expect(html).toContain("button:hover");
  });
});

describe("validateSettings (entry) — Error Handling", () => {
  it("errors when the API key setting is missing, passes when present", () => {
    expect(plugin.validateSettings({}, {})).toEqual([expect.stringContaining("Gemini API Key is required")]);
    expect(plugin.validateSettings({}, { "Gemini API Key": "k" })).toBeNull();
  });
});
