import { describe, expect, test } from "bun:test";
import { getSeasonNotice, parseSeasonInfo } from "./season-info";

const start = Date.UTC(2026, 3, 17, 12);
const end = Date.UTC(2026, 11, 7, 12);
const season = { data: { name: "abc name", start, end } };
const translations = { data: { "abc name": "Kord Breach" } };

describe("season info", () => {
  test("reads the translated name and dates", () => {
    expect(parseSeasonInfo(season, translations)).toEqual({ name: "Kord Breach", start, end });
  });

  test("never shows the raw translation key as a name", () => {
    expect(parseSeasonInfo(season, null)?.name).toBeNull();
  });

  test("rejects a payload without dates", () => {
    expect(parseSeasonInfo({ data: {} }, translations)).toBeNull();
    expect(parseSeasonInfo(null, null)).toBeNull();
  });

  test("says the data will switch only after the season has ended", () => {
    const info = { name: "Kord Breach", start, end };
    expect(getSeasonNotice(info, end)).toEqual({
      ended: true,
      text: "Season data is from Kord Breach, which ended 7 December 2026. It will switch to the new season automatically once tarkov.dev updates.",
    });
    expect(getSeasonNotice(info, end - 1)).toEqual({
      ended: false,
      text: "Season data is from Kord Breach, which ends 7 December 2026.",
    });
  });

  test("falls back to the start date when the name is missing", () => {
    expect(getSeasonNotice({ name: null, start, end }, start).text).toContain(
      "the season that started 17 April 2026"
    );
  });
});
