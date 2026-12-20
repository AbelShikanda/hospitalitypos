type HostedModifier = {
  id: string;
  name: string;
  price_delta_minor: number;
};

type HostedModifierGroup = {
  id: string;
  name: string;
  min_select: number;
  max_select: number;
  modifiers: HostedModifier[];
};

type HostedMenuItem = {
  id: string;
  category_id: string;
  name: string;
  description: string | null;
  price_minor: number;
  tax_rate: number;
  course: "starter" | "main" | "dessert" | "drink" | "other";
  station_id: string | null;
  is_available: boolean;
  sort_order: number;
  created_at: string;
  modifier_group_ids: string[];
};

type HostedOrderItem = {
  id: string;
  item_id: string;
  name: string;
  unit_price_minor: number;
  quantity: number;
  tax_rate: number;
  course: "starter" | "main" | "dessert" | "drink" | "other";
  seat: number | null;
  line_total_minor: number;
  notes: string | null;
  status: string;
  modifiers: Array<{ name: string }>;
};

type HostedOrder = {
  id: string;
  number: string;
  status: string;
  table_id: string | null;
  notes: string | null;
  subtotal_minor: number;
  tax_minor: number;
  total_minor: number;
  discount_minor: number;
  discount_reason: string | null;
  created_at: string;
  updated_at: string;
  items: HostedOrderItem[];
};

