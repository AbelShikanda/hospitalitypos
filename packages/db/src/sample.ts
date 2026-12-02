import { hashPin } from "@hpos/auth";
import { ulid } from "ulid";
import type { Kysely } from "kysely";
import type { Database } from "./schema.js";

const SAMPLE_PIN = "1234";

const STAFF = [
  { name: "Sample Manager", role: "manager" },
  { name: "Sample Cashier", role: "cashier" },
  { name: "Sample Waiter", role: "waiter" },
  { name: "Sample Kitchen", role: "kitchen" },
  { name: "Sample Housekeeping", role: "housekeeping" },
] as const;

const MENU = [
  {
    category: "Starters",
    sort: 1,
    items: [
      {
        name: "Beef Samosa",
        description: "Crisp pastry with seasoned beef",
        price: 50000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Chicken Wings",
        description: "Grilled wings with chili dip",
        price: 85000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Tomato Soup",
        description: "Creamy tomato soup with herbs",
        price: 40000,
        course: "starter",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Mains",
    sort: 2,
    items: [
      {
        name: "Nyama Choma",
        description: "Charcoal-grilled beef with kachumbari",
        price: 120000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Chicken Biryani",
        description: "Spiced rice with chicken and raita",
        price: 95000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Beef Burger",
        description: "Beef patty, lettuce, tomato and fries",
        price: 90000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Grilled Tilapia",
        description: "Whole tilapia with lemon and greens",
        price: 110000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Vegetable Curry",
        description: "Seasonal vegetables in coconut curry",
        price: 75000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Desserts",
    sort: 3,
    items: [
      {
        name: "Vanilla Ice Cream",
        description: "Two scoops with chocolate sauce",
        price: 45000,
        course: "dessert",
        station: "kitchen",
      },
      {
        name: "Fruit Platter",
        description: "Fresh seasonal fruit",
        price: 55000,
        course: "dessert",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Drinks",
    sort: 4,
    items: [
      {
        name: "Soda",
        description: "Chilled soft drink",
        price: 15000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Bottled Water",
        description: "500 ml still water",
        price: 10000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Fresh Juice",
        description: "Mango, passion or pineapple",
        price: 35000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Coffee",
        description: "Freshly brewed Kenyan coffee",
        price: 25000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Tea",
        description: "Black tea with milk",
        price: 20000,
        course: "drink",
        station: "bar",
      },
    ],
  },
] as const;

const AREAS = [
  { name: "Main Hall", sort: 1 },
  { name: "Terrace", sort: 2 },
  { name: "Bar", sort: 3 },
] as const;

const TABLES = [
  { area: "Main Hall", name: "T1", seats: 4 },
  { area: "Main Hall", name: "T2", seats: 4 },
  { area: "Main Hall", name: "T3", seats: 4 },
  { area: "Main Hall", name: "T4", seats: 4 },
  { area: "Main Hall", name: "T5", seats: 6 },
  { area: "Terrace", name: "P1", seats: 4 },
  { area: "Terrace", name: "P2", seats: 4 },
  { area: "Terrace", name: "P3", seats: 4 },
  { area: "Bar", name: "B1", seats: 2 },
  { area: "Bar", name: "B2", seats: 2 },
] as const;

const STOCK = [
  { name: "Beef", unit: "kg", quantity: 12, par: 10, cost: 80000 },
  { name: "Chicken", unit: "kg", quantity: 15, par: 10, cost: 60000 },
  { name: "Tilapia", unit: "kg", quantity: 8, par: 5, cost: 70000 },
  { name: "Rice", unit: "kg", quantity: 20, par: 10, cost: 20000 },
  { name: "Cooking Oil", unit: "litre", quantity: 10, par: 5, cost: 30000 },
  { name: "Soda Bottles", unit: "bottle", quantity: 48, par: 24, cost: 5000 },
  { name: "Coffee Beans", unit: "kg", quantity: 5, par: 2, cost: 150000 },
  { name: "Tomatoes", unit: "kg", quantity: 6, par: 4, cost: 15000 },
  { name: "Onions", unit: "kg", quantity: 8, par: 4, cost: 12000 },
] as const;

const RECIPES = [
  { item: "Nyama Choma", stock: "Beef", quantity: 0.3 },
  { item: "Chicken Biryani", stock: "Chicken", quantity: 0.25 },
  { item: "Chicken Biryani", stock: "Rice", quantity: 0.2 },
  { item: "Beef Burger", stock: "Beef", quantity: 0.2 },
  { item: "Grilled Tilapia", stock: "Tilapia", quantity: 0.4 },
  { item: "Vegetable Curry", stock: "Tomatoes", quantity: 0.1 },
  { item: "Vegetable Curry", stock: "Onions", quantity: 0.1 },
  { item: "Soda", stock: "Soda Bottles", quantity: 1 },
  { item: "Coffee", stock: "Coffee Beans", quantity: 0.02 },
] as const;

const ROOM_TYPES = [
  {
    name: "Standard",
    description: "Queen bed with city view",
    rate: 850000,
    capacity: 2,
    beds: "1 Queen",
    kitchen: 0,
  },
  {
    name: "Deluxe",
    description: "King bed with lounge corner",
    rate: 1250000,
    capacity: 2,
    beds: "1 King",
    kitchen: 0,
  },
  {
    name: "Suite",
    description: "King bed, sofa bed and kitchenette",
    rate: 2200000,
    capacity: 4,
    beds: "1 King + sofa bed",
    kitchen: 1,
  },
] as const;

const ROOMS = [
  { number: "101", type: "Standard", floor: "1", status: "available", notes: null },
  { number: "102", type: "Standard", floor: "1", status: "available", notes: null },
  {
    number: "103",
    type: "Standard",
    floor: "1",
    status: "cleaning",
    notes: "Guest checked out; deep clean in progress",
  },
  {
    number: "104",
    type: "Standard",
    floor: "1",
    status: "maintenance",
    notes: "Air conditioner service",
  },
  { number: "201", type: "Deluxe", floor: "2", status: "available", notes: null },
  {
    number: "202",
    type: "Deluxe",
    floor: "2",
    status: "available",
    notes: "Quiet room away from the lift",
  },
  {
    number: "301",
    type: "Suite",
    floor: "3",
    status: "available",
    notes: "Long-stay suite",
  },
  { number: "302", type: "Suite", floor: "3", status: "available", notes: null },
  {
    number: "303",
    type: "Suite",
    floor: "3",
    status: "occupied",
    notes: "Room-service demo suite",
  },
] as const;

function dateOffset(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function ensureStaff(
  db: Kysely<Database>,
  tenantId: string,
  now: string,
): Promise<void> {
  for (const member of STAFF) {
    const existing = await db
      .selectFrom("users")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("name", "=", member.name)
      .executeTakeFirst();
    const userId = existing?.id ?? ulid();
    if (!existing) {
      await db
        .insertInto("users")
        .values({
          id: userId,
          tenant_id: tenantId,
          name: member.name,
          pin_hash: hashPin(SAMPLE_PIN),
          is_active: 1,
          must_change_pin: 0,
          created_at: now,
        })
        .execute();
    }
    const membership = await db
      .selectFrom("memberships")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("user_id", "=", userId)
      .executeTakeFirst();
    if (!membership) {
      await db
        .insertInto("memberships")
        .values({
          id: ulid(),
          tenant_id: tenantId,
          user_id: userId,
          role: member.role,
          created_at: now,
        })
        .execute();
    }
  }
}

async function ensureMenu(
  db: Kysely<Database>,
  tenantId: string,
  venueId: string,
  stationIds: Record<string, string>,
  now: string,
): Promise<void> {
  for (const category of MENU) {
    const existing = await db
      .selectFrom("menu_categories")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("name", "=", category.category)
      .executeTakeFirst();
    const categoryId = existing?.id ?? ulid();
    if (!existing) {
      await db
        .insertInto("menu_categories")
        .values({
          id: categoryId,
          tenant_id: tenantId,
          name: category.category,
          sort_order: category.sort,
          created_at: now,
        })
        .execute();
    }
    for (const [index, item] of category.items.entries()) {
      const found = await db
        .selectFrom("menu_items")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("category_id", "=", categoryId)
        .where("name", "=", item.name)
        .executeTakeFirst();
      if (found) continue;
      await db
        .insertInto("menu_items")
        .values({
          id: ulid(),
          tenant_id: tenantId,
          category_id: categoryId,
          name: item.name,
          description: item.description,
          price_minor: item.price,
          tax_rate: 16,
          course: item.course,
          station_id: stationIds[item.station] ?? null,
          is_available: 1,
          sort_order: index + 1,
          created_at: now,
        })
        .execute();
    }
  }

  const groups = [
    {
      name: "Spice level",
      min: 1,
      max: 1,
      modifiers: [
        { name: "Mild", delta: 0 },
        { name: "Medium", delta: 0 },
        { name: "Hot", delta: 0 },
      ],
      items: ["Nyama Choma", "Chicken Biryani", "Grilled Tilapia", "Vegetable Curry"],
    },
    {
      name: "Burger extras",
      min: 0,
      max: 2,
      modifiers: [
        { name: "Cheese", delta: 10000 },
        { name: "Bacon", delta: 15000 },
        { name: "Extra patty", delta: 20000 },
      ],
      items: ["Beef Burger"],
    },
    {
      name: "Drink size",
      min: 1,
      max: 1,
      modifiers: [
        { name: "Regular", delta: 0 },
        { name: "Large", delta: 5000 },
      ],
      items: ["Soda", "Fresh Juice"],
    },
  ];

  for (const group of groups) {
    const existing = await db
      .selectFrom("modifier_groups")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("name", "=", group.name)
      .executeTakeFirst();
    const groupId = existing?.id ?? ulid();
    if (!existing) {
      await db
        .insertInto("modifier_groups")
        .values({
          id: groupId,
          tenant_id: tenantId,
          name: group.name,
          min_select: group.min,
          max_select: group.max,
          created_at: now,
        })
        .execute();
    }
    for (const [index, modifier] of group.modifiers.entries()) {
      const found = await db
        .selectFrom("modifiers")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("group_id", "=", groupId)
        .where("name", "=", modifier.name)
        .executeTakeFirst();
      if (!found) {
        await db
          .insertInto("modifiers")
          .values({
            id: ulid(),
            tenant_id: tenantId,
            group_id: groupId,
            name: modifier.name,
            price_delta_minor: modifier.delta,
            sort_order: index + 1,
            created_at: now,
          })
          .execute();
      }
    }
    for (const itemName of group.items) {
      const item = await db
        .selectFrom("menu_items")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("name", "=", itemName)
        .executeTakeFirst();
      if (!item) continue;
      const link = await db
        .selectFrom("menu_item_modifier_groups")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("item_id", "=", item.id)
        .where("group_id", "=", groupId)
        .executeTakeFirst();
      if (!link) {
        await db
          .insertInto("menu_item_modifier_groups")
          .values({
            id: ulid(),
            tenant_id: tenantId,
            item_id: item.id,
            group_id: groupId,
            created_at: now,
          })
          .execute();
      }
    }
  }

  const areaIds = new Map<string, string>();
  for (const area of AREAS) {
    const existing = await db
      .selectFrom("areas")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("name", "=", area.name)
      .executeTakeFirst();
    const areaId = existing?.id ?? ulid();
    areaIds.set(area.name, areaId);
    if (!existing) {
      await db
        .insertInto("areas")
        .values({
          id: areaId,
          tenant_id: tenantId,
          venue_id: venueId,
          name: area.name,
          sort_order: area.sort,
          created_at: now,
        })
        .execute();
    }
  }
  for (const table of TABLES) {
    const areaId = areaIds.get(table.area);
    if (!areaId) continue;
    const existing = await db
      .selectFrom("dining_tables")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("area_id", "=", areaId)
      .where("name", "=", table.name)
      .executeTakeFirst();
    if (existing) continue;
    await db
      .insertInto("dining_tables")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        venue_id: venueId,
        area_id: areaId,
        name: table.name,
        seats: table.seats,
        status: "available",
        created_at: now,
      })
      .execute();
  }
}

async function ensureStock(
  db: Kysely<Database>,
  tenantId: string,
  venueId: string,
  now: string,
): Promise<void> {
  const stockIds = new Map<string, string>();
  for (const stock of STOCK) {
    const existing = await db
      .selectFrom("stock_items")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("name", "=", stock.name)
      .executeTakeFirst();
    const stockId = existing?.id ?? ulid();
    stockIds.set(stock.name, stockId);
    if (!existing) {
      await db
        .insertInto("stock_items")
        .values({
          id: stockId,
          tenant_id: tenantId,
          venue_id: venueId,
          name: stock.name,
          unit: stock.unit,
          quantity: stock.quantity,
          par_level: stock.par,
          cost_minor: stock.cost,
          created_at: now,
          updated_at: now,
        })
        .execute();
    }
  }

  for (const supplier of [
    {
      name: "Nairobi Fresh Produce",
      phone: "+254700100200",
      email: "orders@nairobifresh.example",
    },
    {
      name: "Coastal Fish Supply",
      phone: "+254700300400",
      email: "sales@coastalfish.example",
    },
    {
      name: "Beverage Distributors",
      phone: "+254700500600",
      email: "orders@beverages.example",
    },
  ]) {
    const existing = await db
      .selectFrom("suppliers")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("name", "=", supplier.name)
      .executeTakeFirst();
    if (existing) continue;
    await db
      .insertInto("suppliers")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        venue_id: venueId,
        name: supplier.name,
        phone: supplier.phone,
        email: supplier.email,
        created_at: now,
      })
      .execute();
  }

  for (const recipe of RECIPES) {
    const item = await db
      .selectFrom("menu_items")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("name", "=", recipe.item)
      .executeTakeFirst();
    const stockId = stockIds.get(recipe.stock);
    if (!item || !stockId) continue;
    const existing = await db
      .selectFrom("recipes")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("menu_item_id", "=", item.id)
      .where("stock_item_id", "=", stockId)
      .executeTakeFirst();
    if (existing) continue;
    await db
      .insertInto("recipes")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        menu_item_id: item.id,
        stock_item_id: stockId,
        quantity: recipe.quantity,
        created_at: now,
      })
      .execute();
  }
}

async function ensureRooms(
  db: Kysely<Database>,
  tenantId: string,
  venueId: string,
  stationIds: Record<string, string>,
  now: string,
): Promise<void> {
  const typeIds = new Map<string, string>();
  for (const roomType of ROOM_TYPES) {
    const existing = await db
      .selectFrom("room_types")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("name", "=", roomType.name)
      .executeTakeFirst();
    const typeId = existing?.id ?? ulid();
    typeIds.set(roomType.name, typeId);
    if (!existing) {
      await db
        .insertInto("room_types")
        .values({
          id: typeId,
          tenant_id: tenantId,
          venue_id: venueId,
          name: roomType.name,
          description: roomType.description,
          base_rate_minor: roomType.rate,
          capacity: roomType.capacity,
          beds: roomType.beds,
          has_kitchen: roomType.kitchen,
          has_bathroom: 1,
          has_wifi: 1,
          has_tv: 1,
          created_at: now,
        })
        .execute();
    }
  }

  const roomIds = new Map<string, string>();
  for (const room of ROOMS) {
    const typeId = typeIds.get(room.type);
    if (!typeId) continue;
    const existing = await db
      .selectFrom("rooms")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("number", "=", room.number)
      .executeTakeFirst();
    const roomId = existing?.id ?? ulid();
    roomIds.set(room.number, roomId);
    if (!existing) {
      await db
        .insertInto("rooms")
        .values({
          id: roomId,
          tenant_id: tenantId,
          venue_id: venueId,
          room_type_id: typeId,
          number: room.number,
          floor: room.floor,
          status: room.status,
          notes: room.notes,
          created_at: now,
          updated_at: now,
        })
        .execute();
    }
  }

  const room101 = roomIds.get("101");
  const room103 = roomIds.get("103");
  const room104 = roomIds.get("104");
  const room201 = roomIds.get("201");
  const room202 = roomIds.get("202");
  const room301 = roomIds.get("301");
  const room302 = roomIds.get("302");
  const room303 = roomIds.get("303");
  if (
    !room101 ||
    !room103 ||
    !room104 ||
    !room201 ||
    !room202 ||
    !room301 ||
    !room302 ||
    !room303
  )
    return;

  const daysAgo = (days: number): string =>
    new Date(Date.now() - days * 86_400_000).toISOString();
  const minutesAgo = (minutes: number): string =>
    new Date(Date.now() - minutes * 60_000).toISOString();

  type SampleBookingStatus =
    | "booked"
    | "checked_in"
    | "checked_out"
    | "cancelled";
  type SampleBooking = {
    roomId: string;
    guestName: string;
    guestPhone: string;
    guestEmail: string;
    adults: number;
    children: number;
    checkInDate: string;
    checkOutDate: string;
    status: SampleBookingStatus;
    rateMinor: number;
    depositMinor: number;
    notes: string;
    source: string;
    checkedInAt: string | null;
    checkedOutAt: string | null;
    createdAt?: string;
  };

  async function ensureBookingDeposit(
    bookingId: string,
    depositMinor: number,
  ): Promise<void> {
    if (depositMinor <= 0) return;
    const reference = `sample-deposit-${bookingId}`;
    const existing = await db
      .selectFrom("booking_payments")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("booking_id", "=", bookingId)
      .where("reference", "=", reference)
      .executeTakeFirst();
    if (existing) {
      await db
        .updateTable("booking_payments")
        .set({ amount_minor: depositMinor })
        .where("id", "=", existing.id)
        .where("tenant_id", "=", tenantId)
        .execute();
      return;
    }
    await db
      .insertInto("booking_payments")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        venue_id: venueId,
        booking_id: bookingId,
        kind: "deposit",
        method: "legacy",
        amount_minor: depositMinor,
        reference,
        proof: null,
        notes: "Sample booking deposit",
        idempotency_key: reference,
        created_by: null,
        created_at: now,
      })
      .execute();
  }

  async function ensureBooking(booking: SampleBooking): Promise<string> {
    const existing = await db
      .selectFrom("bookings")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("guest_name", "=", booking.guestName)
      .executeTakeFirst();
    if (existing) {
      await db
        .updateTable("bookings")
        .set({
          room_id: booking.roomId,
          guest_phone: booking.guestPhone,
          guest_email: booking.guestEmail,
          adults: booking.adults,
          children: booking.children,
          check_in_date: booking.checkInDate,
          check_out_date: booking.checkOutDate,
          status: booking.status,
          rate_minor: booking.rateMinor,
          deposit_minor: booking.depositMinor,
          notes: booking.notes,
          source: booking.source,
          checked_in_at: booking.checkedInAt,
          checked_out_at: booking.checkedOutAt,
          updated_at: now,
        })
        .where("id", "=", existing.id)
        .execute();
      await ensureBookingDeposit(existing.id, booking.depositMinor);
      return existing.id;
    }
    const id = ulid();
    await db
      .insertInto("bookings")
      .values({
        id,
        tenant_id: tenantId,
        venue_id: venueId,
        room_id: booking.roomId,
        guest_name: booking.guestName,
        guest_phone: booking.guestPhone,
        guest_email: booking.guestEmail,
        adults: booking.adults,
        children: booking.children,
        check_in_date: booking.checkInDate,
        check_out_date: booking.checkOutDate,
        status: booking.status,
        rate_minor: booking.rateMinor,
        deposit_minor: booking.depositMinor,
        deposit_method: booking.depositMinor > 0 ? "legacy" : null,
        deposit_reference:
          booking.depositMinor > 0 ? `sample-deposit-${id}` : null,
        cancellation_penalty_minor: 0,
        cancellation_reason: null,
        check_in_exception: null,
        check_out_exception: null,
        notes: booking.notes,
        source: booking.source,
        created_by: null,
        checked_in_at: booking.checkedInAt,
        checked_out_at: booking.checkedOutAt,
        created_at: booking.createdAt ?? now,
        updated_at: now,
      })
      .execute();
    await ensureBookingDeposit(id, booking.depositMinor);
    return id;
  }

  type SamplePayment = {
    bookingId: string;
    method: string;
    amountMinor: number;
    reference: string;
    notes: string;
    createdAt: string;
  };

  async function ensurePayment(payment: SamplePayment): Promise<void> {
    const existing = await db
      .selectFrom("booking_payments")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("booking_id", "=", payment.bookingId)
      .where("reference", "=", payment.reference)
      .executeTakeFirst();
    if (existing) return;
    await db
      .insertInto("booking_payments")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        venue_id: venueId,
        booking_id: payment.bookingId,
        kind: "payment",
        method: payment.method,
        amount_minor: payment.amountMinor,
        reference: payment.reference,
        proof: null,
        notes: payment.notes,
        idempotency_key: `sample-${payment.reference}`,
        created_by: null,
        created_at: payment.createdAt,
      })
      .execute();
  }

  const menuItems = await db
    .selectFrom("menu_items")
    .select([
      "id",
      "name",
      "price_minor",
      "tax_rate",
      "course",
      "station_id",
    ])
    .where("tenant_id", "=", tenantId)
    .execute();
  const menuByName = new Map(menuItems.map((item) => [item.name, item]));

  type SampleRoomOrder = {
    number: string;
    bookingId: string;
    status: string;
    deliveryStatus: string;
    items: { name: string; quantity: number }[];
    createdAt: string;
  };

  async function ensureRoomOrder(order: SampleRoomOrder): Promise<void> {
    const existing = await db
      .selectFrom("orders")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("number", "=", order.number)
      .executeTakeFirst();
    if (existing) return;
    const lines = order.items.flatMap((item) => {
      const menuItem = menuByName.get(item.name);
      if (!menuItem) return [];
      return [
        {
          menuItem,
          quantity: item.quantity,
          lineTotal: menuItem.price_minor * item.quantity,
        },
      ];
    });
    if (lines.length === 0) return;
    const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
    const tax = Math.round((total * 16) / 116);
    const id = ulid();
    await db
      .insertInto("orders")
      .values({
        id,
        tenant_id: tenantId,
        venue_id: venueId,
        table_id: null,
        number: order.number,
        status: order.status,
        subtotal_minor: total - tax,
        tax_minor: tax,
        total_minor: total,
        notes: "Sample room service order",
        discount_minor: 0,
        discount_reason: null,
        idempotency_key: `sample-room-order-${order.number}`,
        booking_id: order.bookingId,
        delivery_status: order.deliveryStatus,
        opened_by: null,
        created_at: order.createdAt,
        updated_at: order.createdAt,
        closed_at: order.status === "served" ? order.createdAt : null,
      })
      .execute();
    const itemStatus =
      order.status === "served"
        ? "served"
        : order.status === "ready"
          ? "ready"
          : "sent";
    await db
      .insertInto("order_items")
      .values(
        lines.map((line) => ({
          id: ulid(),
          tenant_id: tenantId,
          order_id: id,
          item_id: line.menuItem.id,
          name_snapshot: line.menuItem.name,
          unit_price_minor: line.menuItem.price_minor,
          quantity: line.quantity,
          tax_rate: line.menuItem.tax_rate,
          course: line.menuItem.course,
          station_id: line.menuItem.station_id,
          line_total_minor: line.lineTotal,
          notes: null,
          status: itemStatus,
          created_at: order.createdAt,
        })),
      )
      .execute();
  }

  const aminaId = await ensureBooking({
    roomId: room101,
    guestName: "Amina Yusuf",
    guestPhone: "+254711222333",
    guestEmail: "amina@example.com",
    adults: 2,
    children: 0,
    checkInDate: dateOffset(0),
    checkOutDate: dateOffset(2),
    status: "checked_in",
    rateMinor: 850000,
    depositMinor: 1700000,
    notes: "In-house guest; room deposit paid, coffee charged to room.",
    source: "manual",
    checkedInAt: now,
    checkedOutAt: null,
  });
  await db
    .updateTable("rooms")
    .set({ status: "occupied", updated_at: now })
    .where("id", "=", room101)
    .execute();

  await ensureBooking({
    roomId: room201,
    guestName: "Brian Otieno",
    guestPhone: "+254722333444",
    guestEmail: "brian@example.com",
    adults: 1,
    children: 0,
    checkInDate: dateOffset(3),
    checkOutDate: dateOffset(5),
    status: "booked",
    rateMinor: 1250000,
    depositMinor: 0,
    notes: "Future booking; awaiting deposit.",
    source: "phone",
    checkedInAt: null,
    checkedOutAt: null,
  });
  await db
    .updateTable("rooms")
    .set({ status: "available", updated_at: now })
    .where("id", "=", room201)
    .execute();

  const graceId = await ensureBooking({
    roomId: room303,
    guestName: "Grace Wanjiku",
    guestPhone: "+254733444555",
    guestEmail: "grace@example.com",
    adults: 2,
    children: 1,
    checkInDate: dateOffset(0),
    checkOutDate: dateOffset(3),
    status: "checked_in",
    rateMinor: 2200000,
    depositMinor: 500000,
    notes: "Suite guest; room service charges and partial payment.",
    source: "website",
    checkedInAt: now,
    checkedOutAt: null,
  });
  await db
    .updateTable("rooms")
    .set({ status: "occupied", updated_at: now })
    .where("id", "=", room303)
    .execute();

  await ensureBooking({
    roomId: room302,
    guestName: "Peter Mwangi",
    guestPhone: "+254744555666",
    guestEmail: "peter@example.com",
    adults: 2,
    children: 0,
    checkInDate: dateOffset(1),
    checkOutDate: dateOffset(4),
    status: "booked",
    rateMinor: 2200000,
    depositMinor: 1000000,
    notes: "OTA booking; balance due at check-in.",
    source: "booking_com",
    checkedInAt: null,
    checkedOutAt: null,
  });
  await db
    .updateTable("rooms")
    .set({ status: "available", updated_at: now })
    .where("id", "=", room302)
    .execute();

  await ensureBooking({
    roomId: room103,
    guestName: "Lucy Achieng",
    guestPhone: "+254755666777",
    guestEmail: "lucy@example.com",
    adults: 2,
    children: 0,
    checkInDate: dateOffset(-2),
    checkOutDate: dateOffset(-1),
    status: "checked_out",
    rateMinor: 850000,
    depositMinor: 850000,
    notes: "Checked out; room awaiting housekeeping.",
    source: "phone",
    checkedInAt: daysAgo(2),
    checkedOutAt: daysAgo(1),
    createdAt: daysAgo(4),
  });
  await db
    .updateTable("rooms")
    .set({ status: "cleaning", updated_at: now })
    .where("id", "=", room103)
    .execute();

  const sarahId = await ensureBooking({
    roomId: room202,
    guestName: "Sarah Njeri",
    guestPhone: "+254766777888",
    guestEmail: "sarah@example.com",
    adults: 1,
    children: 0,
    checkInDate: dateOffset(-5),
    checkOutDate: dateOffset(-4),
    status: "checked_out",
    rateMinor: 850000,
    depositMinor: 0,
    notes: "Settled in cash at checkout.",
    source: "other",
    checkedInAt: daysAgo(5),
    checkedOutAt: daysAgo(4),
    createdAt: daysAgo(8),
  });

  await ensureBooking({
    roomId: room202,
    guestName: "John Kamau",
    guestPhone: "+254777888999",
    guestEmail: "john@example.com",
    adults: 2,
    children: 0,
    checkInDate: dateOffset(10),
    checkOutDate: dateOffset(12),
    status: "cancelled",
    rateMinor: 850000,
    depositMinor: 0,
    notes: "Cancelled by guest; no deposit taken.",
    source: "walk_in",
    checkedInAt: null,
    checkedOutAt: null,
    createdAt: daysAgo(1),
  });

  await ensurePayment({
    bookingId: graceId,
    method: "mpesa_manual",
    amountMinor: 1000000,
    reference: "SAMPLE-GRACE-MPESA",
    notes: "M-Pesa part-payment",
    createdAt: daysAgo(1),
  });
  await ensurePayment({
    bookingId: graceId,
    method: "cash",
    amountMinor: 250000,
    reference: "SAMPLE-GRACE-CASH",
    notes: "Cash part-payment",
    createdAt: minutesAgo(90),
  });
  await ensurePayment({
    bookingId: sarahId,
    method: "cash",
    amountMinor: 850000,
    reference: "SAMPLE-SARAH-CASH",
    notes: "Settled at checkout",
    createdAt: daysAgo(4),
  });

  await ensureRoomOrder({
    number: "#RS-1001",
    bookingId: aminaId,
    status: "served",
    deliveryStatus: "delivered",
    items: [{ name: "Coffee", quantity: 1 }],
    createdAt: minutesAgo(180),
  });
  await ensureRoomOrder({
    number: "#RS-1002",
    bookingId: aminaId,
    status: "sent",
    deliveryStatus: "pending",
    items: [{ name: "Bottled Water", quantity: 2 }],
    createdAt: minutesAgo(15),
  });
  await ensureRoomOrder({
    number: "#RS-1003",
    bookingId: graceId,
    status: "ready",
    deliveryStatus: "ready",
    items: [
      { name: "Nyama Choma", quantity: 1 },
      { name: "Soda", quantity: 1 },
    ],
    createdAt: minutesAgo(20),
  });
  await ensureRoomOrder({
    number: "#RS-1004",
    bookingId: graceId,
    status: "ready",
    deliveryStatus: "out_for_delivery",
    items: [{ name: "Fruit Platter", quantity: 1 }],
    createdAt: minutesAgo(35),
  });
  await ensureRoomOrder({
    number: "#RS-1005",
    bookingId: graceId,
    status: "preparing",
    deliveryStatus: "preparing",
    items: [{ name: "Beef Burger", quantity: 1 }],
    createdAt: minutesAgo(8),
  });
}

export async function seedSamples(db: Kysely<Database>): Promise<void> {
  const tenant = await db
    .selectFrom("tenants")
    .select("id")
    .orderBy("created_at")
    .executeTakeFirst();
  if (!tenant) return;
  const venue = await db
    .selectFrom("venues")
    .select("id")
    .where("tenant_id", "=", tenant.id)
    .orderBy("created_at")
    .executeTakeFirst();
  if (!venue) return;

  const now = new Date().toISOString();
  const stations = await db
    .selectFrom("stations")
    .select(["id", "type"])
    .where("tenant_id", "=", tenant.id)
    .where("venue_id", "=", venue.id)
    .execute();
  const stationIds: Record<string, string> = {};
  for (const station of stations) {
    stationIds[station.type] = station.id;
  }

  await ensureStaff(db, tenant.id, now);
  await ensureMenu(db, tenant.id, venue.id, stationIds, now);
  await ensureStock(db, tenant.id, venue.id, now);
  await ensureRooms(db, tenant.id, venue.id, stationIds, now);
}
