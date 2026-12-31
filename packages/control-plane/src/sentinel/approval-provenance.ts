import { eq } from "drizzle-orm";
import {
  APPROVAL_SOURCE_KINDS,
  EVENT_HOOK_FETCH_TOOL_NAME,
  EVENT_HOOK_POLICY_DOMAIN,
  type ApprovalProvenance,
  type ApprovalSourceKind,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { eventHooks, routines, runs } from "../db/schema.js";
import type { ApprovalRow } from "./approval-copy.js";
import type { SentinelAction } from "./policy.js";

export interface ApprovalProvenanceInput {
  policyDomain?: string | null;
  sourceKind?: ApprovalSourceKind | null;
  sourceId?: string | null;
  sourceName?: string | null;
}

export interface ResolvedApprovalProvenance {
  policyDomain: string | null;
  sourceKind: ApprovalSourceKind | null;
  sourceId: string | null;
  sourceName: string | null;
}

export function normalizeApprovalSourceKind(
  value: string | null | undefined,
): ApprovalSourceKind | null {
  if (!value) return null;
  return (APPROVAL_SOURCE_KINDS as readonly string[]).includes(value)
    ? (value as ApprovalSourceKind)
    : null;
}

function readStringParam(
  params: Record<string, unknown>,
  key: string,
): string | null {
  const value = params[key];
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

export function resolvePolicyDomain(
  row: Pick<ApprovalRow, "actionKind" | "target" | "toolName" | "policyDomain">,
  params: Record<string, unknown>,
  actionClient?: string | null,
): string {
  if (row.policyDomain?.trim()) return row.policyDomain.trim();
  const explicit = readStringParam(params, "policyDomain");
  if (explicit) return explicit;
  const toolName = row.toolName.toLowerCase();
  const target = row.target.toLowerCase();
  const operation = readStringParam(params, "operation")?.toLowerCase();
  if (
    toolName === EVENT_HOOK_FETCH_TOOL_NAME ||
    toolName === "event_hook_check" ||
    operation === "event_hook"
  ) {
    return EVENT_HOOK_POLICY_DOMAIN;
  }
  if (row.actionKind === "http") {
    const client =
      actionClient?.trim().toLowerCase() ??
      readStringParam(params, "client")?.toLowerCase();
    if (client === "hook") return EVENT_HOOK_POLICY_DOMAIN;
    if (client === "browser") return "browser.network";
    if (operation === "web_fetch" || operation === "web_search") {
      return "tool.web";
    }
    return "network.http";
  }
  if (row.actionKind === "connector") {
    return `connector.${target || "external"}`;
  }
  if (target === "system_file" || toolName === "update_system_file") {
    return "tool.system_file";
  }
  if (target === "browser" || toolName.startsWith("browser_")) {
    return "tool.browser";
  }
  if (toolName.includes("shell") || toolName.includes("run_command")) {
    return "tool.shell";
  }
  return `tool.${target || toolName || "builtin"}`;
}

export function projectApprovalProvenance(
  row: Pick<
    ApprovalRow,
    | "actionKind"
    | "target"
    | "toolName"
    | "policyDomain"
    | "sourceKind"
    | "sourceId"
    | "sourceName"
  >,
  params: Record<string, unknown>,
): Required<ApprovalProvenance> {
  return {
    policyDomain: resolvePolicyDomain(row, params),
    sourceKind: normalizeApprovalSourceKind(row.sourceKind),
    sourceId: row.sourceId ?? null,
    sourceName: row.sourceName ?? null,
  };
}

export function resolveApprovalProvenanceForCreate(
  db: MuseDatabase,
  input: {
    runId: string | null;
    toolName: string;
    action: SentinelAction;
    policyDomain?: string | null;
    sourceKind?: ApprovalSourceKind | null;
    sourceId?: string | null;
    sourceName?: string | null;
  },
): ResolvedApprovalProvenance {
  const params = input.action.params ?? {};
  const policyDomain =
    input.policyDomain?.trim() ||
    resolvePolicyDomain(
      {
        actionKind: input.action.kind,
        target: input.action.target,
        toolName: input.toolName,
        policyDomain: null,
      },
      params,
      input.action.client,
    );

  let sourceKind = normalizeApprovalSourceKind(input.sourceKind);
  let sourceId = input.sourceId?.trim() || null;
  let sourceName = input.sourceName?.trim() || null;

  if (!sourceKind && readStringParam(params, "eventHookId")) {
    sourceKind = "event_hook";
    sourceId = readStringParam(params, "eventHookId");
    sourceName =
      readStringParam(params, "eventHookName") ??
      (sourceId ? formatEventHookSourceName(sourceId) : null);
  }

  if (!sourceKind && input.runId) {
    const run = db
      .select({
        runKind: runs.runKind,
        routineId: runs.routineId,
        eventHookId: runs.eventHookId,
        title: runs.title,
      })
      .from(runs)
      .where(eq(runs.id, input.runId))
      .get();
    if (run) {
      if (run.eventHookId) {
        const hook = db
          .select({ name: eventHooks.name })
          .from(eventHooks)
          .where(eq(eventHooks.id, run.eventHookId))
          .get();
        sourceKind = "event_hook";
        sourceId = run.eventHookId;
        sourceName = hook?.name
          ? formatEventHookSourceName(hook.name)
          : run.title || run.eventHookId;
      } else if (run.routineId) {
        const routine = db
          .select({ name: routines.name })
          .from(routines)
          .where(eq(routines.id, run.routineId))
          .get();
        sourceKind = "routine";
        sourceId = run.routineId;
        sourceName = routine?.name ?? (run.title || run.routineId);
      } else if (run.runKind === "heartbeat") {
        sourceKind = "heartbeat";
        sourceName = "Heartbeat";
      } else {
        sourceKind = "chat";
      }
    }
  }

  return { policyDomain, sourceKind, sourceId, sourceName };
}

export function formatEventHookSourceName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "Event Hook";
  return /^event\s+hook\s*:/i.test(trimmed) ? trimmed : `Event Hook: ${trimmed}`;
}
