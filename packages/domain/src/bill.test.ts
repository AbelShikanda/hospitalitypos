import { describe, expect, it } from "vitest";
import {
  billTotals,
  splitBill,
  splitBillByGroups,
  splitBillByShares,
} from "./bill.js";

const lines = [
  { id: "a", totalMinor: 116000, taxRate: 16 },
  { id: "b", totalMinor: 58000, taxRate: 16 },
];

describe("bill totals", () => {
  it("derives net and VAT from VAT-inclusive lines", () => {
    expect(billTotals(lines)).toEqual({
      grossMinor: 174000,
      discountMinor: 0,
      netMinor: 150000,
      taxMinor: 24000,
      levyMinor: 0,
      levyBps: 0,
      totalMinor: 174000,
      tipMinor: 0,
      payableMinor: 174000,
    });
  });

  it("allocates a fixed discount deterministically", () => {
    expect(billTotals(lines, { discountMinor: 10000 })).toMatchObject({
      discountMinor: 10000,
      totalMinor: 164000,
      payableMinor: 164000,
    });
  });

  it("applies a percentage discount to the gross amount", () => {
    expect(billTotals(lines, { discountPercent: 10 })).toMatchObject({
      discountMinor: 17400,
      netMinor: 135000,
      taxMinor: 21600,
      totalMinor: 156600,
    });
  });

  it("adds an untaxed tip to the payable amount", () => {
    expect(billTotals(lines, { tipMinor: 5000 })).toMatchObject({
      totalMinor: 174000,
      tipMinor: 5000,
      payableMinor: 179000,
    });
  });

  it("adds a catering levy after discounts", () => {
    expect(
      billTotals(lines, { discountMinor: 17400, levyBps: 200 }),
    ).toMatchObject({
      grossMinor: 174000,
      discountMinor: 17400,
      levyMinor: 3132,
      totalMinor: 159732,
    });
  });

  it("caps discounts at the gross amount", () => {
    expect(billTotals(lines, { discountMinor: 999999 }).discountMinor).toBe(
      174000,
    );
  });
});

describe("bill splits", () => {
  it("splits evenly with deterministic remainders", () => {
    expect(splitBill(100, 3)).toEqual([34, 33, 33]);
  });

  it("splits by shares", () => {
    expect(splitBillByShares(100, [1, 2, 1])).toEqual([25, 50, 25]);
  });

  it("splits by item or seat without losing discounts, tax or tips", () => {
    const split = splitBillByGroups(
      [
        { key: "seat-1", lines: [lines[0]!] },
        { key: "seat-2", lines: [lines[1]!] },
      ],
      { discountMinor: 10000, tipMinor: 5000 },
    );
    const full = billTotals(lines, { discountMinor: 10000, tipMinor: 5000 });

    expect(split).toHaveLength(2);
    expect(split[0]).toMatchObject({
      key: "seat-1",
      grossMinor: 116000,
      discountMinor: 6667,
      tipMinor: 3333,
    });
    expect(split[1]).toMatchObject({
      key: "seat-2",
      grossMinor: 58000,
      discountMinor: 3333,
      tipMinor: 1667,
    });
    expect(
      split.reduce((sum, part) => sum + part.payableMinor, 0),
    ).toBe(full.payableMinor);
    expect(
      split.reduce((sum, part) => sum + part.taxMinor, 0),
    ).toBe(full.taxMinor);
  });

  it("allocates the catering levy across split groups", () => {
    const adjustments = { discountMinor: 10000, levyBps: 200 };
    const split = splitBillByGroups(
      [
        { key: "seat-1", lines: [lines[0]!] },
        { key: "seat-2", lines: [lines[1]!] },
      ],
      adjustments,
    );
    const full = billTotals(lines, adjustments);

    expect(split.reduce((sum, part) => sum + part.levyMinor, 0)).toBe(
      full.levyMinor,
    );
    expect(split.reduce((sum, part) => sum + part.payableMinor, 0)).toBe(
      full.payableMinor,
    );
  });
});
