import type { AssistantAvatarDto, AssistantAvatarPreset } from "@muse/shared";
import { cn } from "../lib/utils";

function PresetAvatar({ preset }: { preset: AssistantAvatarPreset }) {
  return (
    <svg
      viewBox="0 0 96 96"
      role="img"
      aria-label={preset}
      className={cn("avatar-preset size-full", `avatar-preset-${preset}`)}
    >
      <rect width="96" height="96" rx="48" fill="var(--avatar-shell)" />
      <path
        d="M18 50c0-19 13-34 30-34s30 15 30 34v9c0 13-10 22-22 22H40c-12 0-22-9-22-22z"
        fill="var(--avatar-inner)"
      />
      <path
        d="M25 59c0-14 10-24 23-24s23 10 23 24v4c0 7-5 12-12 12H37c-7 0-12-5-12-12z"
        fill="var(--avatar-accent)"
        opacity="0.55"
      />
      <ellipse cx="36" cy="55" rx="3" ry="3.6" fill="var(--avatar-eye)" />
      <ellipse cx="60" cy="55" rx="3" ry="3.6" fill="var(--avatar-eye)" />
      <circle cx="37" cy="54" r="1" fill="var(--avatar-highlight)" />
      <circle cx="61" cy="54" r="1" fill="var(--avatar-highlight)" />
      <ellipse cx="30" cy="61" rx="4.5" ry="2.6" fill="var(--avatar-blush)" opacity="0.55" />
      <ellipse cx="66" cy="61" rx="4.5" ry="2.6" fill="var(--avatar-blush)" opacity="0.55" />
      <path
        d="M43 63c2.6 3 7.4 3 10 0"
        fill="none"
        stroke="var(--avatar-stroke)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M30 86c4-3 10-4 18-4s14 1 18 4"
        fill="none"
        stroke="var(--avatar-accent)"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.5"
      />
    </svg>
  );
}

export function AssistantAvatar({
  avatar,
  className,
}: {
  avatar: AssistantAvatarDto | null | undefined;
  className?: string;
}) {
  return (
    <span
      data-testid="assistant-avatar"
      data-avatar-kind={avatar?.kind ?? "preset"}
      data-avatar-preset={avatar?.kind === "preset" ? (avatar.preset ?? "phoenix") : ""}
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-fill-secondary ring-1 ring-fill-divider",
        className,
      )}
    >
      {avatar?.kind === "custom" && avatar.url ? (
        <img
          src={avatar.url}
          alt="Assistant avatar"
          className="size-full object-cover"
        />
      ) : (
        <PresetAvatar preset={avatar?.preset ?? "phoenix"} />
      )}
    </span>
  );
}
