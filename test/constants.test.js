import {
  GEMINI_MODELS,
  buildModelOptions,
  DEFAULT_GEMINI_MODEL,
  API_KEY_SETTING,
  GEMINI_BASE_URL,
  REPORT_TAG
} from "../lib/constants/models.js";
import {
  DISCLAIMER,
  CANCELLED_MESSAGE,
  SYSTEM_INSTRUCTION_FIELD,
  STANDARD_EXTRA_FIELDS,
  SELECTED_TEXT_PROMPT_TYPES,
  NOTE_PROMPT_TYPES,
  MULTI_NOTE_PROMPT_TYPES,
  TASK_PROMPT_TYPES,
  INSERT_PROMPT_TYPES,
  ENERGY_LEVELS,
  DAILY_JOT_PROMPT_TYPES,
  IMAGE_PROMPT_TYPES,
  LINK_PROMPT_TYPES
} from "../lib/constants/prompts.js";

describe("GEMINI_MODELS catalog — Happy Path", () => {
  it("uses real API model ids in the standardized order", () => {
    expect(GEMINI_MODELS.map((m) => m.value)).toEqual([
      "gemini-3.1-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-3-flash-preview",
      "gemma-4-31b-it",
      "gemma-4-26b-it",
      "gemini-3.6-flash",
      "gemini-2.5-flash-lite"
    ]);
  });

  it("defaults to gemini-3.1-flash-lite", () => {
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.1-flash-lite");
    expect(GEMINI_MODELS[0].value).toBe(DEFAULT_GEMINI_MODEL);
  });

  it("every model has a label carrying rate limits", () => {
    for (const m of GEMINI_MODELS) {
      expect(typeof m.label).toBe("string");
      expect(m.label).toMatch(/RPM/);
    }
  });
});

describe("buildModelOptions — Edge Cases", () => {
  it("hides legacy (retired/shutting-down) models", () => {
    const ids = buildModelOptions().map((o) => o.value);
    expect(ids).not.toContain("gemini-2.5-flash-lite");
    expect(ids).not.toContain("gemini-3.6-flash");
    expect(ids).toHaveLength(GEMINI_MODELS.filter((m) => !m.legacy).length);
  });

  it("includes the Gemma 4 IT models", () => {
    const ids = buildModelOptions().map((o) => o.value);
    expect(ids).toContain("gemma-4-31b-it");
    expect(ids).toContain("gemma-4-26b-it");
  });

  it("returns fresh objects (mutating options does not corrupt the catalog)", () => {
    const opts = buildModelOptions();
    opts[0].label = "mutated";
    expect(GEMINI_MODELS[0].label).not.toBe("mutated");
    expect(buildModelOptions()[0].label).toBeDefined();
  });

  it("options carry only label/value keys", () => {
    for (const o of buildModelOptions()) {
      expect(Object.keys(o).sort()).toEqual(["label", "value"]);
    }
  });

  it("filters by model capability (grounding/jsonSchema exclude Gemma)", () => {
    const groundingIds = buildModelOptions("grounding").map((o) => o.value);
    expect(groundingIds).toContain("gemini-3.1-flash-lite");
    expect(groundingIds).not.toContain("gemma-4-31b-it");
    const jsonIds = buildModelOptions("jsonSchema").map((o) => o.value);
    expect(jsonIds).toContain("gemini-3.1-flash-lite");
    expect(jsonIds).not.toContain("gemma-4-26b-it");
    const allIds = buildModelOptions().map((o) => o.value);
    expect(allIds).toContain("gemma-4-26b-it");
  });
});

describe("connection constants — Happy Path", () => {
  it("uses the documented setting name, REST base URL, and report tag", () => {
    expect(API_KEY_SETTING).toBe("Gemini API Key");
    expect(GEMINI_BASE_URL).toBe("https://generativelanguage.googleapis.com/v1beta");
    expect(REPORT_TAG).toBe("-reports/-gemini-ai");
  });
});

describe("prompt constants — Happy Path", () => {
  it("disclaimer and cancel strings are exact", () => {
    expect(DISCLAIMER.startsWith("Disclaimer: Please be aware")).toBe(true);
    expect(CANCELLED_MESSAGE).toBe("Operation has been cancelled. Tata! Bye Bye! Cya!");
  });

  it("extra prompt fields keep their labels, placeholders, and types", () => {
    expect(STANDARD_EXTRA_FIELDS.map((f) => f.label)).toEqual([
      "Add contextual information",
      "Specify any constraints",
      "Define the format of the response",
      "Specify the tone or style",
      "Other Free Text requests"
    ]);
    expect(SYSTEM_INSTRUCTION_FIELD.type).toBe("text");
    expect(SYSTEM_INSTRUCTION_FIELD.placeholder).toContain("You are a cat");
  });

  it("every prompting-type list is non-empty {label,value} pairs with unique values", () => {
    const lists = [
      SELECTED_TEXT_PROMPT_TYPES, NOTE_PROMPT_TYPES, MULTI_NOTE_PROMPT_TYPES,
      TASK_PROMPT_TYPES, INSERT_PROMPT_TYPES, DAILY_JOT_PROMPT_TYPES,
      IMAGE_PROMPT_TYPES, LINK_PROMPT_TYPES, ENERGY_LEVELS
    ];
    for (const list of lists) {
      expect(list.length).toBeGreaterThan(0);
      const values = list.map((o) => o.value);
      expect(new Set(values).size).toBe(values.length);
      for (const o of list) {
        expect(typeof o.label).toBe("string");
        expect(typeof o.value).toBe("string");
      }
    }
  });
});

describe("prompt constants — Regression", () => {
  it("insert list starts with Explain/Define (Points) unlike selected-text list", () => {
    expect(INSERT_PROMPT_TYPES[0].value).toBe("Explain or Define this text as points");
    expect(SELECTED_TEXT_PROMPT_TYPES[0].value).toBe("Summarize this text");
  });

  it("energy levels include the daily-jot default", () => {
    expect(ENERGY_LEVELS.map((o) => o.value)).toContain("Normal - Calm, Relaxed");
    expect(ENERGY_LEVELS).toHaveLength(4);
  });

  it("task list default (reasons) is present", () => {
    expect(TASK_PROMPT_TYPES.map((o) => o.value)).toContain(
      "Outline reasons to accomplish this task, adding motivational quotes, affirmations, or positive reinforcements bullet points."
    );
  });
});
