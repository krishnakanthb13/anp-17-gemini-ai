import { jest } from "@jest/globals";
import { handleTaskAnalysis, handleEventTaskAnalysis } from "../lib/features/taskAnalysis.js";

function createMockApp(overrides = {}) {
  return {
    settings: { "Gemini API Key": "test-key" },
    prompt: jest.fn(),
    alert: jest.fn().mockResolvedValue(undefined),
    writeClipboardData: jest.fn().mockResolvedValue(undefined),
    createNote: jest.fn().mockResolvedValue("new-uuid"),
    insertNoteContent: jest.fn().mockResolvedValue(undefined),
    findNote: jest.fn().mockResolvedValue({ uuid: "new-uuid" }),
    updateTask: jest.fn().mockResolvedValue(undefined),
    getTask: jest.fn(),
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

const STD_RESULT = ["gemini-3.1-flash-lite", "Outline reasons to accomplish this task, adding motivational quotes, affirmations, or positive reinforcements bullet points.", "", "", "", "", "", ""];
const TASK = { uuid: "task-1", content: "Write the report", important: true, urgent: false, startAt: 1700000000, endAt: 1700003600, score: 3 };

describe("handleTaskAnalysis — Happy Path", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("sends task details in the prompt and links the new note back onto the task", async () => {
    const app = createMockApp();
    app.getTask.mockResolvedValue({ ...TASK, content: "Write the report (latest)" });
    app.prompt.mockResolvedValue(STD_RESULT);
    app.alert.mockResolvedValue("newnote");
    const fetchMock = stubGemini("TASK PLAN");
    await handleTaskAnalysis(app, TASK);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.contents[0].parts[0].text).toContain("Task Content: Write the report.");
    expect(body.contents[0].parts[0].text).toContain("Important: true.");
    expect(app.createNote.mock.calls[0][0]).toMatch(/^AI_Task_Res_\d{6}_\d{6}$/);
    expect(app.getTask).toHaveBeenCalledWith("task-1");
    expect(app.updateTask.mock.calls[0][0]).toBe("task-1");
    expect(app.updateTask.mock.calls[0][1].content).toContain("Write the report (latest)");
    expect(app.updateTask.mock.calls[0][1].content).toMatch(
      /\[AI_Task_Res_\d{6}_\d{6}\]\(https:\/\/www\.amplenote\.com\/notes\/new-uuid\)/
    );
    const saved = app.insertNoteContent.mock.calls[0][1];
    expect(saved).toContain("**Task Details**");
    expect(saved).toContain("> Task Content: Write the report.");
  });

  it("warns when the task disappears before linking, and when updateTask returns false", async () => {
    const app = createMockApp();
    app.getTask.mockResolvedValue(null);
    app.prompt.mockResolvedValue(STD_RESULT);
    app.alert.mockResolvedValue("newnote");
    stubGemini("TASK PLAN");
    await handleTaskAnalysis(app, TASK);
    expect(app.updateTask).not.toHaveBeenCalled();
    expect(app.alert.mock.calls.some(([m]) => String(m).includes("no longer exists"))).toBe(true);

    const app2 = createMockApp();
    app2.getTask.mockResolvedValue(TASK);
    app2.updateTask.mockResolvedValue(false);
    app2.prompt.mockResolvedValue(STD_RESULT);
    app2.alert.mockResolvedValue("newnote");
    stubGemini("TASK PLAN");
    await handleTaskAnalysis(app2, TASK);
    expect(app2.alert.mock.calls.some(([m]) => String(m).includes("link could not be added"))).toBe(true);
  });

  it("copy path writes clipboard and does not touch the task", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(STD_RESULT);
    app.alert.mockResolvedValue("copytxt");
    stubGemini("TASK PLAN");
    await handleTaskAnalysis(app, TASK);
    expect(app.writeClipboardData).toHaveBeenCalled();
    expect(app.updateTask).not.toHaveBeenCalled();
  });

  it("cancel alerts and never calls Gemini", async () => {
    const app = createMockApp();
    app.prompt.mockResolvedValue(null);
    global.fetch = jest.fn();
    await handleTaskAnalysis(app, TASK);
    expect(app.alert).toHaveBeenCalledWith(expect.stringContaining("cancelled"));
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("handleEventTaskAnalysis — Happy Path + Error Handling", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("loads the task by UUID and runs the same analysis flow", async () => {
    const app = createMockApp();
    app.getTask.mockResolvedValue(TASK);
    app.prompt.mockResolvedValue(STD_RESULT);
    app.alert.mockResolvedValue("copytxt");
    stubGemini("EVENT PLAN");
    await handleEventTaskAnalysis(app, "task-1");
    expect(app.getTask).toHaveBeenCalledWith("task-1");
    expect(app.prompt).toHaveBeenCalled();
    expect(app.writeClipboardData.mock.calls[0][0]).toContain("EVENT PLAN");
  });

  it("alerts when the task cannot be loaded", async () => {
    const app = createMockApp();
    app.getTask.mockResolvedValue(null);
    await handleEventTaskAnalysis(app, "missing");
    expect(app.alert).toHaveBeenCalledWith("Could not load that task.");
    expect(app.prompt).not.toHaveBeenCalled();
  });

  it("getTask rejection surfaces an alert instead of throwing (regression: preamble guard)", async () => {
    const app = createMockApp();
    app.getTask.mockRejectedValue(new Error("offline"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    await handleEventTaskAnalysis(app, "task-1"); // must not throw
    expect(app.alert.mock.calls.some(([m]) => String(m).includes("Gemini AI failed"))).toBe(true);
  });
});
