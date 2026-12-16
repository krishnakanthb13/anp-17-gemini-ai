import { extractTextFromHtml, truncateText } from "../lib/utils/webText.js";

describe("extractTextFromHtml — regex fallback entities", () => {
  it("decodes numeric and hex entities in the fallback path", () => {
    const html = "<p>It&#39;s &#x2014; fine &amp; dandy</p>";
    const text = extractTextFromHtml(html);
    expect(text).toContain("It's");
    expect(text).toContain("\u2014");
    expect(text).toContain("& dandy");
  });
});

// jest testEnvironment is "node": DOMParser is absent, so the regex fallback runs.
describe("extractTextFromHtml — Happy Path", () => {
  it("strips tags and keeps visible text", () => {
    const html = "<html><body><h1>Title</h1><p>Hello <b>world</b></p></body></html>";
    expect(extractTextFromHtml(html)).toContain("Title");
    expect(extractTextFromHtml(html)).toContain("Hello world");
  });

  it("decodes common entities", () => {
    expect(extractTextFromHtml("<p>Tom &amp; Jerry &lt;3 &quot;hi&quot; &#39;x&#39;</p>"))
      .toContain("Tom & Jerry <3 \"hi\" 'x'");
  });
});

describe("extractTextFromHtml — Edge Cases", () => {
  it("removes script and style blocks", () => {
    const html = "<style>body{color:red}</style><script>evil()</script><p>keep me</p>";
    const out = extractTextFromHtml(html);
    expect(out).toContain("keep me");
    expect(out).not.toContain("evil");
    expect(out).not.toContain("color");
  });

  it("returns empty string for empty/nullish input", () => {
    expect(extractTextFromHtml("")).toBe("");
    expect(extractTextFromHtml(null)).toBe("");
    expect(extractTextFromHtml(undefined)).toBe("");
  });

  it("collapses whitespace runs", () => {
    expect(extractTextFromHtml("<p>a</p>   \n\n  <p>b</p>")).toBe("a b");
  });
});

describe("truncateText — Happy Path + Edge Cases", () => {
  it("returns text unchanged when under the cap", () => {
    expect(truncateText("short", 100)).toBe("short");
  });

  it("truncates with a marker when over the cap", () => {
    const out = truncateText("x".repeat(200), 50);
    expect(out.startsWith("x".repeat(50))).toBe(true);
    expect(out).toContain("[truncated]");
  });

  it("handles nullish input", () => {
    expect(truncateText(null, 10)).toBe("");
  });
});
