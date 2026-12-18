import type { LucideIcon } from "lucide-react";
import {
  Brain,
  Clock,
  FileText,
  Gauge,
  Library,
  Plug,
  Settings,
  ShieldCheck,
} from "lucide-react";

export type WorkspaceViewId =
  | "library"
  | "routines"
  | "connectors"
  | "memory"
  | "sentinel"
  | "usage"
  | "settings";

export type ViewId = "main" | "feed" | "ideas" | "goals" | WorkspaceViewId;

export interface WorkspaceFeature {
  title: string;
  description: string;
}

export interface WorkspaceViewMeta {
  title: string;
  subtitle: string;
  description: string;
  icon: LucideIcon;
  features: WorkspaceFeature[];
}

export const WORKSPACE_NAV: Array<{
  id: WorkspaceViewId;
  label: string;
  icon: LucideIcon;
}> = [
  { id: "library", label: "Library", icon: Library },
  { id: "routines", label: "Routines", icon: Clock },
  { id: "connectors", label: "Connectors", icon: Plug },
  { id: "memory", label: "Memory", icon: Brain },
  { id: "sentinel", label: "Sentinel", icon: ShieldCheck },
  { id: "usage", label: "Usage", icon: Gauge },
  { id: "settings", label: "Settings", icon: Settings },
];

export const WORKSPACE_VIEW_META: Record<WorkspaceViewId, WorkspaceViewMeta> = {
  library: {
    title: "Library",
    subtitle: "Artifacts and deliverables",
    description:
      "Every document, spreadsheet, PDF, screenshot and structured result published by a Run is collected here with full provenance.",
    icon: Library,
    features: [
      {
        title: "In-place previews",
        description: "Read Markdown, images, PDFs, CSV tables and code without leaving the browser.",
      },
      {
        title: "Thread and Run provenance",
        description: "Each Artifact keeps its source Thread, Run and creation metadata.",
      },
      {
        title: "One-click download",
        description: "Take any deliverable from the Sandbox workspace to your own device.",
      },
    ],
  },
  routines: {
    title: "Routines",
    subtitle: "Scheduled and event-driven automation",
    description:
      "Recurring automations that wake the agent on a schedule or condition, create a Run, and report back into a Thread.",
    icon: Clock,
    features: [
      {
        title: "Cron and condition triggers",
        description: "Run morning inbox briefings, weekly price checks or follow-up reminders.",
      },
      {
        title: "Traceable background Runs",
        description: "Every trigger produces an independent Run with a full step history.",
      },
      {
        title: "Failure guardrails",
        description: "Repeated failures or budget ceilings pause the Routine and alert the Owner.",
      },
    ],
  },
  connectors: {
    title: "Connectors",
    subtitle: "Google Workspace and MCP services",
    description:
      "Bring your own Google OAuth client and MCP servers under one policy boundary. Read and write capabilities stay separately governed.",
    icon: Plug,
    features: [
      {
        title: "Google Workspace",
        description: "Gmail and Calendar with separate read/write policies and Vault-held tokens.",
      },
      {
        title: "Remote and local MCP",
        description: "Connect HTTP/SSE servers or Control Plane-hosted stdio MCP processes.",
      },
      {
        title: "Tool-level policy matrix",
        description: "Override discovered MCP tools as Allow, Ask or Deny individually.",
      },
    ],
  },
  memory: {
    title: "Memory",
    subtitle: "Personal context shared across every Thread",
    description:
      "Structured preferences, facts, contacts, goals and behavior rules that Muse carries across Main Chat and every Side Chat.",
    icon: Brain,
    features: [
      {
        title: "Full Owner control",
        description: "Search, edit, pin or permanently forget any memory entry.",
      },
      {
        title: "Automatic distillation",
        description: "Background extraction merges new facts with existing memories and removes duplicates.",
      },
      {
        title: "Portable backup",
        description: "Export the whole memory library as Markdown or restore it on another host.",
      },
    ],
  },
  sentinel: {
    title: "Sentinel",
    subtitle: "Policy, approvals and outbound audit",
    description:
      "The security authority outside the Sandbox. Every outbound request, Connector action and model call is inspected and recorded here.",
    icon: ShieldCheck,
    features: [
      {
        title: "Layered Policy rules",
        description: "Default Allow, Deny and Ask rules by domain, method, path or Connector action.",
      },
      {
        title: "Stand-in Token replacement",
        description: "Real Vault credentials are injected only outside the Sandbox boundary.",
      },
      {
        title: "Immutable audit stream",
        description: "Trace decisions, request parameters and Owner approval outcomes over time.",
      },
    ],
  },
  usage: {
    title: "Usage",
    subtitle: "Token consumption and budget guardrails",
    description:
      "Transparent accounting for every cloud model call, aggregated by model, day, Thread and Routine.",
    icon: Gauge,
    features: [
      {
        title: "Cost breakdowns",
        description: "See input and output tokens with estimated cost per role and model.",
      },
      {
        title: "Per-Run ceilings",
        description: "Cap step count and spend for any single Run before it starts.",
      },
      {
        title: "Daily and monthly hard stop",
        description: "Aggregate budget ceilings halt execution instead of surprising you with a bill.",
      },
    ],
  },
  settings: {
    title: "Settings",
    subtitle: "Models, budgets, notifications and Sandbox",
    description:
      "Everything that shapes how this self-hosted instance behaves, from cloud model routing to notification channels and Sandbox reset.",
    icon: Settings,
    features: [
      {
        title: "Model routing by role",
        description: "Choose distinct models for reasoning, browser vision and background memory work.",
      },
      {
        title: "Encrypted provider keys",
        description: "Provider credentials live in the Vault and never enter the Sandbox.",
      },
      {
        title: "Notifications and reset",
        description: "Configure Web Push, generic webhooks and clean Sandbox workspace resets.",
      },
    ],
  },
};

export function viewHeading(view: ViewId): {
  title: string;
  subtitle: string;
} {
  if (view === "main") {
    return { title: "Main Chat", subtitle: "Continuous thread with Muse" };
  }
  if (view === "feed") return { title: "Feed", subtitle: "Scheduled briefings" };
  if (view === "ideas") return { title: "Ideas", subtitle: "Things Muse can do for you" };
  if (view === "goals") return { title: "Goals", subtitle: "Tracking and long-term goals" };
  const meta = WORKSPACE_VIEW_META[view];
  return { title: meta.title, subtitle: meta.subtitle };
}

export const DOC_ICON = FileText;
