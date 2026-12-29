import type { Hono } from "hono";
import {
  DATA_RESET_CONFIRMATIONS,
  dataResetRequestSchema,
  type DataExportResponse,
  type DataResetResponse,
} from "@muse/shared";
import type { AuthService } from "../../auth/service.js";
import type { DataControlsService } from "../../data-controls/service.js";
import {
  apiError,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface DataControlsRouteDeps {
  auth: AuthService;
  dataControls: DataControlsService;
}

export function registerDataControlsRoutes(
  app: Hono<MuseAppEnv>,
  deps: DataControlsRouteDeps,
): void {
  const { auth, dataControls } = deps;
  registerNoStorePaths(app, ["/api/data/*"]);
  app.get("/api/data/export", async (c) => {
    const owner = c.get("owner");
    const body: DataExportResponse = await dataControls.buildExport(
      auth.toProfile(owner),
    );
    c.header("Cache-Control", "no-store");
    c.header(
      "Content-Disposition",
      'attachment; filename="muse-export.json"',
    );
    return c.json(body, 200, {
      "Content-Type": "application/json; charset=utf-8",
    });
  });

  app.post("/api/data/reset", async (c) => {
    const parsed = await readValidatedBody(c, dataResetRequestSchema);
    if (!parsed.ok) return parsed.response;
    if (
      !(DATA_RESET_CONFIRMATIONS as readonly string[]).includes(
        parsed.data.confirmation,
      )
    ) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        `Type ${DATA_RESET_CONFIRMATIONS.join(" or ")} to confirm resetting Muse`,
      );
    }
    const body: DataResetResponse = await dataControls.resetAll();
    return c.json(body, 200);
  });
}
