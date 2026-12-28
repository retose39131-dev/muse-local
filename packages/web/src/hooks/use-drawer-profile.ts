import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import type {
  AssistantProfileDto,
  AssistantStatusResponse,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export interface DrawerProfileController {
  profile: AssistantProfileDto | null;
  editingProfile: boolean;
  setEditingProfile: Dispatch<SetStateAction<boolean>>;
  nameDraft: string;
  setNameDraft: Dispatch<SetStateAction<string>>;
  profileBusy: boolean;
  profileNotice: string | null;
  avatarInputRef: RefObject<HTMLInputElement | null>;
  syncNameDraft: (name: string) => void;
  saveProfile: (
    patch: Parameters<typeof api.updateAssistantProfile>[0],
  ) => Promise<boolean>;
  handleNameSubmit: () => Promise<void>;
  handleAvatarFile: (file: File | undefined) => void;
}

export function useDrawerProfile({
  status,
  setStatus,
}: {
  status: AssistantStatusResponse | null;
  setStatus: Dispatch<SetStateAction<AssistantStatusResponse | null>>;
}): DrawerProfileController {
  const { t } = useI18n();
  const [editingProfile, setEditingProfile] = useState(false);
  const editingProfileRef = useRef(false);
  const [nameDraft, setNameDraft] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    editingProfileRef.current = editingProfile;
  }, [editingProfile]);

  const profile: AssistantProfileDto | null = status?.profile ?? null;

  const syncNameDraft = useCallback((name: string) => {
    setNameDraft((current) => (editingProfileRef.current ? current : name));
  }, []);

  const saveProfile = async (
    patch: Parameters<typeof api.updateAssistantProfile>[0],
  ) => {
    setProfileBusy(true);
    setProfileNotice(null);
    try {
      const result = await api.updateAssistantProfile(patch);
      setStatus((current) =>
        current ? { ...current, profile: result.profile } : current,
      );
      setNameDraft(result.profile.name);
      setProfileNotice(t("Saved"));
      return true;
    } catch (error) {
      setProfileNotice(t(errorMessage(error)));
      return false;
    } finally {
      setProfileBusy(false);
    }
  };

  const handleNameSubmit = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed || profileBusy) return;
    if (profile && trimmed === profile.name) {
      setEditingProfile(false);
      return;
    }
    const saved = await saveProfile({ name: trimmed });
    if (saved) setEditingProfile(false);
  };

  const handleAvatarFile = (file: File | undefined) => {
    if (!file || profileBusy) return;
    if (file.size > 2 * 1024 * 1024) {
      setProfileNotice(t("Avatar image must be 2 MB or smaller."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : null;
      if (!value) return;
      void saveProfile({ avatarDataUrl: value });
    };
    reader.readAsDataURL(file);
  };

  return {
    profile,
    editingProfile,
    setEditingProfile,
    nameDraft,
    setNameDraft,
    profileBusy,
    profileNotice,
    avatarInputRef,
    syncNameDraft,
    saveProfile,
    handleNameSubmit,
    handleAvatarFile,
  };
}
