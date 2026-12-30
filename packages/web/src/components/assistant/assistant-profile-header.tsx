import type { Dispatch, RefObject, SetStateAction } from "react";
import {
  Check,
  Pencil,
  Upload,
  Zap,
} from "lucide-react";
import {
  ASSISTANT_AVATAR_PRESETS,
  type ActivityDto,
  type AssistantProfileDto,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AssistantAvatar } from "../assistant-avatar";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export interface AssistantProfileHeaderProps {
  profile: AssistantProfileDto | null;
  runningActivity: ActivityDto | null;
  statusKind: string;
  statusLabel: string;
  sandboxOnline: { label: string; dot: string };
  editingProfile: boolean;
  setEditingProfile: Dispatch<SetStateAction<boolean>>;
  nameDraft: string;
  setNameDraft: Dispatch<SetStateAction<string>>;
  profileBusy: boolean;
  profileNotice: string | null;
  avatarInputRef: RefObject<HTMLInputElement | null>;
  handleNameSubmit: () => Promise<void> | void;
  handleAvatarFile: (file: File | undefined) => void;
  saveProfile: (patch: {
    avatarPreset: (typeof ASSISTANT_AVATAR_PRESETS)[number];
  }) => Promise<boolean> | void;
}

export function AssistantProfileHeader({
  profile,
  runningActivity,
  statusKind,
  statusLabel,
  sandboxOnline,
  editingProfile,
  setEditingProfile,
  nameDraft,
  setNameDraft,
  profileBusy,
  profileNotice,
  avatarInputRef,
  handleNameSubmit,
  handleAvatarFile,
  saveProfile,
}: AssistantProfileHeaderProps) {
  const { t } = useI18n();
  return (
    <>
      <span data-testid="security-status" className="sr-only">
        {t("Vault unlocked")} · {sandboxOnline.label}
      </span>
      <div
        data-testid="assistant-drawer-header"
        className="flex shrink-0 flex-col items-center px-4 pb-10 pt-[70px]"
      >
        <button
          type="button"
          data-testid="assistant-avatar-edit"
          aria-label={t("Edit profile")}
          onClick={() => setEditingProfile((value) => !value)}
          className="group relative block size-32 leading-none"
        >
          <AssistantAvatar
            avatar={profile?.avatar}
            className="size-32 shadow-elevation-1 ring-1 ring-fill-divider"
          />
          <span className="absolute bottom-0.5 right-0 inline-flex size-8 items-center justify-center rounded-full bg-fill-secondary text-text-primary shadow-elevation-1 ring-2 ring-bg-primary transition-transform duration-150 group-hover:scale-105">
            <Pencil className="size-3.5" strokeWidth={1.8} />
          </span>
        </button>
        <h2
          data-testid="assistant-name"
          className="mt-2.5 max-w-full truncate text-title-2-medium text-text-primary"
        >
          {profile?.name ?? "Phoenix"}
        </h2>
        {runningActivity ? (
          <p
            data-testid="assistant-live-task"
            data-status-phrase={runningActivity.statusPhrase ?? ""}
            className="mt-1 inline-flex max-w-full items-center gap-1.5 text-body-muse text-text-secondary"
          >
            <span className="size-2 shrink-0 animate-pulse-soft rounded-full bg-accent" />
            <span className="truncate">
              {runningActivity.statusPhrase ?? runningActivity.title}
            </span>
          </p>
        ) : (
          <p
            data-testid="assistant-status"
            data-status={statusKind}
            className="mt-1 inline-flex items-center gap-1.5 text-body-muse text-text-secondary"
          >
            {statusKind === "connected" ? (
              <span
                aria-hidden="true"
                className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-text-success text-primary-foreground"
              >
                <Zap className="size-2.5 fill-current" />
              </span>
            ) : statusKind === "working" ? (
              <span className="size-2 animate-pulse-soft rounded-full bg-accent" />
            ) : (
              <span className="size-2 rounded-full bg-text-warning" />
            )}
            <span>{statusLabel}</span>
          </p>
        )}
      </div>

      {editingProfile ? (
        <div
          data-testid="assistant-profile-editor"
          className="mx-4 mb-3 shrink-0 rounded-16 bg-fill-secondary-elevated p-3"
        >
          <div className="flex items-center gap-2">
            <Input
              data-testid="assistant-name-input"
              aria-label={t("Assistant name")}
              value={nameDraft}
              maxLength={60}
              onChange={(event) => setNameDraft(event.target.value)}
              placeholder={t("Assistant name")}
              inputSize="sm"
              className="bg-fill-primary"
            />
            <Button
              type="button"
              size="sm"
              data-testid="assistant-profile-save"
              aria-busy={profileBusy}
              disabled={profileBusy || !nameDraft.trim()}
              onClick={() => void handleNameSubmit()}
            >
              {profileBusy ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Check data-icon="inline-start" />
              )}
              {t("Save")}
            </Button>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {ASSISTANT_AVATAR_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                data-testid={`assistant-avatar-preset-${preset}`}
                aria-label={`${t("Avatar")} ${preset}`}
                aria-pressed={profile?.avatar.preset === preset}
                onClick={() => void saveProfile({ avatarPreset: preset })}
                className={cn(
                  "size-9 rounded-full ring-2 transition",
                  profile?.avatar.kind === "preset" &&
                    profile.avatar.preset === preset
                    ? "ring-text-primary"
                    : "ring-transparent hover:ring-fill-secondary",
                )}
              >
                <AssistantAvatar
                  avatar={{ kind: "preset", preset, url: null }}
                  className="size-full"
                />
              </button>
            ))}
            <button
              type="button"
              data-testid="assistant-avatar-upload"
              onClick={() => avatarInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-fill-primary px-2.5 text-caption-1 text-text-secondary transition-colors duration-150 hover:text-text-primary"
            >
              <Upload className="size-3" />
              {t("Upload")}
            </button>
            <input
              ref={avatarInputRef}
              data-testid="assistant-avatar-file"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              onChange={(event) => {
                handleAvatarFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => setEditingProfile(false)}
              className="ml-auto text-caption-1 text-text-tertiary hover:text-text-primary"
            >
              {t("Done")}
            </button>
          </div>
          {profileNotice ? (
            <p className="mt-1.5 text-caption-1 text-text-secondary">
              {profileNotice}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
