import type { Hono, MiddlewareHandler } from "hono";
import type { MuseAppEnv } from "./context.js";

export function createNoStoreMiddleware(): MiddlewareHandler<MuseAppEnv> {
  return async (c, next) => {
    c.header("Cache-Control", "no-store");
    try {
      await next();
    } finally {
      c.header("Cache-Control", "no-store");
    }
  };
}

export function registerNoStorePaths(
  app: Hono<MuseAppEnv>,
  paths: readonly string[],
): void {
  const middleware = createNoStoreMiddleware();
  for (const routePath of paths) {
    app.use(routePath, middleware);
  }
}
