import { z } from "zod";
import type { AgentTool } from "../src/agent/tools.js";
import type { LlmStreamEvent, LlmStreamRequest } from "../src/llm/gateway.js";
import type { SentinelAction } from "../src/sentinel/policy.js";

export interface FakeClock {
  clock: () => Date;
  nowMs: () => number;
  advance: (ms: number) => void;
  set: (isoOrMs: string | number) => void;
}

export function createFakeClock(start: string | number): FakeClock {
  let current =
    typeof start === "number" ? start : Date.parse(start);
  return {
    clock: () => new Date(current),
    nowMs: () => current,
    advance: (ms: number) => {
      current += ms;
    },
    set: (isoOrMs: string | number) => {
      current = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
    },
  };
}

export interface EmailToolRecorder {
  calls: Array<Record<string, unknown>>;
}

export function createGmailTool(recorder: EmailToolRecorder): AgentTool {
  return {
    name: "gmail_send_email",
    description: "Send an email through Gmail",
    paramsSchema: z.object({
      to: z.string().min(1),
      subject: z.string().min(1),
      body: z.string().min(1),
    }),
    buildAction(params): SentinelAction {
      return {
        kind: "connector",
        target: "gmail",
        method: "send_email",
        params,
      };
    },
    async execute(params) {
      recorder.calls.push(params);
      return { sent: true, to: params.to, subject: params.subject };
    },
  };
}

export function createHttpTool(
  recorder: { calls: Array<Record<string, unknown>> },
): AgentTool {
  return {
    name: "web_request",
    description: "Make an outbound HTTP request",
    paramsSchema: z.object({
      url: z.string().url(),
      method: z.string().min(1),
      body: z.string().optional(),
    }),
    buildAction(params): SentinelAction {
      const url = new URL(String(params.url));
      return {
        kind: "http",
        target: url.hostname,
        method: String(params.method),
        path: url.pathname,
        params,
      };
    },
    async execute(params) {
      recorder.calls.push(params);
      return { status: 200, url: params.url };
    },
  };
}

export function streamTextWithToolResult(
  text: string,
): (request: LlmStreamRequest) => AsyncIterable<LlmStreamEvent> {
  return async function* () {
    yield { type: "text-delta", text };
    yield {
      type: "done",
      usage: { inputTokens: 7, outputTokens: 3 },
      finishReason: "stop",
    };
  };
}
