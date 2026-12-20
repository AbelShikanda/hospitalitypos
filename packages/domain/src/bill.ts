import { extractVAT } from "./money.js";
import { splitEvenly } from "./money.js";

export interface BillLineInput {
  id: string;
  totalMinor: number;
  taxRate?: number;
}

export interface BillAdjustments {
  discountMinor?: number;
  discountPercent?: number;
  tipMinor?: number;
  levyBps?: number;
}

export interface BillTotals {
  grossMinor: number;
  discountMinor: number;
  netMinor: number;
  taxMinor: number;
  levyMinor: number;
  levyBps: number;
  totalMinor: number;
  tipMinor: number;
  payableMinor: number;
}

export interface BillSplitGroup {
  key: string;
  lines: readonly BillLineInput[];
}

export interface BillSplitTotals extends BillTotals {
  key: string;
}

function allocateByWeights(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((value, weight) => value + weight, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);

  const raw = weights.map((weight) => (total * weight) / sum);
  const allocated = raw.map((value) => Math.floor(value));
  let remainder = total - allocated.reduce((value, part) => value + part, 0);

  const order = raw
    .map((value, index) => ({ index, fraction: value - allocated[index]! }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  for (const entry of order) {
    if (remainder <= 0) break;
    allocated[entry.index]! += 1;
    remainder -= 1;
  }

  return allocated;
}

function calculateBill(
  lines: readonly BillLineInput[],
  adjustments: BillAdjustments = {},
): { totals: BillTotals; lineDiscounts: number[] } {
  const grossMinor = lines.reduce(
    (sum, line) => sum + line.totalMinor,
    0,
  );
  const requestedDiscount =
    (adjustments.discountMinor ?? 0) +
    Math.round((grossMinor * (adjustments.discountPercent ?? 0)) / 100);
  const discountMinor = Math.max(0, Math.min(grossMinor, requestedDiscount));
  const lineDiscounts = allocateByWeights(
    discountMinor,
    lines.map((line) => line.totalMinor),
  );

  let netMinor = 0;
  let taxMinor = 0;

  lines.forEach((line, index) => {
    const discounted = line.totalMinor - lineDiscounts[index]!;
    const parts = extractVAT(discounted, line.taxRate ?? 16);
    netMinor += parts.net;
    taxMinor += parts.vat;
  });

  const tipMinor = Math.max(0, adjustments.tipMinor ?? 0);
  const levyBps = Math.max(0, Math.round(adjustments.levyBps ?? 0));
  const levyMinor = Math.round(
    (Math.max(0, grossMinor - discountMinor) * levyBps) / 10000,
  );
  const totalMinor = netMinor + taxMinor + levyMinor;

  return {
    totals: {
      grossMinor,
      discountMinor,
      netMinor,
      taxMinor,
      levyMinor,
      levyBps,
      totalMinor,
      tipMinor,
      payableMinor: totalMinor + tipMinor,
    },
    lineDiscounts,
  };
}

export function billTotals(
  lines: readonly BillLineInput[],
  adjustments: BillAdjustments = {},
): BillTotals {
  return calculateBill(lines, adjustments).totals;
}

export function splitBillByGroups(
  groups: readonly BillSplitGroup[],
  adjustments: BillAdjustments = {},
): BillSplitTotals[] {
  const lines = groups.flatMap((group) => group.lines);
  const { totals, lineDiscounts } = calculateBill(lines, adjustments);
  const groupGross = groups.map((group) =>
    group.lines.reduce((sum, line) => sum + line.totalMinor, 0),
  );
  const groupTips = allocateByWeights(totals.tipMinor, groupGross);
  let discountIndex = 0;
  const groupDiscounts = groups.map((group) => {
    let discount = 0;
    for (let index = 0; index < group.lines.length; index += 1) {
      discount += lineDiscounts[discountIndex] ?? 0;
      discountIndex += 1;
    }
    return discount;
  });
  const groupLevies = allocateByWeights(
    totals.levyMinor,
    groupGross.map((gross, index) =>
      Math.max(0, gross - (groupDiscounts[index] ?? 0)),
    ),
  );
  let lineIndex = 0;

  return groups.map((group, groupIndex) => {
    let grossMinor = 0;
    let discountMinor = 0;
    let netMinor = 0;
    let taxMinor = 0;

    for (const line of group.lines) {
      const lineDiscount = lineDiscounts[lineIndex] ?? 0;
      const parts = extractVAT(
        line.totalMinor - lineDiscount,
        line.taxRate ?? 16,
      );
      grossMinor += line.totalMinor;
      discountMinor += lineDiscount;
      netMinor += parts.net;
      taxMinor += parts.vat;
      lineIndex += 1;
    }

    const levyMinor = groupLevies[groupIndex] ?? 0;
    const totalMinor = netMinor + taxMinor + levyMinor;
    const tipMinor = groupTips[groupIndex] ?? 0;

    return {
      key: group.key,
      grossMinor,
      discountMinor,
      netMinor,
      taxMinor,
      levyMinor,
      levyBps: totals.levyBps,
      totalMinor,
      tipMinor,
      payableMinor: totalMinor + tipMinor,
    };
  });
}

export function splitBill(payableMinor: number, parts: number): number[] {
  return splitEvenly(payableMinor, parts);
}

export function splitBillByShares(
  payableMinor: number,
  shares: readonly number[],
): number[] {
  return allocateByWeights(payableMinor, shares);
}
