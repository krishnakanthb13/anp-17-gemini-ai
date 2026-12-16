import { cleanMarkdown, mergeAiSummaryIntoFootnote, AI_SUMMARY_HEADING } from "../lib/utils/markdown.js";

describe("cleanMarkdown — Happy Path", () => {
  it("removes HTML comments, mark tags, and blank lines", () => {
    const input = "Title <!-- hidden --> <mark class=\"hl\">bold</mark> text\n\n\nSecond line\n   \nThird";
    expect(cleanMarkdown(input)).toBe("Title  bold text\nSecond line\nThird");
  });

  it("keeps ordinary markdown (blank lines are stripped by design)", () => {
    expect(cleanMarkdown("# Heading\n- a\n- b\n\npara")).toBe("# Heading\n- a\n- b\npara");
  });
});

describe("cleanMarkdown — Edge Cases", () => {
  it("handles empty string", () => {
    expect(cleanMarkdown("")).toBe("");
  });

  it("removes nested/multiline comments", () => {
    expect(cleanMarkdown("a <!-- multi\nline --> b")).toBe("a  b");
  });

  it("removes mark tags with attributes but keeps inner text", () => {
    expect(cleanMarkdown("<mark data-x=\"1\">keep me</mark>")).toBe("keep me");
  });

  it("treats null/undefined input as empty instead of throwing", () => {
    expect(cleanMarkdown(null)).toBe("");
    expect(cleanMarkdown(undefined)).toBe("");
  });
});

describe("mergeAiSummaryIntoFootnote — Happy Path", () => {
  it("appends the AI section to an existing footnote", () => {
    expect(mergeAiSummaryIntoFootnote("my note", "SUM")).toBe(`my note\n\n${AI_SUMMARY_HEADING}\nSUM`);
  });

  it("creates the section when description is empty/null", () => {
    expect(mergeAiSummaryIntoFootnote(null, "SUM")).toBe(`${AI_SUMMARY_HEADING}\nSUM`);
    expect(mergeAiSummaryIntoFootnote("", "SUM")).toBe(`${AI_SUMMARY_HEADING}\nSUM`);
    expect(mergeAiSummaryIntoFootnote(undefined, "SUM")).toBe(`${AI_SUMMARY_HEADING}\nSUM`);
  });
});

describe("mergeAiSummaryIntoFootnote — Regression", () => {
  it("replaces a previous AI section instead of duplicating it", () => {
    const merged = mergeAiSummaryIntoFootnote(`prior\n\n${AI_SUMMARY_HEADING}\nOLD`, "NEW");
    expect(merged).toBe(`prior\n\n${AI_SUMMARY_HEADING}\nNEW`);
    expect(merged).not.toContain("OLD");
  });

  it("trims summary whitespace", () => {
    expect(mergeAiSummaryIntoFootnote("x", "  padded  ")).toBe(`x\n\n${AI_SUMMARY_HEADING}\npadded`);
  });

  it("preserves headed user sections after the AI summary", () => {
    const existing = `prior\n\n${AI_SUMMARY_HEADING}\nOLD\n\n### User Notes\ntrailing`;
    const merged = mergeAiSummaryIntoFootnote(existing, "NEW");
    expect(merged).toBe(`prior\n\n${AI_SUMMARY_HEADING}\nNEW\n\n### User Notes\ntrailing`);
  });

  it("only matches the heading as a full line (not a substring)", () => {
    const existing = "prefix ### AI Summary extra\nkeep";
    expect(mergeAiSummaryIntoFootnote(existing, "SUM")).toBe(`prefix ### AI Summary extra\nkeep\n\n${AI_SUMMARY_HEADING}\nSUM`);
  });
});
