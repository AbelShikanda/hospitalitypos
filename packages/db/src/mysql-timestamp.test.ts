import { describe, expect, it } from "vitest";
import { toMysqlTimestamp } from "./mysql-timestamp.js";

describe("MySQL timestamp conversion", () => {
  it("converts ISO timestamps to MySQL datetime literals", () => {
    expect(toMysqlTimestamp("2026-12-03T07:15:31.882Z")).toBe(
      "2026-12-03 07:15:31.882",
    );
    expect(toMysqlTimestamp("2026-12-03T07:15:31Z")).toBe(
      "2026-12-03 07:15:31.000",
    );
    expect(toMysqlTimestamp("not-a-date")).toBeUndefined();
  });
});
