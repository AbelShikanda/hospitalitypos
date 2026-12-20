/* eslint-disable @typescript-eslint/no-explicit-any */
import { type Kysely, type Migration, type MigrationProvider } from "kysely";
import { ulid } from "ulid";

async function createIndex(
  db: Kysely<any>,
  name: string,
  table: string,
  columns: string[],
  unique = false,
) {
  let builder = db.schema.createIndex(name).on(table).columns(columns);
  if (unique) builder = builder.unique();
  try {
    await builder.execute();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/already exists|Duplicate key name/i.test(message)) return;
    throw error;
  }
}

const initial: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("tenants")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("venues")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("users")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("pin_hash", "varchar(255)", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("memberships")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("user_id", "char(26)", (column) => column.notNull())
      .addColumn("role", "varchar(40)", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("memberships").ifExists().execute();
    await db.schema.dropTable("users").ifExists().execute();
    await db.schema.dropTable("venues").ifExists().execute();
    await db.schema.dropTable("tenants").ifExists().execute();
  },
};

const sessions: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("sessions")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("user_id", "char(26)", (column) => column.notNull())
      .addColumn("token_hash", "varchar(64)", (column) => column.notNull())
      .addColumn("device_id", "varchar(128)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("expires_at", "timestamp", (column) => column.notNull())
      .addColumn("revoked_at", "timestamp")
      .execute();

    await createIndex(
      db,
      "sessions_token_hash_idx",
      "sessions",
      ["token_hash"], true,
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("sessions").ifExists().execute();
  },
};

