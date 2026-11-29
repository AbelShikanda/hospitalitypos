import type { PrintPayload } from "./printer.js";

type TicketItem = {
  name: string;
  quantity: number;
  course: string;
  notes: string | null;
  modifiers: Array<{ name: string }>;
};

export function kitchenTicketPayload(
  order: { number: string; notes: string | null },
  stationName: string,
  items: TicketItem[],
): PrintPayload {
  const lines = [
    stationName.toUpperCase(),
    order.number,
    "-".repeat(32),
    ...items.map(
      (item) =>
        `${item.quantity}x ${item.name}${item.course ? ` (${item.course})` : ""}`,
    ),
    ...items.flatMap((item) => [
      ...item.modifiers.map((modifier) => `  ${modifier.name}`),
      ...(item.notes ? [`  note: ${item.notes}`] : []),
    ]),
    ...(order.notes ? [`Order note: ${order.notes}`] : []),
    "-".repeat(32),
  ];
  const text = `${lines.join("\n")}\n`;
  const bytes = Buffer.concat([
    Buffer.from(text, "utf8"),
    Buffer.from([0x1d, 0x56, 0x42, 0x00]),
  ]);
  return {
    text,
    bytes: bytes.toString("base64"),
    kickDrawer: false,
  };
}
