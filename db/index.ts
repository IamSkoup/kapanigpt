import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

type Database = ReturnType<typeof drizzle<typeof schema>>;
type Scope = { connectionString?: string; pool?: pg.Pool; database?: Database };
const scopes = new AsyncLocalStorage<Scope>();
let nodeDatabase: Database | undefined;

export function getDb(): Database {
  const scope = scopes.getStore();
  if (scope) {
    if (!scope.connectionString) throw new Error("База данных FedyaGPT пока не подключена.");
    if (!scope.database) {
      scope.pool = new pg.Pool({ connectionString: scope.connectionString, max: 4,
        connectionTimeoutMillis: 10000, idleTimeoutMillis: 5000 });
      scope.pool.on("error", () => console.error("[database] idle connection failed"));
      scope.database = drizzle(scope.pool, { schema });
    }
    return scope.database;
  }
  // Retain standalone Node/legacy development without a Netlify dependency.
  if (!nodeDatabase) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required outside Workers.");
    nodeDatabase = drizzle(new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 }), { schema });
  }
  return nodeDatabase;
}

// Workers sockets cannot be shared between requests. Keep the pool alive until
// the streaming response finishes: chat charges usage after generation.
export async function withRequestDatabase(
  connectionString: string | undefined,
  run: () => Promise<Response>,
  waitUntil: (task: Promise<unknown>) => void,
): Promise<Response> {
  const scope: Scope = { connectionString };
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (scope.pool) waitUntil(scope.pool.end().catch(() => console.error("[database] cleanup failed")));
  };
  return scopes.run(scope, async () => {
    try {
      const response = await run();
      if (!response.body) { close(); return response; }
      const reader = response.body.getReader();
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const next = await reader.read();
            if (next.done) { close(); controller.close(); }
            else controller.enqueue(next.value);
          } catch (error) { close(); controller.error(error); }
        },
        async cancel(reason) { try { await reader.cancel(reason); } finally { close(); } },
      });
      return new Response(body, response);
    } catch (error) { close(); throw error; }
  });
}
