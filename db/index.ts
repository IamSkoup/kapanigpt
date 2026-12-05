import { env } from "cloudflare:workers";
import { getConnectionString } from "@netlify/database";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

export function getDb() {
  const hyperdrive = (env as unknown as {
    HYPERDRIVE?: { connectionString: string };
  }).HYPERDRIVE;
  const connectionString = hyperdrive?.connectionString
    || process.env.DATABASE_URL
    || getConnectionString();
  if (!connectionString) throw new Error("База данных KapaniGPT пока не подключена.");
  // Hyperdrive pools upstream connections. Do not reuse sockets across
  // Worker requests, where Cloudflare disallows cross-request I/O.
  const pool = new pg.Pool({
    connectionString,
    max: 1,
    idleTimeoutMillis: 1000,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true,
  });
  return drizzle(pool, { schema });
}
