import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import BetterSqlite3 from "better-sqlite3";
import { Kysely, MysqlDialect, PostgresDialect, SqliteDialect } from "kysely";
import { createPool } from "mysql2";
import { Pool } from "pg";
import { MysqlTimestampPlugin } from "./mysql-timestamp.js";
import type { Database } from "./schema.js";

export type Dialect = "sqlite" | "postgres" | "mysql";

export interface DbConfig {
  dialect: Dialect;
  url: string;
}

const dialects = new WeakMap<Kysely<Database>, Dialect>();

function remember(
  db: Kysely<Database>,
  dialect: Dialect,
): Kysely<Database> {
  dialects.set(db, dialect);
  return db;
}

export function getDialect(db: Kysely<Database>): Dialect {
  return dialects.get(db) ?? "sqlite";
}

export function createDb(config: DbConfig): Kysely<Database> {
  switch (config.dialect) {
    case "sqlite": {
      const file = config.url.replace(/^file:/, "");
      mkdirSync(dirname(file), { recursive: true });
      const database = new BetterSqlite3(file);
      database.pragma("journal_mode = WAL");
      database.pragma("foreign_keys = ON");
      return remember(
        new Kysely<Database>({
          dialect: new SqliteDialect({ database }),
        }),
        "sqlite",
      );
    }
    case "postgres":
      return remember(
        new Kysely<Database>({
          dialect: new PostgresDialect({
            pool: new Pool({ connectionString: config.url }),
          }),
        }),
        "postgres",
      );
    case "mysql":
      return remember(
        new Kysely<Database>({
          dialect: new MysqlDialect({
            pool: createPool({
              uri: config.url,
              timezone: "Z",
            }),
          }),
          plugins: [new MysqlTimestampPlugin()],
        }),
        "mysql",
      );
  }
}
