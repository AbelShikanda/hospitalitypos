import { describe, expect, it } from "vitest";
import { buildPdf, buildXlsx } from "./export.js";

const rows = [
  ["metric", "value"],
  ["gross_minor", 173400],
  ["levy_minor", 3400],
];

describe("report exports", () => {
  it("builds an XLSX workbook", async () => {
    const bytes = new Uint8Array(await buildXlsx(rows, "summary"));
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes.length).toBeGreaterThan(100);
  });

  it("builds a PDF document", async () => {
    const bytes = new Uint8Array(await buildPdf(rows, "Report: summary"));
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("%PDF");
    expect(bytes.length).toBeGreaterThan(100);
  });
});
