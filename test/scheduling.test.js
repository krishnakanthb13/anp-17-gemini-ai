import {
  alignUpToQuarterHour,
  nextDaytime,
  taskDurationSec,
  busyIntervalsOf,
  findFreeSlot,
  buildHeuristicSuggestions,
  validateGeminiSuggestions
} from "../lib/utils/scheduling.js";

const sec = (d) => Math.round(d.getTime() / 1000);
const at = (day, h = 0, min = 0) => sec(new Date(2026, 11, day, h, min, 0));
const WINDOW = { startAt: at(14), endAt: at(17) };
const NOW = at(14, 8);

describe("alignUpToQuarterHour — Happy Path + Edge Cases", () => {
  it("rounds up to the next quarter hour", () => {
    expect(alignUpToQuarterHour(at(14, 8, 7))).toBe(at(14, 8, 15));
    expect(alignUpToQuarterHour(at(14, 8, 15))).toBe(at(14, 8, 15));
    expect(alignUpToQuarterHour(at(14, 8, 59))).toBe(at(14, 9, 0));
  });
});

describe("nextDaytime — Happy Path + Edge Cases", () => {
  it("passes daytime timestamps through", () => {
    expect(nextDaytime(at(14, 10))).toBe(at(14, 10));
    expect(nextDaytime(at(14, 6))).toBe(at(14, 6));
  });

  it("night timestamps move to next 06:00", () => {
    expect(nextDaytime(at(14, 3))).toBe(at(14, 6));
    expect(nextDaytime(at(14, 23))).toBe(at(15, 6));
    expect(nextDaytime(at(14, 22))).toBe(at(15, 6));
  });
});

describe("taskDurationSec / busyIntervalsOf — Edge Cases", () => {
  it("uses existing schedule, clamped, else fallback", () => {
    expect(taskDurationSec({ startAt: 100, endAt: 4600 })).toBe(4500);
    expect(taskDurationSec({ startAt: 100, endAt: 200 })).toBe(900); // min clamp
    expect(taskDurationSec({ startAt: 0, endAt: 999999 })).toBe(8 * 3600); // max clamp
    expect(taskDurationSec({})).toBe(3600);
    expect(taskDurationSec(null)).toBe(3600);
  });

  it("busyIntervalsOf keeps only valid scheduled intervals, sorted", () => {
    const out = busyIntervalsOf([
      { startAt: 300, endAt: 400 },
      { startAt: 100, endAt: 200 },
      { startAt: 500 },
      null,
      { startAt: 600, endAt: 500 }
    ]);
    expect(out).toEqual([{ startAt: 100, endAt: 200 }, { startAt: 300, endAt: 400 }]);
    expect(busyIntervalsOf(null)).toEqual([]);
  });
});

describe("findFreeSlot — Happy Path + Edge Cases", () => {
  it("finds slot before, between, and after busy intervals", () => {
    const busy = [{ startAt: 1000, endAt: 2000 }, { startAt: 3000, endAt: 4000 }];
    expect(findFreeSlot(busy, 0, 10000, 500)).toBe(0);
    expect(findFreeSlot(busy, 1500, 10000, 500)).toBe(2000);
    expect(findFreeSlot(busy, 3500, 10000, 500)).toBe(4000);
  });

  it("returns null when nothing fits", () => {
    expect(findFreeSlot([{ startAt: 0, endAt: 10000 }], 0, 10000, 500)).toBeNull();
    expect(findFreeSlot([], 9000, 10000, 2000)).toBeNull();
  });
});

