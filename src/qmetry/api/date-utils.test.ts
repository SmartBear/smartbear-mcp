import { describe, expect, it } from "vitest";
import {
  convertDateFields,
  findDateFormat,
  RELEASE_CYCLE_DATE_FIELDS,
  resolveProjectDateFormat,
} from "../client/date-utils";

describe("findDateFormat", () => {
  it.each([
    [1, "MM-dd-yyyy"],
    [2, "dd-MM-yyyy"],
    [3, "yyyy-MM-dd"],
    [4, "dd-MMM-yyyy"],
    ["2", "dd-MM-yyyy"],
  ])("maps dateTimeFormatID %s to %s", (id, expected) => {
    expect(findDateFormat({ dateTimeFormatID: id })).toBe(expected);
  });

  it.each([
    [undefined],
    [{}],
    [{ dateTimeFormatID: 99 }],
  ])("returns undefined for %j", (info) => {
    expect(findDateFormat(info)).toBeUndefined();
  });

  it("resolveProjectDateFormat still falls back to ISO", () => {
    expect(resolveProjectDateFormat({})).toBe("yyyy-MM-dd");
  });
});

describe("convertDateFields", () => {
  it("converts ISO and other common formats in place", () => {
    const release: Record<string, unknown> = {
      name: "R1",
      startDate: "2026-11-18",
      targetDate: "31-Dec-2026",
    };

    const invalid = convertDateFields(
      release,
      RELEASE_CYCLE_DATE_FIELDS,
      "dd-MM-yyyy",
    );

    expect(invalid).toEqual([]);
    expect(release).toEqual({
      name: "R1",
      startDate: "18-11-2026",
      targetDate: "31-12-2026",
    });
  });

  it("leaves missing, blank and non-string values alone", () => {
    const cycle: Record<string, unknown> = { startDate: "  ", targetDate: 5 };

    expect(
      convertDateFields(cycle, RELEASE_CYCLE_DATE_FIELDS, "MM-dd-yyyy"),
    ).toEqual([]);
    expect(cycle).toEqual({ startDate: "  ", targetDate: 5 });
  });

  it.each([
    "2026-02-30",
    "2026-13-01",
    "next Friday",
  ])("reports %s as invalid and leaves it unchanged", (value) => {
    const cycle: Record<string, unknown> = {
      startDate: value,
      targetDate: "2026-03-01",
    };

    expect(
      convertDateFields(cycle, RELEASE_CYCLE_DATE_FIELDS, "MM-dd-yyyy"),
    ).toEqual(["startDate"]);
    expect(cycle).toEqual({ startDate: value, targetDate: "03-01-2026" });
  });
});
