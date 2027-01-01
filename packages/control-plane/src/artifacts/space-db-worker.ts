import { parentPort } from "node:worker_threads";
import {
  executeSpaceDbWorkerRequest,
  mapSqliteError,
  type SpaceDbWorkerRequest,
  type SpaceDbWorkerResponse,
} from "./space-db-worker-ops.js";

export type {
  SpaceDbWorkerRequest,
  SpaceDbWorkerResponse,
} from "./space-db-worker-ops.js";

if (parentPort) {
  const port = parentPort;
  port.on("message", (req: SpaceDbWorkerRequest) => {
    try {
      const result = executeSpaceDbWorkerRequest(req);
      const response: SpaceDbWorkerResponse = { id: req.id, ok: true, result };
      port.postMessage(response);
    } catch (error) {
      const response: SpaceDbWorkerResponse = {
        id: req.id,
        ok: false,
        error: mapSqliteError(error, req.maxDbBytes),
      };
      port.postMessage(response);
    }
  });
}