const menuFloorOrders: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("menu_categories")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("sort_order", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("menu_items")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("category_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("description", "text")
      .addColumn("price_minor", "integer", (column) => column.notNull())
      .addColumn("tax_rate", "integer", (column) =>
        column.notNull().defaultTo(16),
      )
      .addColumn("is_available", "integer", (column) =>
        column.notNull().defaultTo(1),
      )
      .addColumn("sort_order", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("modifier_groups")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("min_select", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("max_select", "integer", (column) =>
        column.notNull().defaultTo(1),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("modifiers")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("group_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("price_delta_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("sort_order", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("menu_item_modifier_groups")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("item_id", "char(26)", (column) => column.notNull())
      .addColumn("group_id", "char(26)", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("venue_prices")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("item_id", "char(26)", (column) => column.notNull())
      .addColumn("price_minor", "integer", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("areas")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("sort_order", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("dining_tables")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("area_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(40)", (column) => column.notNull())
      .addColumn("seats", "integer", (column) => column.notNull().defaultTo(2))
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("free"),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("orders")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("table_id", "char(26)")
      .addColumn("number", "varchar(20)", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("open"),
      )
      .addColumn("subtotal_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("tax_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("total_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("notes", "text")
      .addColumn("opened_by", "char(26)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .addColumn("closed_at", "timestamp")
      .execute();

    await db.schema
      .createTable("order_items")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("order_id", "char(26)", (column) => column.notNull())
      .addColumn("item_id", "char(26)", (column) => column.notNull())
      .addColumn("name_snapshot", "varchar(120)", (column) => column.notNull())
      .addColumn("unit_price_minor", "integer", (column) => column.notNull())
      .addColumn("quantity", "integer", (column) => column.notNull())
      .addColumn("tax_rate", "integer", (column) =>
        column.notNull().defaultTo(16),
      )
      .addColumn("line_total_minor", "integer", (column) => column.notNull())
      .addColumn("notes", "text")
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("pending"),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("order_item_modifiers")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("order_item_id", "char(26)", (column) => column.notNull())
      .addColumn("modifier_id", "char(26)", (column) => column.notNull())
      .addColumn("name_snapshot", "varchar(120)", (column) => column.notNull())
      .addColumn("price_delta_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();

    await db.schema
      .createTable("order_events")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("order_id", "char(26)", (column) => column.notNull())
      .addColumn("type", "varchar(40)", (column) => column.notNull())
      .addColumn("data", "text", (column) => column.notNull())
      .addColumn("actor_user_id", "char(26)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "menu_items_tenant_category_idx",
      "menu_items",
      ["tenant_id", "category_id"],
    );
    await createIndex(
      db,
      "modifiers_tenant_group_idx",
      "modifiers",
      ["tenant_id", "group_id"],
    );
    await createIndex(
      db,
      "menu_item_modifier_groups_uidx",
      "menu_item_modifier_groups",
      ["tenant_id", "item_id", "group_id"], true,
    );
    await createIndex(
      db,
      "venue_prices_uidx",
      "venue_prices",
      ["tenant_id", "venue_id", "item_id"], true,
    );
    await createIndex(
      db,
      "areas_tenant_venue_idx",
      "areas",
      ["tenant_id", "venue_id"],
    );
    await createIndex(
      db,
      "dining_tables_uidx",
      "dining_tables",
      ["tenant_id", "venue_id", "name"], true,
    );
    await createIndex(
      db,
      "orders_tenant_venue_status_idx",
      "orders",
      ["tenant_id", "venue_id", "status"],
    );
    await createIndex(
      db,
      "order_items_tenant_order_idx",
      "order_items",
      ["tenant_id", "order_id"],
    );
    await createIndex(
      db,
      "order_events_tenant_order_idx",
      "order_events",
      ["tenant_id", "order_id"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("order_events").ifExists().execute();
    await db.schema.dropTable("order_item_modifiers").ifExists().execute();
    await db.schema.dropTable("order_items").ifExists().execute();
    await db.schema.dropTable("orders").ifExists().execute();
    await db.schema.dropTable("dining_tables").ifExists().execute();
    await db.schema.dropTable("areas").ifExists().execute();
    await db.schema.dropTable("venue_prices").ifExists().execute();
    await db.schema.dropTable("menu_item_modifier_groups").ifExists().execute();
    await db.schema.dropTable("modifiers").ifExists().execute();
    await db.schema.dropTable("modifier_groups").ifExists().execute();
    await db.schema.dropTable("menu_items").ifExists().execute();
    await db.schema.dropTable("menu_categories").ifExists().execute();
  },
};

const orderIdempotency: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("orders")
      .addColumn("idempotency_key", "varchar(128)")
      .execute();

    await createIndex(
      db,
      "orders_tenant_idempotency_uidx",
      "orders",
      ["tenant_id", "idempotency_key"], true,
    );
  },

  async down(db: Kysely<any>) {
    await db.schema
      .dropIndex("orders_tenant_idempotency_uidx")
      .ifExists()
      .execute();
    await db.schema
      .alterTable("orders")
      .dropColumn("idempotency_key")
      .execute();
  },
};

const orderEventIdempotency: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("order_events")
      .addColumn("idempotency_key", "varchar(128)")
      .execute();

    await createIndex(
      db,
      "order_events_tenant_idempotency_uidx",
      "order_events",
      ["tenant_id", "idempotency_key"], true,
    );
  },

  async down(db: Kysely<any>) {
    await db.schema
      .dropIndex("order_events_tenant_idempotency_uidx")
      .ifExists()
      .execute();
    await db.schema
      .alterTable("order_events")
      .dropColumn("idempotency_key")
      .execute();
  },
};

const orderCourses: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("menu_items")
      .addColumn("course", "varchar(20)", (column) =>
        column.notNull().defaultTo("main"),
      )
      .execute();

    await db.schema
      .alterTable("order_items")
      .addColumn("course", "varchar(20)", (column) =>
        column.notNull().defaultTo("main"),
      )
      .execute();
  },

  async down(db: Kysely<any>) {
    await db.schema.alterTable("order_items").dropColumn("course").execute();
    await db.schema.alterTable("menu_items").dropColumn("course").execute();
  },
};

const printJobs: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("print_jobs")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("order_id", "char(26)", (column) => column.notNull())
      .addColumn("type", "varchar(20)", (column) => column.notNull())
      .addColumn("payload", "text", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("queued"),
      )
      .addColumn("attempts", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("error", "text")
      .addColumn("idempotency_key", "varchar(128)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "print_jobs_tenant_idempotency_uidx",
      "print_jobs",
      ["tenant_id", "idempotency_key"], true,
    );

    await createIndex(
      db,
      "print_jobs_tenant_status_idx",
      "print_jobs",
      ["tenant_id", "venue_id", "status"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("print_jobs").ifExists().execute();
  },
};

const payments: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("payments")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("order_id", "char(26)", (column) => column.notNull())
      .addColumn("method", "varchar(20)", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("pending"),
      )
      .addColumn("amount_minor", "integer", (column) => column.notNull())
      .addColumn("currency", "varchar(3)", (column) =>
        column.notNull().defaultTo("KES"),
      )
      .addColumn("idempotency_key", "varchar(128)", (column) =>
        column.notNull(),
      )
      .addColumn("provider_ref", "varchar(128)")
      .addColumn("details", "text", (column) => column.notNull())
      .addColumn("created_by", "char(26)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .addColumn("confirmed_at", "timestamp")
      .execute();

    await db.schema
      .createTable("payment_events")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("payment_id", "char(26)", (column) => column.notNull())
      .addColumn("type", "varchar(40)", (column) => column.notNull())
      .addColumn("data", "text", (column) => column.notNull())
      .addColumn("actor_user_id", "char(26)")
      .addColumn("idempotency_key", "varchar(128)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "payments_tenant_idempotency_uidx",
      "payments",
      ["tenant_id", "idempotency_key"], true,
    );

    await createIndex(
      db,
      "payments_tenant_order_idx",
      "payments",
      ["tenant_id", "order_id"],
    );

    await createIndex(
      db,
      "payment_events_tenant_payment_idx",
      "payment_events",
      ["tenant_id", "payment_id"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("payment_events").ifExists().execute();
    await db.schema.dropTable("payments").ifExists().execute();
  },
};

const paymentCredentials: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("payment_credentials")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("provider", "varchar(20)", (column) => column.notNull())
      .addColumn("environment", "varchar(20)", (column) => column.notNull())
      .addColumn("encrypted_config", "text", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "payment_credentials_uidx",
      "payment_credentials",
      ["tenant_id", "provider", "environment"], true,
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("payment_credentials").ifExists().execute();
  },
};

const stations: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("stations")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("type", "varchar(20)", (column) =>
        column.notNull().defaultTo("kitchen"),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .alterTable("menu_items")
      .addColumn("station_id", "char(26)")
      .execute();

    await db.schema
      .alterTable("order_items")
      .addColumn("station_id", "char(26)")
      .execute();

    await createIndex(
      db,
      "stations_tenant_venue_idx",
      "stations",
      ["tenant_id", "venue_id"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.alterTable("order_items").dropColumn("station_id").execute();
    await db.schema.alterTable("menu_items").dropColumn("station_id").execute();
    await db.schema.dropTable("stations").ifExists().execute();
  },
};

const shiftsAndDiscounts: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("shifts")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("user_id", "char(26)", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("open"),
      )
      .addColumn("starting_cash_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("counted_cash_minor", "integer")
      .addColumn("notes", "text")
      .addColumn("opened_by", "char(26)", (column) => column.notNull())
      .addColumn("closed_by", "char(26)")
      .addColumn("clock_in_at", "timestamp", (column) => column.notNull())
      .addColumn("clock_out_at", "timestamp")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .alterTable("orders")
      .addColumn("discount_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();

    await db.schema.alterTable("orders").addColumn("discount_reason", "text").execute();

    await createIndex(
      db,
      "shifts_tenant_venue_status_idx",
      "shifts",
      ["tenant_id", "venue_id", "status"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.alterTable("orders").dropColumn("discount_reason").execute();
    await db.schema.alterTable("orders").dropColumn("discount_minor").execute();
    await db.schema.dropTable("shifts").ifExists().execute();
  },
};

const inventory: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("stock_items")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("unit", "varchar(20)", (column) =>
        column.notNull().defaultTo("pcs"),
      )
      .addColumn("quantity", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("par_level", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("cost_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("recipes")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("menu_item_id", "char(26)", (column) => column.notNull())
      .addColumn("stock_item_id", "char(26)", (column) => column.notNull())
      .addColumn("quantity", "integer", (column) =>
        column.notNull().defaultTo(1),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("stock_movements")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("stock_item_id", "char(26)", (column) => column.notNull())
      .addColumn("type", "varchar(20)", (column) => column.notNull())
      .addColumn("quantity_delta", "integer", (column) => column.notNull())
      .addColumn("reason", "text")
      .addColumn("reference_id", "char(26)")
      .addColumn("order_id", "char(26)")
      .addColumn("actor_user_id", "char(26)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("suppliers")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("phone", "varchar(40)")
      .addColumn("email", "varchar(120)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "stock_items_tenant_venue_idx",
      "stock_items",
      ["tenant_id", "venue_id"],
    );
    await createIndex(
      db,
      "recipes_tenant_item_uidx",
      "recipes",
      ["tenant_id", "menu_item_id", "stock_item_id"], true,
    );
    await createIndex(
      db,
      "stock_movements_reference_uidx",
      "stock_movements",
      ["tenant_id", "reference_id", "stock_item_id", "type"], true,
    );
    await createIndex(
      db,
      "suppliers_tenant_venue_idx",
      "suppliers",
      ["tenant_id", "venue_id"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("suppliers").ifExists().execute();
    await db.schema.dropTable("stock_movements").ifExists().execute();
    await db.schema.dropTable("recipes").ifExists().execute();
    await db.schema.dropTable("stock_items").ifExists().execute();
  },
};

const paymentTips: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("payments")
      .addColumn("tip_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
  },

  async down(db: Kysely<any>) {
    await db.schema.alterTable("payments").dropColumn("tip_minor").execute();
  },
};

const cloudSync: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("outbox_events")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("entity", "varchar(40)", (column) => column.notNull())
      .addColumn("entity_id", "char(26)", (column) => column.notNull())
      .addColumn("op", "varchar(20)", (column) => column.notNull())
      .addColumn("payload", "text", (column) => column.notNull())
      .addColumn("idempotency_key", "varchar(128)", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("synced_at", "timestamp")
      .addColumn("attempts", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();

    await db.schema
      .createTable("inbox_messages")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)")
      .addColumn("entity", "varchar(40)", (column) => column.notNull())
      .addColumn("entity_id", "char(26)", (column) => column.notNull())
      .addColumn("op", "varchar(20)", (column) => column.notNull())
      .addColumn("payload", "text", (column) => column.notNull())
      .addColumn("idempotency_key", "varchar(128)", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("applied_at", "timestamp")
      .execute();

    await db.schema
      .createTable("sync_cursors")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("last_outbox_at", "timestamp")
      .addColumn("last_inbox_at", "timestamp")
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("heartbeats")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("version", "varchar(40)", (column) => column.notNull())
      .addColumn("schema_version", "integer", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) => column.notNull())
      .addColumn("last_seen_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("cloud_jobs")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("type", "varchar(40)", (column) => column.notNull())
      .addColumn("payload", "text", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("queued"),
      )
      .addColumn("attempts", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("run_at", "timestamp", (column) => column.notNull())
      .addColumn("error", "text")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("api_tokens")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("token_hash", "varchar(64)", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("revoked_at", "timestamp")
      .execute();

    await db.schema
      .createTable("subscriptions")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("plan", "varchar(40)", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) => column.notNull())
      .addColumn("trial_ends_at", "timestamp")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("cloud_backups")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("location", "varchar(255)", (column) => column.notNull())
      .addColumn("checksum", "varchar(128)", (column) => column.notNull())
      .addColumn("size_bytes", "integer", (column) => column.notNull())
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "outbox_events_tenant_synced_idx",
      "outbox_events",
      ["tenant_id", "synced_at", "created_at"],
    );
    await createIndex(
      db,
      "outbox_events_idempotency_uidx",
      "outbox_events",
      ["tenant_id", "idempotency_key"], true,
    );
    await createIndex(
      db,
      "inbox_messages_idempotency_uidx",
      "inbox_messages",
      ["tenant_id", "idempotency_key"], true,
    );
    await createIndex(
      db,
      "sync_cursors_uidx",
      "sync_cursors",
      ["tenant_id", "venue_id"], true,
    );
    await createIndex(
      db,
      "heartbeats_tenant_venue_idx",
      "heartbeats",
      ["tenant_id", "venue_id"],
    );
    await createIndex(
      db,
      "cloud_jobs_status_idx",
      "cloud_jobs",
      ["status", "run_at"],
    );
    await createIndex(
      db,
      "api_tokens_hash_uidx",
      "api_tokens",
      ["token_hash"], true,
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("api_tokens").ifExists().execute();
    await db.schema.dropTable("cloud_jobs").ifExists().execute();
    await db.schema.dropTable("heartbeats").ifExists().execute();
    await db.schema.dropTable("sync_cursors").ifExists().execute();
    await db.schema.dropTable("inbox_messages").ifExists().execute();
    await db.schema.dropTable("outbox_events").ifExists().execute();
    await db.schema.dropTable("subscriptions").ifExists().execute();
    await db.schema.dropTable("cloud_backups").ifExists().execute();
  },
};

const venueSettingsAndFeedback: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("venue_settings")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("stock_enabled", "integer", (column) =>
        column.notNull().defaultTo(1),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("feedback")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)")
      .addColumn("user_id", "char(26)", (column) => column.notNull())
      .addColumn("category", "varchar(40)", (column) => column.notNull())
      .addColumn("subject", "varchar(160)", (column) => column.notNull())
      .addColumn("message", "text", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("open"),
      )
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "venue_settings_uidx",
      "venue_settings",
      ["tenant_id", "venue_id"], true,
    );
    await createIndex(
      db,
      "feedback_tenant_venue_idx",
      "feedback",
      ["tenant_id", "venue_id", "created_at"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("feedback").ifExists().execute();
    await db.schema.dropTable("venue_settings").ifExists().execute();
  },
};

const housekeepingAndTips: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("users")
      .addColumn("is_active", "integer", (column) =>
        column.notNull().defaultTo(1),
      )
      .execute();

    await db.schema
      .alterTable("venue_settings")
      .addColumn("tip_enabled", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .addColumn("tip_threshold_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .addColumn("tip_percent", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();

    await db.schema
      .alterTable("shifts")
      .addColumn("clock_in_notes", "text")
      .execute();
  },

  async down(db: Kysely<any>) {
    await db.schema.alterTable("shifts").dropColumn("clock_in_notes").execute();
    await db.schema.alterTable("venue_settings").dropColumn("tip_percent").execute();
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("tip_threshold_minor")
      .execute();
    await db.schema.alterTable("venue_settings").dropColumn("tip_enabled").execute();
    await db.schema.alterTable("users").dropColumn("is_active").execute();
  },
};

const systemEvents: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("system_events")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("user_id", "char(26)", (column) => column.notNull())
      .addColumn("action", "varchar(40)", (column) => column.notNull())
      .addColumn("details", "text")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "system_events_tenant_created_idx",
      "system_events",
      ["tenant_id", "created_at"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("system_events").ifExists().execute();
  },
};

const forcedPinChange: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("users")
      .addColumn("must_change_pin", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
  },

  async down(db: Kysely<any>) {
    await db.schema.alterTable("users").dropColumn("must_change_pin").execute();
  },
};

const roomsAndBookings: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("room_types")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("description", "text")
      .addColumn("base_rate_minor", "integer", (column) => column.notNull())
      .addColumn("capacity", "integer", (column) =>
        column.notNull().defaultTo(1),
      )
      .addColumn("beds", "varchar(120)", (column) => column.notNull())
      .addColumn("has_kitchen", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("has_bathroom", "integer", (column) =>
        column.notNull().defaultTo(1),
      )
      .addColumn("has_wifi", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("has_tv", "integer", (column) => column.notNull().defaultTo(0))
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("rooms")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("room_type_id", "char(26)", (column) => column.notNull())
      .addColumn("number", "varchar(40)", (column) => column.notNull())
      .addColumn("floor", "varchar(40)")
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("available"),
      )
      .addColumn("notes", "text")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("bookings")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("room_id", "char(26)", (column) => column.notNull())
      .addColumn("guest_name", "varchar(120)", (column) => column.notNull())
      .addColumn("guest_phone", "varchar(40)")
      .addColumn("guest_email", "varchar(160)")
      .addColumn("check_in_date", "varchar(10)", (column) => column.notNull())
      .addColumn("check_out_date", "varchar(10)", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) =>
        column.notNull().defaultTo("booked"),
      )
      .addColumn("rate_minor", "integer", (column) => column.notNull())
      .addColumn("deposit_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .addColumn("notes", "text")
      .addColumn("source", "varchar(20)", (column) =>
        column.notNull().defaultTo("manual"),
      )
      .addColumn("created_by", "char(26)")
      .addColumn("checked_in_at", "timestamp")
      .addColumn("checked_out_at", "timestamp")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .createTable("booking_payments")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("booking_id", "char(26)", (column) => column.notNull())
      .addColumn("method", "varchar(20)", (column) => column.notNull())
      .addColumn("amount_minor", "integer", (column) => column.notNull())
      .addColumn("reference", "varchar(120)")
      .addColumn("created_by", "char(26)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .alterTable("orders")
      .addColumn("booking_id", "char(26)")
      .execute();

    await createIndex(
      db,
      "rooms_tenant_venue_number_uidx",
      "rooms",
      ["tenant_id", "venue_id", "number"], true,
    );
    await createIndex(
      db,
      "bookings_tenant_venue_status_idx",
      "bookings",
      ["tenant_id", "venue_id", "status"],
    );
    await createIndex(
      db,
      "bookings_tenant_room_dates_idx",
      "bookings",
      ["tenant_id", "room_id", "check_in_date", "check_out_date"],
    );
    await createIndex(
      db,
      "booking_payments_tenant_booking_idx",
      "booking_payments",
      ["tenant_id", "booking_id"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.alterTable("orders").dropColumn("booking_id").execute();
    await db.schema.dropTable("booking_payments").ifExists().execute();
    await db.schema.dropTable("bookings").ifExists().execute();
    await db.schema.dropTable("rooms").ifExists().execute();
    await db.schema.dropTable("room_types").ifExists().execute();
  },
};

const bookingChannels: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("booking_channels")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("name", "varchar(120)", (column) => column.notNull())
      .addColumn("token_hash", "varchar(64)", (column) => column.notNull())
      .addColumn("is_active", "integer", (column) =>
        column.notNull().defaultTo(1),
      )
      .addColumn("last_used_at", "timestamp")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await db.schema
      .alterTable("bookings")
      .addColumn("channel_id", "char(26)")
      .execute();
    await db.schema
      .alterTable("bookings")
      .addColumn("external_ref", "varchar(120)")
      .execute();

    await createIndex(
      db,
      "booking_channels_token_hash_uidx",
      "booking_channels",
      ["token_hash"], true,
    );
    await createIndex(
      db,
      "booking_channels_tenant_venue_idx",
      "booking_channels",
      ["tenant_id", "venue_id"],
    );
    await createIndex(
      db,
      "bookings_tenant_channel_external_uidx",
      "bookings",
      ["tenant_id", "channel_id", "external_ref"], true,
    );
  },

  async down(db: Kysely<any>) {
    await db.schema
      .dropIndex("bookings_tenant_channel_external_uidx")
      .ifExists()
      .execute();
    await db.schema
      .dropIndex("booking_channels_tenant_venue_idx")
      .ifExists()
      .execute();
    await db.schema
      .dropIndex("booking_channels_token_hash_uidx")
      .ifExists()
      .execute();
    await db.schema.alterTable("bookings").dropColumn("external_ref").execute();
    await db.schema.alterTable("bookings").dropColumn("channel_id").execute();
    await db.schema.dropTable("booking_channels").ifExists().execute();
  },
};


const updateSettings: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("venue_settings")
      .addColumn("update_auto", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .addColumn("update_window_start", "varchar(5)", (column) =>
        column.notNull().defaultTo("02:00"),
      )
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .addColumn("update_window_end", "varchar(5)", (column) =>
        column.notNull().defaultTo("05:00"),
      )
      .execute();
  },

  async down(db: Kysely<any>) {
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("update_window_end")
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("update_window_start")
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("update_auto")
      .execute();
  },
};


const roomOperationsAndNotifications: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("bookings")
      .addColumn("adults", "integer", (column) =>
        column.notNull().defaultTo(1),
      )
      .execute();
    await db.schema
      .alterTable("bookings")
      .addColumn("children", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();

    await db.schema
      .alterTable("booking_payments")
      .addColumn("notes", "text")
      .execute();
    await db.schema
      .alterTable("booking_payments")
      .addColumn("idempotency_key", "varchar(128)")
      .execute();
    await createIndex(
      db,
      "booking_payments_tenant_idempotency_uidx",
      "booking_payments",
      ["tenant_id", "idempotency_key"], true,
    );

    await db.schema
      .alterTable("orders")
      .addColumn("delivery_status", "varchar(30)")
      .execute();
    await createIndex(
      db,
      "orders_tenant_booking_idx",
      "orders",
      ["tenant_id", "booking_id"],
    );

    await db.schema
      .createTable("notifications")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("user_id", "char(26)", (column) => column.notNull())
      .addColumn("type", "varchar(40)", (column) => column.notNull())
      .addColumn("title", "varchar(160)", (column) => column.notNull())
      .addColumn("body", "text", (column) => column.notNull())
      .addColumn("entity_type", "varchar(30)")
      .addColumn("entity_id", "char(26)")
      .addColumn("view", "varchar(30)")
      .addColumn("read_at", "timestamp")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "notifications_tenant_user_created_idx",
      "notifications",
      ["tenant_id", "user_id", "created_at"],
    );
    await createIndex(
      db,
      "notifications_tenant_user_read_idx",
      "notifications",
      ["tenant_id", "user_id", "read_at"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("notifications").ifExists().execute();
    await db.schema.dropIndex("orders_tenant_booking_idx").ifExists().execute();
    await db.schema.alterTable("orders").dropColumn("delivery_status").execute();
    await db.schema
      .dropIndex("booking_payments_tenant_idempotency_uidx")
      .ifExists()
      .execute();
    await db.schema
      .alterTable("booking_payments")
      .dropColumn("idempotency_key")
      .execute();
    await db.schema.alterTable("booking_payments").dropColumn("notes").execute();
    await db.schema.alterTable("bookings").dropColumn("children").execute();
    await db.schema.alterTable("bookings").dropColumn("adults").execute();
  },
};


const auditsAndReservations: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("audit_events")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)")
      .addColumn("user_id", "char(26)")
      .addColumn("method", "varchar(10)", (column) => column.notNull())
      .addColumn("path", "varchar(240)", (column) => column.notNull())
      .addColumn("action", "varchar(80)", (column) => column.notNull())
      .addColumn("entity_type", "varchar(40)")
      .addColumn("entity_id", "varchar(80)")
      .addColumn("status_code", "integer", (column) => column.notNull())
      .addColumn("success", "integer", (column) => column.notNull())
      .addColumn("details", "text")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "audit_events_tenant_created_idx",
      "audit_events",
      ["tenant_id", "created_at"],
    );
    await createIndex(
      db,
      "audit_events_tenant_venue_created_idx",
      "audit_events",
      ["tenant_id", "venue_id", "created_at"],
    );

    await db.schema
      .createTable("reservations")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("table_id", "char(26)")
      .addColumn("guest_name", "varchar(120)", (column) => column.notNull())
      .addColumn("guest_phone", "varchar(40)")
      .addColumn("guest_email", "varchar(160)")
      .addColumn("party_size", "integer", (column) => column.notNull().defaultTo(1))
      .addColumn("reservation_date", "varchar(10)", (column) => column.notNull())
      .addColumn("reservation_time", "varchar(5)", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) => column.notNull().defaultTo("reserved"))
      .addColumn("notes", "text")
      .addColumn("created_by", "char(26)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .addColumn("updated_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "reservations_tenant_venue_date_idx",
      "reservations",
      ["tenant_id", "venue_id", "reservation_date", "reservation_time"],
    );
    await createIndex(
      db,
      "reservations_tenant_table_date_idx",
      "reservations",
      ["tenant_id", "table_id", "reservation_date"],
    );
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("reservations").ifExists().execute();
    await db.schema.dropTable("audit_events").ifExists().execute();
  },
};

const depositsAndWorkflowLocking: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("venue_settings")
      .addColumn("reservation_min_deposit_minor", "integer", (column) =>
        column.notNull().defaultTo(100000),
      )
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .addColumn("reservation_cancellation_percent", "integer", (column) =>
        column.notNull().defaultTo(50),
      )
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .addColumn("booking_min_deposit_minor", "integer", (column) =>
        column.notNull().defaultTo(100000),
      )
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .addColumn("booking_cancellation_percent", "integer", (column) =>
        column.notNull().defaultTo(100),
      )
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .addColumn("check_in_minimum_percent", "integer", (column) =>
        column.notNull().defaultTo(50),
      )
      .execute();

    await db.schema
      .alterTable("bookings")
      .addColumn("deposit_method", "varchar(20)")
      .execute();
    await db.schema
      .alterTable("bookings")
      .addColumn("deposit_reference", "varchar(120)")
      .execute();
    await db.schema
      .alterTable("bookings")
      .addColumn("cancellation_penalty_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
    await db.schema
      .alterTable("bookings")
      .addColumn("cancellation_reason", "text")
      .execute();
    await db.schema
      .alterTable("bookings")
      .addColumn("check_in_exception", "text")
      .execute();
    await db.schema
      .alterTable("bookings")
      .addColumn("check_out_exception", "text")
      .execute();

    await db.schema
      .alterTable("booking_payments")
      .addColumn("kind", "varchar(20)", (column) =>
        column.notNull().defaultTo("payment"),
      )
      .execute();
    await db.schema
      .alterTable("booking_payments")
      .addColumn("proof", "varchar(240)")
      .execute();

    await db.schema
      .alterTable("reservations")
      .addColumn("deposit_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
    await db.schema
      .alterTable("reservations")
      .addColumn("deposit_method", "varchar(20)")
      .execute();
    await db.schema
      .alterTable("reservations")
      .addColumn("deposit_reference", "varchar(120)")
      .execute();
    await db.schema
      .alterTable("reservations")
      .addColumn("deposit_notes", "text")
      .execute();
    await db.schema
      .alterTable("reservations")
      .addColumn("deposit_status", "varchar(20)", (column) =>
        column.notNull().defaultTo("unpaid"),
      )
      .execute();
    await db.schema
      .alterTable("reservations")
      .addColumn("cancellation_penalty_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
    await db.schema
      .alterTable("reservations")
      .addColumn("cancellation_reason", "text")
      .execute();

    await db.schema
      .createTable("reservation_payments")
      .ifNotExists()
      .addColumn("id", "char(26)", (column) => column.primaryKey().notNull())
      .addColumn("tenant_id", "char(26)", (column) => column.notNull())
      .addColumn("venue_id", "char(26)", (column) => column.notNull())
      .addColumn("reservation_id", "char(26)", (column) => column.notNull())
      .addColumn("kind", "varchar(20)", (column) => column.notNull())
      .addColumn("method", "varchar(20)", (column) => column.notNull())
      .addColumn("amount_minor", "integer", (column) => column.notNull())
      .addColumn("reference", "varchar(120)")
      .addColumn("proof", "varchar(240)")
      .addColumn("notes", "text")
      .addColumn("idempotency_key", "varchar(128)")
      .addColumn("created_by", "char(26)")
      .addColumn("created_at", "timestamp", (column) => column.notNull())
      .execute();

    await createIndex(
      db,
      "reservation_payments_tenant_reservation_idx",
      "reservation_payments",
      ["tenant_id", "reservation_id", "created_at"],
    );
    await createIndex(
      db,
      "reservation_payments_tenant_idempotency_uidx",
      "reservation_payments",
      ["tenant_id", "idempotency_key"], true,
    );

    const deposited = await db
      .selectFrom("booking_payments")
      .select(["tenant_id", "booking_id"])
      .where("kind", "=", "deposit")
      .execute();
    const depositedKeys = new Set(
      deposited.map((row) => `${row.tenant_id}:${row.booking_id}`),
    );
    const existing = await db
      .selectFrom("bookings")
      .select([
        "id",
        "tenant_id",
        "venue_id",
        "deposit_minor",
        "created_by",
        "created_at",
      ])
      .where("deposit_minor", ">", 0)
      .execute();
    for (const booking of existing) {
      if (depositedKeys.has(`${booking.tenant_id}:${booking.id}`)) continue;
      await db
        .insertInto("booking_payments")
        .values({
          id: ulid(),
          tenant_id: booking.tenant_id,
          venue_id: booking.venue_id,
          booking_id: booking.id,
          kind: "deposit",
          method: "legacy",
          amount_minor: booking.deposit_minor,
          reference: "migrated deposit",
          proof: null,
          notes: "Existing booking deposit",
          idempotency_key: null,
          created_by: booking.created_by,
          created_at: booking.created_at,
        })
        .execute();
    }
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("reservation_payments").ifExists().execute();
    await db.schema
      .alterTable("reservations")
      .dropColumn("cancellation_reason")
      .execute();
    await db.schema
      .alterTable("reservations")
      .dropColumn("cancellation_penalty_minor")
      .execute();
    await db.schema.alterTable("reservations").dropColumn("deposit_status").execute();
    await db.schema.alterTable("reservations").dropColumn("deposit_notes").execute();
    await db.schema.alterTable("reservations").dropColumn("deposit_reference").execute();
    await db.schema.alterTable("reservations").dropColumn("deposit_method").execute();
    await db.schema.alterTable("reservations").dropColumn("deposit_minor").execute();
    await db.schema.alterTable("booking_payments").dropColumn("proof").execute();
    await db.schema.alterTable("booking_payments").dropColumn("kind").execute();
    await db.schema.alterTable("bookings").dropColumn("check_out_exception").execute();
    await db.schema.alterTable("bookings").dropColumn("check_in_exception").execute();
    await db.schema.alterTable("bookings").dropColumn("cancellation_reason").execute();
    await db.schema
      .alterTable("bookings")
      .dropColumn("cancellation_penalty_minor")
      .execute();
    await db.schema.alterTable("bookings").dropColumn("deposit_reference").execute();
    await db.schema.alterTable("bookings").dropColumn("deposit_method").execute();
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("check_in_minimum_percent")
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("booking_cancellation_percent")
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("booking_min_deposit_minor")
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("reservation_cancellation_percent")
      .execute();
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("reservation_min_deposit_minor")
      .execute();
  },
};

const orderItemSeats: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("order_items")
      .addColumn("seat", "integer")
      .execute();
  },

  async down(db: Kysely<any>) {
    await db.schema.alterTable("order_items").dropColumn("seat").execute();
  },
};

const cateringLevy: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .alterTable("venue_settings")
      .addColumn("catering_levy_bps", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
    await db.schema
      .alterTable("orders")
      .addColumn("levy_minor", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
    await db.schema
      .alterTable("orders")
      .addColumn("levy_bps", "integer", (column) =>
        column.notNull().defaultTo(0),
      )
      .execute();
  },

  async down(db: Kysely<any>) {
    await db.schema.alterTable("orders").dropColumn("levy_bps").execute();
    await db.schema.alterTable("orders").dropColumn("levy_minor").execute();
    await db.schema
      .alterTable("venue_settings")
      .dropColumn("catering_levy_bps")
      .execute();
  },
};

const migrations: Record<string, Migration> = {
  "001_initial": initial,
  "002_sessions": sessions,
  "003_menu_floor_orders": menuFloorOrders,
  "004_order_idempotency": orderIdempotency,
  "005_order_event_idempotency": orderEventIdempotency,
  "006_order_courses": orderCourses,
  "007_print_jobs": printJobs,
  "008_payments": payments,
  "009_payment_credentials": paymentCredentials,
  "010_stations": stations,
  "011_shifts_discounts": shiftsAndDiscounts,
  "012_inventory": inventory,
  "013_payment_tips": paymentTips,
  "014_cloud_sync": cloudSync,
  "015_venue_settings_feedback": venueSettingsAndFeedback,
  "016_housekeeping_and_tips": housekeepingAndTips,
  "017_system_events": systemEvents,
  "018_forced_pin_change": forcedPinChange,
  "019_rooms_and_bookings": roomsAndBookings,
  "020_booking_channels": bookingChannels,
  "021_update_settings": updateSettings,
  "022_room_operations_and_notifications": roomOperationsAndNotifications,
  "023_audit_and_reservations": auditsAndReservations,
  "024_deposits_and_workflow_locking": depositsAndWorkflowLocking,
  "025_order_item_seats": orderItemSeats,
  "026_catering_levy": cateringLevy,
};

export const migrationProvider: MigrationProvider = {
  async getMigrations() {
    return migrations;
  },
};
