import type {
  AssistantStatus,
  AssistantStatusResponse,
  RoutineDto,
  SystemOverviewResponse,
} from "@muse/shared";
import type { Translate } from "../lib/i18n";

export function upsertRoutineItem(
  current: readonly RoutineDto[],
  routine: RoutineDto,
): RoutineDto[] {
  return current.some((item) => item.id === routine.id)
    ? current.map((item) => (item.id === routine.id ? routine : item))
    : [routine, ...current];
}

export function prependUniqueRoutine(
  current: readonly RoutineDto[],
  routine: RoutineDto,
): RoutineDto[] {
  return [routine, ...current.filter((item) => item.id !== routine.id)];
}

export function resolveAssistantStatusKind(
  status: AssistantStatusResponse | null,
): AssistantStatus {
  return status?.status ?? "connected";
}

export function formatAssistantStatusLabel(
  t: Translate,
  status: AssistantStatusResponse | null,
  liveStatusPhrase?: string | null,
): string {
  if (liveStatusPhrase) return liveStatusPhrase;
  const kind = resolveAssistantStatusKind(status);
  if (kind === "working") return t("Working");
  if (kind === "warming") return t("Warming up");
  return t("Connected");
}

export function assistantStatusDotClass(kind: AssistantStatus): string {
  if (kind === "connected") return "bg-text-success";
  if (kind === "warming") return "bg-text-warning";
  return "bg-accent";
}

export function deriveSandboxOnlineStatus(
  t: Translate,
  overview: SystemOverviewResponse | null,
): { label: string; dot: string } {
  if (overview?.sandbox.status === "online") {
    return { label: t("Sandbox online"), dot: "bg-text-success" };
  }
  if (overview?.sandbox.status === "unreachable") {
    return { label: t("Sandbox unreachable"), dot: "bg-text-warning" };
  }
  return { label: t("Sandbox not connected"), dot: "bg-text-tertiary" };
}