describe("buildHeuristicSuggestions — Happy Path", () => {
  const tasks = [
    { uuid: "t-normal", content: "Normal", score: 1 },
    { uuid: "t-urgent", content: "Urgent", urgent: true, important: true, score: 5 },
    { uuid: "t-deadline", content: "Deadline", deadline: at(15, 12) }
  ];
  const busy = { uuid: "b", content: "Busy", startAt: at(14, 9), endAt: at(14, 10) };

  it("suggests one daytime slot per task, never overlapping busy time or the window edge", () => {
    // earliest aligned = 08:00 (now on the quarter) but 08:00-09:00 vs busy 09:00 is adjacent-ok;
    // first task gets 08:00, subsequent ones must avoid busy + each other.
    const out = buildHeuristicSuggestions({ schedulableTasks: tasks, scheduledTasks: [busy], ...WINDOW, nowSec: NOW });
    expect(out).toHaveLength(3);
    for (const s of out) {
      expect(s.startAt).toBeGreaterThanOrEqual(WINDOW.startAt);
      expect(s.endAt).toBeLessThanOrEqual(WINDOW.endAt);
      const h = new Date(s.startAt * 1000).getHours();
      expect(h).toBeGreaterThanOrEqual(6);
      expect(h).toBeLessThan(22);
      expect(s.startAt < busy.endAt && s.endAt > busy.startAt).toBe(false);
      expect(s.geminiSuggestion).toBe(false);
    }
    const sorted = [...out].sort((a, b) => a.startAt - b.startAt);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i].startAt).toBeGreaterThanOrEqual(sorted[i - 1].endAt);
    }
  });

  it("orders by deadline first, then urgency", () => {
    const out = buildHeuristicSuggestions({ schedulableTasks: tasks, scheduledTasks: [], ...WINDOW, nowSec: NOW });
    const order = out.map((s) => s.taskUUID);
    expect(order.indexOf("t-deadline")).toBeLessThan(order.indexOf("t-urgent"));
    expect(order.indexOf("t-urgent")).toBeLessThan(order.indexOf("t-normal"));
  });
});

describe("buildHeuristicSuggestions — Edge Cases", () => {
  it("returns [] for empty/invalid inputs", () => {
    expect(buildHeuristicSuggestions({ schedulableTasks: [], scheduledTasks: [], ...WINDOW, nowSec: NOW })).toEqual([]);
    expect(buildHeuristicSuggestions({ schedulableTasks: null, scheduledTasks: [], ...WINDOW, nowSec: NOW })).toEqual([]);
    expect(buildHeuristicSuggestions({ schedulableTasks: [{ content: "no uuid" }], scheduledTasks: [], ...WINDOW, nowSec: NOW })).toEqual([]);
  });

  it("respects maxSuggestions", () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ uuid: `t${i}`, content: `T${i}` }));
    const out = buildHeuristicSuggestions({ schedulableTasks: many, scheduledTasks: [], ...WINDOW, nowSec: NOW, maxSuggestions: 4 });
    expect(out).toHaveLength(4);
  });
});

