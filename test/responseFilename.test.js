import { makeResponseFilename } from "../lib/utils/responseFilename.js";

describe("makeResponseFilename — Happy Path", () => {
  it("builds PREFIX_YYMMDD_HHMMSS using UTC consistently", () => {
    const date = new Date("2026-12-15T09:30:45Z");
    expect(makeResponseFilename("AI_Text_Res_", date)).toBe("AI_Text_Res_261215_093045");
  });

  it("defaults to now when no date is passed", () => {
    expect(makeResponseFilename("AI_Note_Res_")).toMatch(/^AI_Note_Res_\d{6}_\d{6}$/);
  });
});

describe("makeResponseFilename — Edge Cases + Regression", () => {
  it("zero-pads single-digit fields", () => {
    const name = makeResponseFilename("P_", new Date("2026-01-05T03:04:05Z"));
    expect(name).toBe("P_260105_030405");
  });

  it("date and time both come from the same (UTC) instant", () => {
    const date = new Date("2026-12-31T23:59:59Z");
    expect(makeResponseFilename("X_", date)).toBe("X_261231_235959");
  });

  it("falls back to now for an invalid Date", () => {
    expect(makeResponseFilename("AI_X_", new Date("not a date"))).toMatch(/^AI_X_\d{6}_\d{6}$/);
  });
});
