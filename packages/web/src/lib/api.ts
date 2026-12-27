import { authApi } from "./api/auth";
import { chatApi } from "./api/chat";
import { connectorsApi } from "./api/connectors";
import { memoryApi } from "./api/memory";
import { proactiveApi } from "./api/proactive";
import { sentinelApi } from "./api/sentinel";
import { settingsApi } from "./api/settings";
import { workspaceApi } from "./api/workspace";

export { ApiError } from "./api/http";

export const api = {
  ...authApi,
  ...proactiveApi,
  ...workspaceApi,
  ...chatApi,
  ...memoryApi,
  ...settingsApi,
  ...connectorsApi,
  ...sentinelApi,
};
