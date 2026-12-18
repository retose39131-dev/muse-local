import type { AssistantAvatarDto, AssistantAvatarPreset } from "@muse/shared";
import { cn } from "../lib/utils";

const PRESET_THEMES: Record<
  AssistantAvatarPreset,
  { shell: string; inner: string; blush: string; accent: string }
> = {
  phoenix: {
    shell: "#f6e7cf",
    inner: "#fbe6d4",
    blush: "#f4a9a1",
    accent: "#d9b48f",
  },
  aurora: {
    shell: "#dceefb",
    inner: "#e8f4ff",
    blush: "#a9c7ee",
    accent: "#b5c8e8",
  },
  ember: {
    shell: "#f7dccb",
    inner: "#fbe4d5",
    blush: "#ee9e88",
    accent: "#d9a07e",
  },
  orbit: {
    shell: "#e6e0f8",
    inner: "#efeafd",
    blush: "#b9a9e8",
    accent: "#b8ace0",
  },
};

function PresetAvatar({ preset }: { preset: AssistantAvatarPreset }) {
  const colors = PRESET_THEMES[preset] ?? PRESET_THEMES.phoenix;
  return (
    <svg
      viewBox="0 0 96 96"
      role="img"
      aria-label={preset}
      className="h-full w-full"
    >
      <rect width="96" height="96" rx="48" fill={colors.shell} />
      <path
        d="M18 50c0-19 13-34 30-34s30 15 30 34v9c0 13-10 22-22 22H40c-12 0-22-9-22-22z"
        fill={colors.inner}
      />
      <path
        d="M25 59c0-14 10-24 23-24s23 10 23 24v4c0 7-5 12-12 12H37c-7 0-12-5-12-12z"
        fill={colors.accent}
        opacity="0.55"
      />
      <ellipse cx="36" cy="55" rx="3" ry="3.6" fill="#2a2522" />
      <ellipse cx="60" cy="55" rx="3" ry="3.6" fill="#2a2522" />
      <circle cx="37" cy="54" r="1" fill="#ffffff" />
      <circle cx="61" cy="54" r="1" fill="#ffffff" />
      <ellipse cx="30" cy="61" rx="4.5" ry="2.6" fill={colors.blush} opacity="0.55" />
      <ellipse cx="66" cy="61" rx="4.5" ry="2.6" fill={colors.blush} opacity="0.55" />
      <path
        d="M43 63c2.6 3 7.4 3 10 0"
        fill="none"
        stroke="#6b4b3a"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M30 86c4-3 10-4 18-4s14 1 18 4"
        fill="none"
        stroke={colors.accent}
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
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#f7f7f8] ring-1 ring-black/5",
        className,
      )}
    >
      {avatar?.kind === "custom" && avatar.url ? (
        <img
          src={avatar.url}
          alt="Assistant avatar"
          className="h-full w-full object-cover"
        />
      ) : (
        <PresetAvatar preset={avatar?.preset ?? "phoenix"} />
      )}
    </span>
  );
}
