import { makeResponseFilename } from "../lib/utils/responseFilename.js";

describe("makeResponseFilename — Happy Path", () => {
  it("builds PREFIX_YYMMDD_HHMMSS from the given date", () => {
    const date = new Date(2026, 11, 15, 9, 30, 45);
    const yymmdd = date.toISOString().slice(2, 10).replace(/-/g, ""); // date part is UTC-based, time part local
    expect(makeResponseFilename("AI_Text_Res_", date)).toBe(`AI_Text_Res_${yymmdd}_093045`);
  });

  it("defaults to now when no date is passed", () => {
    expect(makeResponseFilename("AI_Note_Res_")).toMatch(/^AI_Note_Res_\d{6}_\d{6}$/);
  });
});

describe("makeResponseFilename — Edge Cases", () => {
  it("zero-pads via ISO/toTimeString slicing for single-digit fields", () => {
    const name = makeResponseFilename("P_", new Date(2026, 0, 5, 3, 4, 5));
    expect(name).toContain("_030405");
  });
});