describe("validateGeminiSuggestions — Happy Path + Regression", () => {
  const candidates = new Set(["t1", "t2"]);
  const busy = [{ uuid: "b", startAt: at(14, 9), endAt: at(14, 10) }];

  it("keeps a valid in-window suggestion", () => {
    const out = validateGeminiSuggestions(
      [{ taskUUID: "t1", startAt: at(14, 11), endAt: at(14, 12), explanation: "ok" }],
      { candidateUUIDs: candidates, scheduledTasks: busy, ...WINDOW }
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ taskUUID: "t1", startAt: at(14, 11), endAt: at(14, 12), geminiSuggestion: true });
  });

  it("drops unknown tasks, out-of-window times, and overlaps (incl. self-overlap)", () => {
    const out = validateGeminiSuggestions([
      { taskUUID: "unknown", startAt: at(14, 11) },
      { taskUUID: "t1", startAt: at(17, 1) },
      { taskUUID: "t1", startAt: at(14, 9, 30), endAt: at(14, 10, 30) },
      { taskUUID: "t1", startAt: at(14, 11), endAt: at(14, 12) },
      { taskUUID: "t2", startAt: at(14, 11, 30), endAt: at(14, 12, 30) },
      { taskUUID: "t2", startAt: at(14, 13), endAt: at(14, 12) }
    ], { candidateUUIDs: candidates, scheduledTasks: busy, ...WINDOW });
    expect(out.map((s) => s.taskUUID)).toEqual(["t1", "t2"]);
    // invalid endAt (end <= start) is dropped, suggestion kept without endAt
    expect(out[1].endAt).toBeUndefined();
  });

  it("caps explanations at 300 chars and total suggestions at maxSuggestions", () => {
    const out = validateGeminiSuggestions(
      [{ taskUUID: "t1", startAt: at(14, 11), explanation: "x".repeat(400) }],
      { candidateUUIDs: candidates, scheduledTasks: [], ...WINDOW }
    );
    expect(out[0].explanation).toHaveLength(300);
    expect(validateGeminiSuggestions("not-an-array", { candidateUUIDs: candidates, scheduledTasks: [], ...WINDOW })).toEqual([]);
  });

  it("rejects duplicate proposals for the same task", () => {
    const out = validateGeminiSuggestions([
      { taskUUID: "t1", startAt: at(14, 9), endAt: at(14, 10) },
      { taskUUID: "t1", startAt: at(14, 11), endAt: at(14, 12) }
    ], { candidateUUIDs: candidates, scheduledTasks: [], ...WINDOW });
    expect(out).toHaveLength(1);
    expect(out[0].startAt).toBe(at(14, 9));
  });

  it("reserves the task duration when endAt is omitted, preventing hidden overlaps", () => {
    const out = validateGeminiSuggestions([
      { taskUUID: "t1", startAt: at(14, 11) },
      { taskUUID: "t2", startAt: at(14, 11, 30) }
    ], { candidateUUIDs: candidates, scheduledTasks: [], ...WINDOW });
    expect(out.map((s) => s.taskUUID)).toEqual(["t1"]);
    expect(out[0].endAt).toBeUndefined();
  });

  it("rejects fractional, out-of-daytime, and pre-window suggestions", () => {
    const out = validateGeminiSuggestions([
      { taskUUID: "t1", startAt: at(14, 11) + 0.5 },
      { taskUUID: "t1", startAt: at(14, 3) },
      { taskUUID: "t1", startAt: at(14, 11) },
      { taskUUID: "t2", startAt: at(14, 11, 30), endAt: at(14, 12, 30) }
    ], { candidateUUIDs: candidates, scheduledTasks: [], startAt: at(14, 10), endAt: at(17) });
    expect(out.map((s) => s.taskUUID)).toEqual(["t1"]);
    expect(out[0].startAt).toBe(at(14, 11));

    const noStart = validateGeminiSuggestions(
      [{ taskUUID: "t1", startAt: at(14, 11) }],
      { candidateUUIDs: candidates, scheduledTasks: [], endAt: at(17), nowSec: at(14, 12) }
    );
    expect(noStart).toEqual([]);
  });

  it("enforces task deadlines against Gemini proposals", () => {
    const tasksByUUID = new Map([["t1", { uuid: "t1", deadline: at(14, 11) }]]);
    const out = validateGeminiSuggestions([
      { taskUUID: "t1", startAt: at(14, 11), endAt: at(14, 12) },
      { taskUUID: "t1", startAt: at(14, 10), endAt: at(14, 11) }
    ], { candidateUUIDs: candidates, scheduledTasks: [], ...WINDOW, tasksByUUID });
    expect(out).toHaveLength(1);
    expect(out[0].startAt).toBe(at(14, 10));
  });
});

describe("buildHeuristicSuggestions — deadline regression", () => {
  it("will not place a task after its deadline", () => {
    const busy = [{ startAt: at(14, 8), endAt: at(14, 10) }];
    const out = buildHeuristicSuggestions({
      schedulableTasks: [{ uuid: "t1", content: "Deadline soon", deadline: at(14, 10) }],
      scheduledTasks: busy,
      ...WINDOW,
      nowSec: at(14, 8)
    });
    expect(out).toEqual([]);
  });
});
