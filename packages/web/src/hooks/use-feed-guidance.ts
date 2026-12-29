import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";

const DEFAULT_PROMPT_KEY =
  "Make me a feed about my interests. Keep the tone clear and direct. Ensure that it is quick to skim. Try to avoid clickbait.";

export function useFeedGuidance({
  onError,
}: {
  onError: (message: string | null) => void;
}) {
  const [prompt, setPrompt] = useState(() => tr(DEFAULT_PROMPT_KEY));
  const [promptDraft, setPromptDraft] = useState(() => tr(DEFAULT_PROMPT_KEY));
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const mountedRef = useRef(true);
  const promptSeqRef = useRef(0);
  const savingPromptRef = useRef(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      promptSeqRef.current += 1;
    };
  }, []);

  const beginPromptSync = useCallback(() => {
    return ++promptSeqRef.current;
  }, []);

  const applySyncedPrompt = useCallback(
    (syncToken: number, guidance: string) => {
      if (!mountedRef.current || syncToken !== promptSeqRef.current) return;
      setPrompt(guidance);
      setPromptDraft(guidance);
    },
    [],
  );

  const savePrompt = useCallback(async () => {
    if (savingPromptRef.current) return;
    savingPromptRef.current = true;
    promptSeqRef.current += 1;
    const next = promptDraft.trim() || tr(DEFAULT_PROMPT_KEY);
    setSavingPrompt(true);
    try {
      const result = await api.updateFeedSettings({ guidance: next });
      if (!mountedRef.current) return;
      promptSeqRef.current += 1;
      setPrompt(result.settings.guidance);
      setPromptDraft(result.settings.guidance);
      setEditingPrompt(false);
      onErrorRef.current(null);
    } catch (caught) {
      if (!mountedRef.current) return;
      onErrorRef.current(errorMessage(caught));
    } finally {
      savingPromptRef.current = false;
      if (mountedRef.current) setSavingPrompt(false);
    }
  }, [promptDraft]);

  const cancelPromptEdit = useCallback(() => {
    setPromptDraft(prompt);
    setEditingPrompt(false);
  }, [prompt]);

  return {
    prompt,
    promptDraft,
    setPromptDraft,
    editingPrompt,
    setEditingPrompt,
    savingPrompt,
    savePrompt,
    cancelPromptEdit,
    beginPromptSync,
    applySyncedPrompt,
  };
}
