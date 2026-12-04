import handler from "vinext/server/fetch-handler";
import { withRequestDatabase } from "../db";

export default {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    return withRequestDatabase(
      env.HYPERDRIVE?.connectionString || env.DATABASE_URL,
      () => handler.fetch(request, env, ctx),
      task => ctx.waitUntil(task),
    );
  },
};