type HostedPayment = {
  id: string;
  order_id: string;
  method: string;
  status: string;
  amount_minor: number;
  tip_minor: number;
  provider_ref: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

type HostedState = {
  version: number;
  tenant: { id: string; name: string; created_at: string };
  venue: { id: string; tenant_id: string; name: string; created_at: string };
  owner: { id: string; name: string; role: "owner" };
  categories: Array<{
    id: string;
    name: string;
    sort_order: number;
    created_at: string;
  }>;
  items: HostedMenuItem[];
  modifier_groups: HostedModifierGroup[];
  stations: Array<{ id: string; name: string; type: "kitchen" | "bar" }>;
  areas: Array<{ id: string; name: string; sort_order: number }>;
  tables: Array<{
    id: string;
    area_id: string;
    name: string;
    seats: number;
    status: "free" | "occupied" | "reserved";
  }>;
  orders: HostedOrder[];
  payments: HostedPayment[];
  next_order: number;
  processed_keys: Record<string, string>;
};

const DB_NAME = "hpos-hosted";
const STORE = "state";
const STATE_KEY = "demo";
let cached: HostedState | null = null;
let loading: Promise<HostedState> | null = null;

function now(): string {
  return new Date().toISOString();
}

function seedState(): HostedState {
  const created = now();
  const category = (id: string, name: string, sort_order: number) => ({
    id,
    name,
    sort_order,
    created_at: created,
  });
  const item = (
    id: string,
    category_id: string,
    name: string,
    price_minor: number,
    course: HostedMenuItem["course"],
    station_id: string,
    description: string,
    sort_order: number,
    modifier_group_ids: string[] = [],
  ): HostedMenuItem => ({
    id,
    category_id,
    name,
    description,
    price_minor,
    tax_rate: 16,
    course,
    station_id,
    is_available: true,
    sort_order,
    created_at: created,
    modifier_group_ids,
  });

  return {
    version: 1,
    tenant: { id: "hosted-tenant", name: "Hospitality POS Demo", created_at: created },
    venue: {
      id: "hosted-venue",
      tenant_id: "hosted-tenant",
      name: "Demo Venue",
      created_at: created,
    },
    owner: { id: "hosted-owner", name: "Demo Owner", role: "owner" },
    categories: [
      category("cat-starters", "Starters", 1),
      category("cat-mains", "Mains", 2),
      category("cat-desserts", "Desserts", 3),
      category("cat-drinks", "Drinks", 4),
    ],
    items: [
      item("item-samosa", "cat-starters", "Beef Samosa", 50000, "starter", "station-kitchen", "Crisp pastry with seasoned beef", 1),
      item("item-wings", "cat-starters", "Chicken Wings", 85000, "starter", "station-kitchen", "Grilled wings with chili dip", 2),
      item("item-nyama", "cat-mains", "Nyama Choma", 120000, "main", "station-kitchen", "Charcoal-grilled beef with kachumbari", 1, ["group-spice"]),
      item("item-biryani", "cat-mains", "Chicken Biryani", 95000, "main", "station-kitchen", "Spiced rice with chicken and raita", 2),
      item("item-burger", "cat-mains", "Beef Burger", 90000, "main", "station-kitchen", "Beef patty, lettuce, tomato and fries", 3),
      item("item-icecream", "cat-desserts", "Vanilla Ice Cream", 45000, "dessert", "station-kitchen", "Two scoops with chocolate sauce", 1),
      item("item-soda", "cat-drinks", "Soda", 15000, "drink", "station-bar", "Chilled soft drink", 1, ["group-drink"]),
      item("item-water", "cat-drinks", "Bottled Water", 10000, "drink", "station-bar", "500 ml still water", 2),
      item("item-coffee", "cat-drinks", "Coffee", 25000, "drink", "station-bar", "Freshly brewed Kenyan coffee", 3),
    ],
    modifier_groups: [
      {
        id: "group-spice",
        name: "Spice level",
        min_select: 1,
        max_select: 1,
        modifiers: [
          { id: "mod-mild", name: "Mild", price_delta_minor: 0 },
          { id: "mod-medium", name: "Medium", price_delta_minor: 0 },
          { id: "mod-hot", name: "Hot", price_delta_minor: 0 },
        ],
      },
      {
        id: "group-drink",
        name: "Drink size",
        min_select: 1,
        max_select: 1,
        modifiers: [
          { id: "mod-regular", name: "Regular", price_delta_minor: 0 },
          { id: "mod-large", name: "Large", price_delta_minor: 5000 },
        ],
      },
    ],
    stations: [
      { id: "station-kitchen", name: "Kitchen", type: "kitchen" },
      { id: "station-bar", name: "Bar", type: "bar" },
    ],
    areas: [
      { id: "area-main", name: "Main Hall", sort_order: 1 },
      { id: "area-terrace", name: "Terrace", sort_order: 2 },
    ],
    tables: [
      { id: "table-t1", area_id: "area-main", name: "T1", seats: 4, status: "free" },
      { id: "table-t2", area_id: "area-main", name: "T2", seats: 4, status: "free" },
      { id: "table-t3", area_id: "area-main", name: "T3", seats: 4, status: "free" },
      { id: "table-t4", area_id: "area-main", name: "T4", seats: 4, status: "free" },
      { id: "table-p1", area_id: "area-terrace", name: "P1", seats: 4, status: "free" },
      { id: "table-p2", area_id: "area-terrace", name: "P2", seats: 4, status: "free" },
      { id: "table-p3", area_id: "area-terrace", name: "P3", seats: 2, status: "free" },
    ],
    orders: [],
    payments: [],
    next_order: 1,
    processed_keys: {},
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readStored(): Promise<HostedState | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readonly");
    const request = transaction.objectStore(STORE).get(STATE_KEY);
    request.onsuccess = () => resolve(request.result as HostedState | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function persist(state: HostedState): Promise<void> {
  cached = state;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(state, STATE_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } catch {
    // The in-memory copy keeps the demo usable if IndexedDB is unavailable.
  }
}

async function loadState(): Promise<HostedState> {
  if (cached) return cached;
  if (loading) return loading;
  loading = (async () => {
    try {
      const stored = await readStored();
      if (stored?.version === 1) {
        cached = stored;
        return stored;
      }
    } catch {
      // Fall through to a fresh demo state.
    }
    const seeded = seedState();
    await persist(seeded);
    return seeded;
  })();
  return loading;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function emptyResponse(status = 204): Response {
  return new Response(null, { status });
}

function publicMenu(state: HostedState) {
  return {
    venue_id: state.venue.id,
    categories: [...state.categories]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((category) => ({
        id: category.id,
        name: category.name,
        items: state.items
          .filter((item) => item.category_id === category.id)
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((item) => ({
            ...item,
            modifier_groups: item.modifier_group_ids.flatMap((id) => {
              const group = state.modifier_groups.find((entry) => entry.id === id);
              return group ? [group] : [];
            }),
          })),
      })),
  };
}

function publicFloor(state: HostedState) {
  return {
    venue_id: state.venue.id,
    areas: [...state.areas]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((area) => ({
        id: area.id,
        name: area.name,
        tables: state.tables
          .filter((table) => table.area_id === area.id)
          .map((table) => ({
            id: table.id,
            area_id: table.area_id,
            name: table.name,
            seats: table.seats,
            status: table.status,
          })),
      })),
  };
}

function orderSummary(state: HostedState, order: HostedOrder) {
  const table = state.tables.find((entry) => entry.id === order.table_id);
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    table_id: order.table_id,
    table_name: table?.name ?? null,
    total_minor: order.total_minor,
    created_at: order.created_at,
  };
}

function findOrder(state: HostedState, id: string): HostedOrder | undefined {
  return state.orders.find((order) => order.id === id);
}

function refreshTable(state: HostedState, tableId: string | null): void {
  if (!tableId) return;
  const table = state.tables.find((entry) => entry.id === tableId);
  if (!table) return;
  const active = state.orders.some(
    (order) =>
      order.table_id === tableId &&
      order.status !== "closed" &&
      order.status !== "voided",
  );
  table.status = active ? "occupied" : "free";
}

function totalsFromItems(items: HostedOrderItem[]) {
  let totalMinor = 0;
  let taxMinor = 0;
  for (const item of items) {
    totalMinor += item.line_total_minor;
    taxMinor += Math.round(
      item.line_total_minor -
        item.line_total_minor / (1 + item.tax_rate / 100),
    );
  }
  return {
    subtotal_minor: totalMinor - taxMinor,
    tax_minor: taxMinor,
    total_minor: totalMinor,
  };
}

function recalculate(order: HostedOrder): void {
  const totals = totalsFromItems(order.items);
  order.subtotal_minor = totals.subtotal_minor;
  order.tax_minor = totals.tax_minor;
  order.total_minor = Math.max(
    0,
    totals.total_minor - order.discount_minor,
  );
  order.updated_at = now();
}

function buildItems(
  state: HostedState,
  input: Array<{
    item_id: string;
    quantity: number;
    seat?: number;
    modifier_ids?: string[];
    notes?: string;
  }>,
  sent: boolean,
): HostedOrderItem[] {
  const built: HostedOrderItem[] = [];
  for (const line of input) {
    const menuItem = state.items.find((entry) => entry.id === line.item_id);
    if (!menuItem) continue;
    const chosen = (line.modifier_ids ?? []).flatMap((id) =>
      state.modifier_groups.flatMap((group) =>
        group.modifiers.filter((modifier) => modifier.id === id),
      ),
    );
    const delta = chosen.reduce(
      (sum, modifier) => sum + modifier.price_delta_minor,
      0,
    );
    const unit = menuItem.price_minor + delta;
    built.push({
      id: crypto.randomUUID(),
      item_id: menuItem.id,
      name: menuItem.name,
      unit_price_minor: unit,
      quantity: Math.max(1, line.quantity),
      tax_rate: menuItem.tax_rate,
      course: menuItem.course,
      seat: line.seat ?? null,
      line_total_minor: unit * Math.max(1, line.quantity),
      notes: line.notes ?? null,
      status: sent ? "sent" : "pending",
      modifiers: chosen.map((modifier) => ({ name: modifier.name })),
    });
  }
  return built;
}

function paymentReconciliation(state: HostedState) {
  const methods = ["cash", "mpesa_manual", "mpesa_stk", "pdq_card"];
  return methods.map((method) => {
    const rows = state.payments.filter((payment) => payment.method === method);
    const captured = rows
      .filter((payment) => payment.status === "confirmed")
      .reduce((sum, payment) => sum + payment.amount_minor, 0);
    const pending = rows
      .filter((payment) => payment.status === "pending")
      .reduce((sum, payment) => sum + payment.amount_minor, 0);
    const reversed = rows
      .filter((payment) => payment.status === "reversed")
      .reduce((sum, payment) => sum + payment.amount_minor, 0);
    return {
      method,
      attempts: rows.length,
      expected_minor: captured + pending,
      captured_minor: captured,
      pending_minor: pending,
      reversed_minor: reversed,
    };
  });
}

export async function hostedFetch(
  input: string,
  init?: RequestInit,
): Promise<Response> {
  const origin =
    typeof window === "undefined" ? "http://localhost" : window.location.origin;
  const url = new URL(input, origin);
  const path = url.pathname;
  const method = (init?.method ?? "GET").toUpperCase();
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  const state = await loadState();

  if (path === "/api/health") {
    return jsonResponse({ status: "ok", mode: "hosted", version: "hosted-demo" });
  }
  if (path === "/api/version") {
    return jsonResponse({
      app: "hosted-demo",
      edge: "hosted-demo",
      schema: 26,
      build: now(),
    });
  }
  if (path === "/api/bootstrap") {
    return jsonResponse({
      tenant: state.tenant,
      venues: [state.venue],
      staff: [state.owner],
    });
  }
  if (path === "/api/auth/session") {
    return jsonResponse({
      session_id: "hosted-session",
      tenant_id: state.tenant.id,
      user_id: state.owner.id,
      name: state.owner.name,
      role: state.owner.role,
      must_change_pin: false,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
  }
  if (path === "/api/auth/logout") {
    return emptyResponse();
  }
  if (path === "/api/settings") {
    return jsonResponse({
      venue_id: state.venue.id,
      stock_enabled: false,
      tip_enabled: true,
      tip_threshold_minor: 0,
      tip_percent: 10,
      catering_levy_bps: 0,
    });
  }
  if (path === "/api/stations") {
    return jsonResponse(state.stations);
  }
  if (path === "/api/menu" && method === "GET") {
    return jsonResponse(publicMenu(state));
  }
  if (path === "/api/floor" && method === "GET") {
    return jsonResponse(publicFloor(state));
  }
  if (path === "/api/menu/categories" && method === "POST") {
    const name = String(body.name ?? "").trim();
    if (!name) return jsonResponse({ error: "invalid_input" }, 400);
    const category = {
      id: crypto.randomUUID(),
      name,
      sort_order: state.categories.length + 1,
      created_at: now(),
    };
    state.categories.push(category);
    await persist(state);
    return jsonResponse(category, 201);
  }
  if (path.startsWith("/api/menu/categories/")) {
    const id = path.split("/").at(-1) ?? "";
    const category = state.categories.find((entry) => entry.id === id);
    if (!category) return jsonResponse({ error: "category_not_found" }, 404);
    if (method === "PATCH") {
      const name = String(body.name ?? "").trim();
      if (!name) return jsonResponse({ error: "invalid_input" }, 400);
      category.name = name;
      await persist(state);
      return jsonResponse(category);
    }
    if (method === "DELETE") {
      if (state.items.some((item) => item.category_id === id)) {
        return jsonResponse({ error: "category_not_empty" }, 409);
      }
      state.categories = state.categories.filter((entry) => entry.id !== id);
      await persist(state);
      return emptyResponse();
    }
  }
  if (path === "/api/menu/items" && method === "POST") {
    const categoryId = String(body.category_id ?? "");
    const name = String(body.name ?? "").trim();
    const price = Number(body.price_minor);
    if (
      !state.categories.some((category) => category.id === categoryId) ||
      !name ||
      !Number.isInteger(price) ||
      price <= 0
    ) {
      return jsonResponse({ error: "invalid_input" }, 400);
    }
    const item: HostedMenuItem = {
      id: crypto.randomUUID(),
      category_id: categoryId,
      name,
      description: typeof body.description === "string" ? body.description : null,
      price_minor: price,
      tax_rate: Number(body.tax_rate ?? 16),
      course: (body.course as HostedMenuItem["course"]) ?? "other",
      station_id: typeof body.station_id === "string" ? body.station_id : null,
      is_available: body.is_available !== false,
      sort_order:
        state.items.filter((entry) => entry.category_id === categoryId).length + 1,
      created_at: now(),
      modifier_group_ids: [],
    };
    state.items.push(item);
    await persist(state);
    return jsonResponse(item, 201);
  }
  if (path.startsWith("/api/menu/items/")) {
    const id = path.split("/").at(-1) ?? "";
    const item = state.items.find((entry) => entry.id === id);
    if (!item) return jsonResponse({ error: "item_not_found" }, 404);
    if (method === "PATCH") {
      if (typeof body.name === "string") item.name = body.name.trim();
      if (typeof body.price_minor === "number") item.price_minor = body.price_minor;
      if (typeof body.course === "string") {
        item.course = body.course as HostedMenuItem["course"];
      }
      if (body.station_id === null || typeof body.station_id === "string") {
        item.station_id = body.station_id as string | null;
      }
      if (body.description === null || typeof body.description === "string") {
        item.description = body.description as string | null;
      }
      if (typeof body.is_available === "boolean") {
        item.is_available = body.is_available;
      }
      await persist(state);
      return jsonResponse(item);
    }
    if (method === "DELETE") {
      state.items = state.items.filter((entry) => entry.id !== id);
      await persist(state);
      return emptyResponse();
    }
  }
  if (path === "/api/orders" && method === "GET") {
    return jsonResponse(
      [...state.orders]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((order) => orderSummary(state, order)),
    );
  }
  if (path === "/api/orders" && method === "POST") {
    const key = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
    const existingId = key ? state.processed_keys[key] : undefined;
    if (existingId) {
      const existing = findOrder(state, existingId);
      if (existing) return jsonResponse(existing);
    }
    const requestedId = typeof body.id === "string" ? body.id : "";
    const duplicate = requestedId ? findOrder(state, requestedId) : undefined;
    if (duplicate) return jsonResponse(duplicate);

    const sent = body.send === true;
    const items = buildItems(
      state,
      Array.isArray(body.items)
        ? (body.items as Array<{ item_id: string; quantity: number; modifier_ids?: string[]; notes?: string }>)
        : [],
      sent,
    );
    if (!items.length) return jsonResponse({ error: "invalid_input" }, 400);
    const order: HostedOrder = {
      id: requestedId || crypto.randomUUID(),
      number: `#${String(state.next_order).padStart(4, "0")}`,
      status: sent ? "sent" : "open",
      table_id: typeof body.table_id === "string" ? body.table_id : null,
      notes: typeof body.notes === "string" ? body.notes : null,
      subtotal_minor: 0,
      tax_minor: 0,
      total_minor: 0,
      discount_minor: 0,
      discount_reason: null,
      created_at: now(),
      updated_at: now(),
      items,
    };
    recalculate(order);
    state.next_order += 1;
    state.orders.push(order);
    if (key) state.processed_keys[key] = order.id;
    refreshTable(state, order.table_id);
    await persist(state);
    return jsonResponse(order, 201);
  }
  if (path.startsWith("/api/orders/")) {
    const parts = path.split("/").filter(Boolean);
    const id = parts[2] ?? "";
    const action = parts[3] ?? "";
    const order = findOrder(state, id);
    if (!order) return jsonResponse({ error: "order_not_found" }, 404);
    if (method === "GET" && !action) {
      return jsonResponse(order);
    }
    if (method === "POST" && action === "items") {
      const key = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
      if (key && state.processed_keys[key]) return jsonResponse(order);
      const sent = body.send === true;
      const additions = buildItems(
        state,
        Array.isArray(body.items)
          ? (body.items as Array<{ item_id: string; quantity: number; modifier_ids?: string[]; notes?: string }>)
          : [],
        sent,
      );
      if (!additions.length) return jsonResponse({ error: "invalid_input" }, 400);
      order.items.push(...additions);
      if (typeof body.notes === "string" && body.notes.trim()) {
        order.notes = body.notes.trim();
      }
      if (sent) order.status = "sent";
      recalculate(order);
      if (key) state.processed_keys[key] = order.id;
      await persist(state);
      return jsonResponse(order);
    }
    if (method === "PATCH" && action === "notes") {
      order.notes =
        body.notes === null || typeof body.notes === "string"
          ? (body.notes as string | null)
          : order.notes;
      order.updated_at = now();
      await persist(state);
      return jsonResponse(order);
    }
    if (method === "POST" && action === "send") {
      for (const item of order.items) {
        if (item.status === "pending") item.status = "sent";
      }
      order.status = "sent";
      order.updated_at = now();
      await persist(state);
      return jsonResponse(order);
    }
    if (method === "POST" && action === "status") {
      const status = String(body.status ?? "");
      if (!status) return jsonResponse({ error: "invalid_input" }, 400);
      order.status = status;
      if (status === "voided" || status === "closed") {
        refreshTable(state, order.table_id);
      }
      order.updated_at = now();
      await persist(state);
      return jsonResponse(order);
    }
    if (method === "POST" && action === "discount") {
      const discount = Number(body.discount_minor ?? 0);
      order.discount_minor = Math.max(0, discount);
      order.discount_reason =
        typeof body.reason === "string" ? body.reason : order.discount_reason;
      recalculate(order);
      await persist(state);
      return jsonResponse(order);
    }
    if (method === "POST" && action === "move") {
      const previousTable = order.table_id;
      order.table_id = typeof body.table_id === "string" ? body.table_id : null;
      refreshTable(state, previousTable);
      refreshTable(state, order.table_id);
      order.updated_at = now();
      await persist(state);
      return jsonResponse(order);
    }
    if (method === "POST" && action === "merge") {
      const targetId = typeof body.target_order_id === "string" ? body.target_order_id : "";
      const target = findOrder(state, targetId);
      if (!target) return jsonResponse({ error: "target_not_found" }, 404);
      target.items.push(...order.items);
      recalculate(target);
      order.items = [];
      order.status = "voided";
      recalculate(order);
      refreshTable(state, order.table_id);
      await persist(state);
      return jsonResponse(target);
    }
  }
  if (path === "/api/payments" && method === "GET") {
    return jsonResponse(
      [...state.payments].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    );
  }
  if (path === "/api/payments" && method === "POST") {
    const orderId = String(body.order_id ?? "");
    if (!findOrder(state, orderId)) {
      return jsonResponse({ error: "order_not_found" }, 404);
    }
    const key = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
    if (key && state.processed_keys[key]) {
      const existing = state.payments.find(
        (payment) => payment.id === state.processed_keys[key],
      );
      if (existing) return jsonResponse(existing);
    }
    const methodName = String(body.method ?? "cash");
    const mpesa = body.mpesa as Record<string, unknown> | undefined;
    const pdq = body.pdq as Record<string, unknown> | undefined;
    const payment: HostedPayment = {
      id: crypto.randomUUID(),
      order_id: orderId,
      method: methodName,
      status: methodName === "mpesa_stk" ? "pending" : "confirmed",
      amount_minor: Number(body.amount_minor ?? 0),
      tip_minor: Number(body.tip_minor ?? 0),
      provider_ref:
        (typeof mpesa?.reference === "string" ? mpesa.reference : null) ??
        (typeof pdq?.approval_code === "string" ? pdq.approval_code : null),
      details: mpesa ? { mpesa } : pdq ? { pdq } : {},
      created_at: now(),
    };
    state.payments.push(payment);
    if (key) state.processed_keys[key] = payment.id;
    await persist(state);
    return jsonResponse(payment, 201);
  }
  if (path === "/api/payments/reconciliation") {
    return jsonResponse(paymentReconciliation(state));
  }
  if (path.startsWith("/api/payments/")) {
    const parts = path.split("/").filter(Boolean);
    const id = parts[2] ?? "";
    const action = parts[3] ?? "";
    const payment = state.payments.find((entry) => entry.id === id);
    if (!payment) return jsonResponse({ error: "payment_not_found" }, 404);
    if (method === "POST" && ["confirm", "cancel", "reverse"].includes(action)) {
      payment.status =
        action === "confirm"
          ? "confirmed"
          : action === "cancel"
            ? "cancelled"
            : "reversed";
      await persist(state);
      return jsonResponse(payment);
    }
  }
  if (path === "/api/print/jobs") {
    return jsonResponse([]);
  }
  if (path.startsWith("/api/print/")) {
    return jsonResponse({ queued: false }, 202);
  }
  return jsonResponse({ error: "hosted_route_not_found" }, 404);
}
