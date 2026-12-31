import { randomUUID } from "node:crypto";
import { formatSentinelReason } from "@muse/shared";
import {
  detectPromptInjection,
  isUntrustedOutputTool,
} from "../sentinel/prompt-injection.js";
import { classifyTaintSource, type RunTaintSource } from "../sentinel/taint.js";
import {
  MAX_SPACE_ACTION_EMITTED_EVENTS,
  MAX_SPACE_ACTION_EVENT_BYTES,
  MAX_SPACE_ACTION_INFERENCE_CALLS,
  MAX_SPACE_ACTION_TOTAL_EVENTS_BYTES,
  SpaceActionExecutionError,
  type RunSpaceActionOptions,
  type SpaceActionInferenceOptions,
  type SpaceEmittedEvent,
} from "./space-action-contract.js";
import { runSpaceInference } from "./space-action-inference.js";
import { isAllowedSpaceTool, isRecord } from "./space-action-utils.js";

export interface SpaceRpcInvocationState {
  stateMutated: boolean;
  latestState?: Record<string, unknown>;
  latestStateUpdatedAt?: string | null;
  emittedEvents: SpaceEmittedEvent[];
  emittedEventsBytes: number;
  inferenceCount: number;
  taintSources: Set<RunTaintSource>;
}

export async function dispatchSpaceRpc(input: {
  id: number;
  method: string;
  args: Record<string, unknown>;
  options: RunSpaceActionOptions;
  state: SpaceRpcInvocationState;
  signal: AbortSignal;
}): Promise<unknown> {
  const { id, method, args, options, state, signal } = input;
  const artifactId = options.artifact.id;

  switch (method) {
    case "db.query":
      return await options.spaceDb.queryAsync(
        artifactId,
        String(args.sql ?? ""),
        args.params,
      );
    case "db.get":
      return await options.spaceDb.getAsync(
        artifactId,
        String(args.sql ?? ""),
        args.params,
      );
    case "db.run":
      return await options.spaceDb.runAsync(
        artifactId,
        String(args.sql ?? ""),
        args.params,
      );
    case "db.exec":
      await options.spaceDb.execAsync(artifactId, String(args.sql ?? ""));
      return { ok: true };
    case "state.get":
      return (await options.spaceStates.read(artifactId)).state;
    case "state.set": {
      if (!isRecord(args.state)) {
        throw new SpaceActionExecutionError(
          "INVALID_SPACE_STATE",
          "INVALID_SPACE_STATE: ctx.state.set requires a plain JSON object",
        );
      }
      const written = await options.spaceStates.write(artifactId, args.state);
      state.stateMutated = true;
      state.latestState = written.state;
      state.latestStateUpdatedAt = written.updatedAt;
      return written.state;
    }
    case "state.patch": {
      if (!isRecord(args.patch)) {
        throw new SpaceActionExecutionError(
          "INVALID_SPACE_STATE",
          "INVALID_SPACE_STATE: ctx.state.patch requires a plain JSON object",
        );
      }
      const written = await options.spaceStates.patch(artifactId, args.patch);
      state.stateMutated = true;
      state.latestState = written.state;
      state.latestStateUpdatedAt = written.updatedAt;
      return written.state;
    }
    case "emit": {
      const eventName = typeof args.event === "string" ? args.event.trim() : "";
      if (!eventName || eventName.length > 120) {
        throw new SpaceActionExecutionError(
          "INVALID_EMIT_EVENT",
          "INVALID_EMIT_EVENT: event name must be a non-empty string (<= 120 chars)",
        );
      }
      if (state.emittedEvents.length >= MAX_SPACE_ACTION_EMITTED_EVENTS) {
        throw new SpaceActionExecutionError(
          "SPACE_EMIT_LIMIT_EXCEEDED",
          `SPACE_EMIT_LIMIT_EXCEEDED: Space action exceeded maximum of ${MAX_SPACE_ACTION_EMITTED_EVENTS} emitted events`,
        );
      }
      const entry: SpaceEmittedEvent = {
        event: eventName,
        payload: args.payload ?? null,
      };
      const eventBytes = Buffer.byteLength(JSON.stringify(entry), "utf8");
      if (
        eventBytes > MAX_SPACE_ACTION_EVENT_BYTES ||
        state.emittedEventsBytes + eventBytes > MAX_SPACE_ACTION_TOTAL_EVENTS_BYTES
      ) {
        throw new SpaceActionExecutionError(
          "SPACE_EMIT_PAYLOAD_TOO_LARGE",
          `SPACE_EMIT_PAYLOAD_TOO_LARGE: Emitted event payload exceeds size limits (${MAX_SPACE_ACTION_EVENT_BYTES}B/event, ${MAX_SPACE_ACTION_TOTAL_EVENTS_BYTES}B/invocation)`,
        );
      }
      state.emittedEventsBytes += eventBytes;
      state.emittedEvents.push(entry);
      return { ok: true };
    }
    case "tool": {
      const toolName = typeof args.name === "string" ? args.name.trim() : "";
      const rawParams = args.params === undefined ? {} : args.params;
      if (!toolName) {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          "SPACE_TOOL_DENIED: Tool name is required",
        );
      }
      if (!isAllowedSpaceTool(toolName, options.extraAllowedTools)) {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          `SPACE_TOOL_DENIED: Tool "${toolName}" is not permitted inside Space actions`,
        );
      }
      if (!options.sentinel || !options.tools) {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          "SPACE_TOOL_DENIED: Tool execution is unavailable without Sentinel authorization",
        );
      }
      const tool = options.tools.get(toolName);
      if (!tool) {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          `SPACE_TOOL_DENIED: Unknown tool "${toolName}"`,
        );
      }
      const validation = options.tools.validate(toolName, rawParams);
      if (!validation.ok) {
        const reason =
          validation.issues[0]?.message ?? "Invalid tool parameters";
        throw new SpaceActionExecutionError(
          "INVALID_TOOL_PARAMS",
          `INVALID_TOOL_PARAMS: ${reason}`,
        );
      }
      const action = tool.buildAction(validation.data);
      const decision = options.sentinel.evaluate(action, {
        runId: options.runId ?? null,
        runTainted: state.taintSources.size > 0,
        runTaintSources: [...state.taintSources],
      });
      options.sentinel.audit.append(action, decision, {
        threadId: options.threadId ?? null,
        runId: options.runId ?? null,
        toolCallId: `space_rpc_${id}`,
        toolName,
      });
      if (decision.effect !== "allow") {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          `SPACE_TOOL_DENIED: Tool "${toolName}" denied by Sentinel (${decision.effect}: ${decision.reason})`,
        );
      }
      const toolResult = await tool.execute(validation.data, {
        runId: options.runId ?? `space_action_${randomUUID()}`,
        threadId: options.threadId ?? "main",
        toolCallId: `space_rpc_${id}`,
        signal,
      });

      const taintSource = classifyTaintSource(action);
      if (taintSource) {
        state.taintSources.add(taintSource);
        if (options.runId) {
          options.sentinel.markRunTainted(options.runId, taintSource);
        }
      }

      if (isUntrustedOutputTool(toolName)) {
        let serializedOutput = "";
        try {
          serializedOutput =
            typeof toolResult === "string"
              ? toolResult
              : JSON.stringify(toolResult ?? null);
        } catch {
          serializedOutput = String(toolResult);
        }
        const detection = detectPromptInjection(serializedOutput);
        if (detection.detected) {
          state.taintSources.add("prompt_injection_detected");
          if (options.runId) {
            options.sentinel.markRunTainted(
              options.runId,
              "prompt_injection_detected",
            );
          }
          const categories = detection.categories.join(",");
          const reasonParams = { source: toolName, categories };
          options.sentinel.audit.append(
            action,
            {
              effect: "ask",
              source: "security",
              policyId: null,
              policyName: null,
              reason: formatSentinelReason("prompt_injection_detected", reasonParams),
              reasonCode: "prompt_injection_detected",
              reasonParams,
            },
            {
              threadId: options.threadId ?? null,
              runId: options.runId ?? null,
              toolCallId: `space_rpc_${id}`,
              toolName,
              approvalId: null,
            },
          );
        }
      }

      return toolResult;
    }
    case "inference": {
      state.inferenceCount += 1;
      if (state.inferenceCount > MAX_SPACE_ACTION_INFERENCE_CALLS) {
        throw new SpaceActionExecutionError(
          "SPACE_INFERENCE_LIMIT_EXCEEDED",
          `SPACE_INFERENCE_LIMIT_EXCEEDED: Space action exceeded maximum of ${MAX_SPACE_ACTION_INFERENCE_CALLS} inference calls`,
        );
      }
      const prompt = typeof args.prompt === "string" ? args.prompt : "";
      const rawOpts = isRecord(args.opts) ? args.opts : undefined;
      const infOpts: SpaceActionInferenceOptions | undefined = rawOpts
        ? {
            ...(typeof rawOpts.system === "string"
              ? { system: rawOpts.system }
              : {}),
            ...(typeof rawOpts.maxTokens === "number" &&
            Number.isFinite(rawOpts.maxTokens)
              ? { maxTokens: rawOpts.maxTokens }
              : {}),
          }
        : undefined;
      return await runSpaceInference({
        prompt,
        opts: infOpts,
        llmGateway: options.llmGateway,
        models: options.models,
        usage: options.usage,
        threadId: options.threadId ?? null,
        runId: options.runId ?? null,
        signal,
      });
    }
    default:
      throw new SpaceActionExecutionError(
        "UNKNOWN_RPC_METHOD",
        `UNKNOWN_RPC_METHOD: Unsupported RPC method "${method}"`,
      );
  }
}
