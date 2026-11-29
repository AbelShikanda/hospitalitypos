import { expect, it } from "vitest";
import { hostedFetch } from "./hosted.js";

async function json(response: Response) {
  return (await response.json()) as Record<string, unknown>;
}

it("serves the hosted demo from an in-memory IndexedDB fallback", async () => {
  const bootstrap = await json(await hostedFetch("/api/bootstrap"));
  expect(bootstrap.tenant).toMatchObject({ name: "Hospitality POS Demo" });
  expect(bootstrap.staff).toEqual([
    { id: "hosted-owner", name: "Demo Owner", role: "owner" },
  ]);

  const session = await json(await hostedFetch("/api/auth/session"));
  expect(session).toMatchObject({ role: "owner", must_change_pin: false });

  const menu = (await json(await hostedFetch("/api/menu"))) as {
    categories: Array<{ items: Array<{ id: string }> }>;
  };
  expect(menu.categories).toHaveLength(4);
  const firstItem = menu.categories[1]!.items[0]!;

  const created = await hostedFetch("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      id: "order-demo",
      venue_id: "hosted-venue",
      table_id: "table-t1",
      send: true,
      idempotency_key: "create-1",
      items: [{ item_id: firstItem.id, quantity: 2 }],
    }),
  });
  expect(created.status).toBe(201);
  const order = await json(created);
  expect(order).toMatchObject({
    id: "order-demo",
    number: "#0001",
    status: "sent",
    table_id: "table-t1",
  });

  const repeated = await json(
    await hostedFetch("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        id: "order-other",
        idempotency_key: "create-1",
        items: [{ item_id: firstItem.id, quantity: 1 }],
      }),
    }),
  );
  expect(repeated.id).toBe("order-demo");

  const appended = await hostedFetch("/api/orders/order-demo/items", {
    method: "POST",
    body: JSON.stringify({
      send: false,
      idempotency_key: "append-1",
      items: [{ item_id: firstItem.id, quantity: 1 }],
    }),
  });
  const appendedOrder = await json(appended);
  expect(appendedOrder.items).toHaveLength(2);
  const repeatedAppend = await json(
    await hostedFetch("/api/orders/order-demo/items", {
      method: "POST",
      body: JSON.stringify({
        send: false,
        idempotency_key: "append-1",
        items: [{ item_id: firstItem.id, quantity: 1 }],
      }),
    }),
  );
  expect(repeatedAppend.items).toHaveLength(2);

  const payment = await hostedFetch("/api/payments", {
    method: "POST",
    body: JSON.stringify({
      order_id: "order-demo",
      method: "cash",
      amount_minor: 50000,
      idempotency_key: "pay-1",
    }),
  });
  expect(payment.status).toBe(201);
  const reconciliation = (await json(
    await hostedFetch("/api/payments/reconciliation"),
  )) as unknown as Array<{ method: string; captured_minor: number }>;
  expect(reconciliation.find((row) => row.method === "cash")).toMatchObject({
    captured_minor: 50000,
  });

  const category = await hostedFetch("/api/menu/categories", {
    method: "POST",
    body: JSON.stringify({ name: "Specials" }),
  });
  expect(category.status).toBe(201);
  const createdItem = await hostedFetch("/api/menu/items", {
    method: "POST",
    body: JSON.stringify({
      category_id: "cat-mains",
      name: "Demo Special",
      price_minor: 70000,
      course: "main",
    }),
  });
  expect(createdItem.status).toBe(201);

  const floor = (await json(await hostedFetch("/api/floor"))) as {
    areas: Array<{ tables: Array<{ id: string; status: string }> }>;
  };
  expect(floor.areas[0]!.tables.find((table) => table.id === "table-t1")).toMatchObject({
    status: "occupied",
  });
});
