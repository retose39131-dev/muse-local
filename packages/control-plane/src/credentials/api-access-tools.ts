import { z } from "zod";
import {
  API_ACCESS_REQUEST_STATUSES,
  apiAccessRequestCreateSchema,
} from "@muse/shared";
import {
  pickString,
  summaryFromResult,
  toolErrorMessage,
} from "../agent/tool-utils.js";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { ApiAccessService } from "./api-access-service.js";

export const API_ACCESS_TOOL_NAMES = {
  request: "credentials_request_api_access",
  list: "credentials_list_api_access_requests",
  check: "credentials_check_api_access",
} as const;

const listRequestsParamsSchema = z.object({
  status: z.enum(API_ACCESS_REQUEST_STATUSES).optional(),
});

const checkAccessParamsSchema = z.object({
  requestId: z.string().trim().min(1).max(200).optional(),
  id: z.string().trim().min(1).max(200).optional(),
});

function formatZodIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid arguments";
  const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
  return `${path}${issue.message}`;
}

export function createApiAccessAgentTools(
  service: ApiAccessService,
): AgentTool[] {
  const requestTool: AgentTool = {
    name: API_ACCESS_TOOL_NAMES.request,
    description:
      "Request host-bound API access from the Owner without ever asking for or handling plaintext secrets in chat. Creates a pending request in Settings -> Credentials; once the Owner fulfills it, call credentials_check_api_access to receive a safe Stand-in Token placeholder (muse_st_...) that SentinelProxy substitutes automatically on allowedHosts.",
    paramsSchema: apiAccessRequestCreateSchema,
    inputSchema: z.toJSONSchema(apiAccessRequestCreateSchema, {
      io: "input",
    }) as Record<string, unknown>,
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "credentials",
        method: API_ACCESS_TOOL_NAMES.request,
        access: "write",
        params,
      };
    },
    describeStep(params, result) {
      const name = pickString(params, ["serviceName"]);
      return summaryFromResult(
        result,
        name ? `申请 ${name} API 访问权限` : "申请外部 API 访问权限",
      );
    },
    async execute(params, context) {
      const parsed = apiAccessRequestCreateSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${formatZodIssue(parsed.error)}`,
        );
      }
      try {
        const request = service.createRequest({
          ...parsed.data,
          threadId: context.threadId,
          runId: context.runId,
        });
        return {
          request,
          summary: `已向主人提交「${request.serviceName}」API 访问申请（${request.id}），绑定域名：${request.allowedHosts.join(", ")}。请在「设置 → 凭证」填入密钥后继续。`,
        };
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };

  const listTool: AgentTool = {
    name: API_ACCESS_TOOL_NAMES.list,
    description:
      "List API access requests and their current status (pending, fulfilled, rejected, revoked). Never returns plaintext API secrets.",
    paramsSchema: listRequestsParamsSchema,
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "credentials",
        method: API_ACCESS_TOOL_NAMES.list,
        access: "read",
        params,
      };
    },
    describeStep(params, result) {
      const status = pickString(params, ["status"]);
      return summaryFromResult(
        result,
        status ? `查看 API 访问申请列表（${status}）` : "查看 API 访问申请列表",
      );
    },
    async execute(params) {
      const parsed = listRequestsParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${formatZodIssue(parsed.error)}`,
        );
      }
      try {
        const requests = service.list(
          parsed.data.status !== undefined
            ? { status: parsed.data.status }
            : undefined,
        );
        return {
          requests,
          count: requests.length,
          summary: `找到 ${requests.length} 条 API 访问申请`,
        };
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };

  const checkTool: AgentTool = {
    name: API_ACCESS_TOOL_NAMES.check,
    description:
      "Check whether an Owner-approved API access request is ready and retrieve ONLY its safe proxy Stand-in Token placeholder (muse_st_...) plus header usage instructions. Never returns the real API secret.",
    paramsSchema: checkAccessParamsSchema,
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "credentials",
        method: API_ACCESS_TOOL_NAMES.check,
        access: "read",
        params,
      };
    },
    describeStep(params) {
      const id = pickString(params, ["requestId", "id"]);
      return id ? `检查 API 访问凭证状态（${id}）` : "检查 API 访问凭证状态";
    },
    async execute(params) {
      const parsed = checkAccessParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${formatZodIssue(parsed.error)}`,
        );
      }
      const requestId = parsed.data.requestId ?? parsed.data.id;
      if (!requestId) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: requestId is required",
        );
      }
      try {
        return service.checkAccess(requestId);
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };

  return [requestTool, listTool, checkTool];
}
