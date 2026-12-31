import type { Hono } from "hono";
import { z } from "zod";
import {
  API_ACCESS_REQUEST_STATUSES,
  apiAccessFulfillRequestSchema,
  apiAccessRejectRequestSchema,
  apiAccessRequestCreateSchema,
  type ApiAccessFulfillResponse,
  type ApiAccessRequestListResponse,
  type ApiAccessRequestResponse,
  type ApiAccessRequestStatus,
} from "@muse/shared";
import type { ApiAccessService } from "../../credentials/api-access-service.js";
import {
  apiError,
  readOptionalValidatedBody,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface ApiAccessRouteDeps {
  apiAccess: ApiAccessService;
}

const createRequestBodySchema = apiAccessRequestCreateSchema.extend({
  threadId: z.string().trim().min(1).max(200).nullable().optional(),
  runId: z.string().trim().min(1).max(200).nullable().optional(),
});

function isValidStatus(value: string): value is ApiAccessRequestStatus {
  return (API_ACCESS_REQUEST_STATUSES as readonly string[]).includes(value);
}

export function registerApiAccessRoutes(
  app: Hono<MuseAppEnv>,
  deps: ApiAccessRouteDeps,
): void {
  const { apiAccess } = deps;

  registerNoStorePaths(app, [
    "/api/credentials/api-access-requests",
    "/api/credentials/api-access-requests/*",
  ]);

  app.get("/api/credentials/api-access-requests", (c) => {
    const rawStatus = c.req.query("status")?.trim();
    if (rawStatus !== undefined && rawStatus !== "" && !isValidStatus(rawStatus)) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        `Invalid status filter: ${rawStatus}`,
      );
    }
    const body: ApiAccessRequestListResponse = {
      requests: apiAccess.list(
        rawStatus ? { status: rawStatus } : undefined,
      ),
    };
    return c.json(body, 200);
  });

  app.post("/api/credentials/api-access-requests", async (c) => {
    const parsed = await readValidatedBody(c, createRequestBodySchema);
    if (!parsed.ok) return parsed.response;
    const body: ApiAccessRequestResponse = {
      request: apiAccess.createRequest(parsed.data),
    };
    return c.json(body, 201);
  });

  app.get("/api/credentials/api-access-requests/:requestId", (c) => {
    const body: ApiAccessRequestResponse = {
      request: apiAccess.get(c.req.param("requestId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/credentials/api-access-requests/:requestId/fulfill", async (c) => {
    const parsed = await readValidatedBody(c, apiAccessFulfillRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: ApiAccessFulfillResponse = apiAccess.fulfill(
      c.req.param("requestId"),
      parsed.data,
    );
    return c.json(body, 200);
  });

  app.post("/api/credentials/api-access-requests/:requestId/reject", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      apiAccessRejectRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: ApiAccessRequestResponse = {
      request: apiAccess.reject(c.req.param("requestId"), parsed.data.reason),
    };
    return c.json(body, 200);
  });

  app.delete("/api/credentials/api-access-requests/:requestId", (c) => {
    const body: ApiAccessRequestResponse = {
      request: apiAccess.revoke(c.req.param("requestId")),
    };
    return c.json(body, 200);
  });
}
