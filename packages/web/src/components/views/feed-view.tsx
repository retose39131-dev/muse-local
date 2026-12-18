import { useCallback, useEffect, useState } from "react";
import {
  Heart,
  Image as ImageIcon,
  Info,
  MessageCircle,
  Pencil,
  ScrollText,
} from "lucide-react";
import type { ActivityDto, RoutineDto } from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import { translateError, useI18n, localeCode } from "../../lib/i18n";

const PROMPT_KEY = "muse.feed.prompt";
const DEFAULT_PROMPT =
  "Make me a feed about my interests. Keep the tone clear and direct. Ensure that it is quick to skim. Try to avoid clickbait.";

function readPrompt(): string {
  if (typeof window === "undefined") return DEFAULT_PROMPT;
  try {
    return window.localStorage.getItem(PROMPT_KEY) || DEFAULT_PROMPT;
  } catch {
    return DEFAULT_PROMPT;
  }
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(localeCode(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function FeedView({
  onSendPrompt,
}: {
  onSendPrompt: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const [prompt, setPrompt] = useState(readPrompt);
  const [promptDraft, setPromptDraft] = useState(prompt);
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [activities, setActivities] = useState<ActivityDto[]>([]);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [activityResult, routineResult] = await Promise.all([
        api.activities({ limit: 20 }),
        api.routines(),
      ]);
      setActivities(
        activityResult.groups.flatMap((group) => group.activities),
      );
      setRoutines(routineResult.routines);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? translateError(caught.message)
          : caught instanceof Error
            ? translateError(caught.message)
            : t("Something went wrong"),
      );
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const savePrompt = () => {
    const next = promptDraft.trim() || DEFAULT_PROMPT;
    setPrompt(next);
    setPromptDraft(next);
    setEditingPrompt(false);
    try {
      window.localStorage.setItem(PROMPT_KEY, next);
    } catch {
      // Storage is best effor.
    }
    setAcknowledged(false);
  };

  return (
    <div data-testid="feed-view" className="mx-auto w-full max-w-2xl px-5 pb-28 pt-10 sm:px-8 sm:pt-14">
      <h1 className="text-[30px] font-semibold tracking-[-0.035em] text-[#111827] dark:text-zinc-50">
        {t("Feed")}
      </h1>
      <p className="mt-2 text-[13.5px] leading-6 text-[#6B7280] dark:text-zinc-400">
        {t("Scheduled briefings and updates from your Routines, written for a quick skim.")}
      </p>

      <section
        data-testid="feed-prompt-card"
        className="mt-6 rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.05]"
      >
        <div className="flex items-center gap-2">
          <h2 className="text-[14px] font-semibold text-[#111827] dark:text-zinc-100">
            {t("Prompt instructions")}
          </h2>
          {editingPrompt ? (
            <button
              type="button"
              data-testid="feed-prompt-cancel"
              onClick={() => {
                setPromptDraft(prompt);
                setEditingPrompt(false);
              }}
              className="ml-auto text-[12px] font-medium text-[#6B7280] hover:text-[#111827]"
            >
              {t("Cancel")}
            </button>
          ) : null}
        </div>
        <p className="mt-1 text-[12px] leading-5 text-[#6B7280] dark:text-zinc-400">
          {t("Your feed is powered by the instructions below. Any edits that you make to this prompt will apply to future posts on the feed.")}
        </p>
        {editingPrompt ? (
          <textarea
            data-testid="feed-prompt-input"
            rows={4}
            value={promptDraft}
            onChange={(event) => setPromptDraft(event.target.value)}
            className="mt-3 w-full resize-none rounded-xl border border-transparent bg-white px-3 py-2 text-[13px] leading-6 text-[#111827] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
          />
        ) : (
          <p className="mt-3 text-[13.5px] leading-6 text-[#111827] dark:text-zinc-200">
            {prompt}
          </p>
        )}
        <div className="mt-4 flex gap-2">
          {editingPrompt ? (
            <button
              type="button"
              data-testid="feed-prompt-save"
              onClick={savePrompt}
              className="h-9 flex-1 rounded-full bg-[var(--accent)] text-[12.5px] font-semibold text-white transition hover:bg-[var(--accent-hover)]"
            >
              {t("Save")}
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="feed-prompt-edit"
                onClick={() => setEditingPrompt(true)}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-white text-[12.5px] font-semibold text-[#111827] ring-1 ring-black/[0.04] transition hover:bg-[#F9FAFB] dark:bg-white/[0.07] dark:text-zinc-100"
              >
                <Pencil className="h-3.5 w-3.5" />
                {t("Edit")}
              </button>
              <button
                type="button"
                data-testid="feed-prompt-gotit"
                onClick={() => setAcknowledged(true)}
                className="inline-flex h-9 flex-1 items-center justify-center rounded-full bg-[var(--accent)] text-[12.5px] font-semibold text-white transition hover:bg-[var(--accent-hover)]"
              >
                {t("Got it")}
              </button>
            </>
          )}
        </div>
        {acknowledged ? (
          <p className="mt-2 text-[11.5px] text-emerald-600 dark:text-emerald-400">
            {t("Got it — future Feed posts will follow this prompt.")}
          </p>
        ) : null}
      </section>

      {error ? (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 text-[12.5px] text-red-700">
          {error}
        </p>
      ) : null}

      <div className="mt-6 space-y-4">
        {routines.length === 0 && activities.length === 0 ? (
          <FeedPost
            testId="feed-empty-post"
            icon="image"
            title={t("Your feed isn't quite ready yet")}
            body={t("You'll start to see new posts appear here as we get to know each other. Ask me about any of it and we can talk it through.")}
            time=""
            onDiscuss={() => onSendPrompt(t("Tell me more about what you can do with my Feed and Routines."))}
          />
        ) : null}

        {activities.map((activity) => (
          <FeedPost
            key={activity.runId}
            testId="feed-card"
            icon="scroll"
            title={activity.title}
            body={activity.summary || t("Tap Discuss to ask Muse for more details.")}
            time={formatTime(activity.createdAt)}
            onDiscuss={() =>
              onSendPrompt(
                t("Discuss this briefing: {title}. {summary}", {
                  title: activity.title,
                  summary: activity.summary ?? "",
                }),
              )
            }
          />
        ))}

        {activities.length === 0
          ? routines.map((routine) => (
              <FeedPost
                key={routine.id}
                testId="feed-card"
                icon="scroll"
                title={routine.name}
                body={routine.instruction}
                time={routine.nextRunAt ? formatTime(routine.nextRunAt) : ""}
                onDiscuss={() =>
                  onSendPrompt(
                    t("Discuss this briefing: {title}. {summary}", {
                      title: routine.name,
                      summary: routine.instruction,
                    }),
                  )
                }
              />
            ))
          : null}

        <FeedPost
          testId="feed-edit-hint"
          icon="scroll"
          title={t("Edit the prompt to control what appears here")}
          body={t("Tap the edit button at the top of the screen to see your feed prompt. Posts will be based on our conversations, your goals and any additional instructions you add.")}
          time=""
          onDiscuss={() => onSendPrompt(t("Help me tune the Feed prompt for what I care about."))}
        />
      </div>
    </div>
  );
}

function FeedPost({
  testId,
  icon,
  title,
  body,
  time,
  onDiscuss,
}: {
  testId: string;
  icon: "image" | "scroll";
  title: string;
  body: string;
  time: string;
  onDiscuss: () => void;
}) {
  const { t } = useI18n();
  const [liked, setLiked] = useState(false);
  return (
    <article
      data-testid={testId}
      className="rounded-2xl bg-white p-1 dark:bg-transparent"
    >
      <div className="flex items-start gap-3.5">
        <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F3F4F6] text-[#111827] dark:bg-white/[0.06] dark:text-zinc-100">
          {icon === "image" ? (
            <ImageIcon className="h-[18px] w-[18px]" />
          ) : (
            <ScrollText className="h-[18px] w-[18px]" />
          )}
        </span>
        <div className="min-w-0 flex-1 border-b border-[#E5E7EB] pb-4 dark:border-white/10">
          <h2 className="text-[14.5px] font-semibold leading-6 text-[#111827] dark:text-zinc-100">
            {title}
          </h2>
          <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-6 text-[#374151] dark:text-zinc-300">
            {body}
          </p>
          <div className="mt-3 flex items-center gap-4 text-[12px] text-[#6B7280]">
            <button
              type="button"
              aria-label={t("Like")}
              aria-pressed={liked}
              onClick={() => setLiked((value) => !value)}
              className="inline-flex items-center gap-1.5 transition hover:text-[#111827] dark:hover:text-white"
            >
              <Heart
                className={cnLiked(liked)}
                strokeWidth={1.9}
              />
            </button>
            <button
              type="button"
              data-testid="feed-discuss"
              onClick={onDiscuss}
              className="inline-flex items-center gap-1.5 font-medium transition hover:text-[#111827] dark:hover:text-white"
            >
              <MessageCircle className="h-4 w-4" strokeWidth={1.9} />
              {t("Discuss")}
            </button>
            {time ? <span className="ml-auto text-[#9CA3AF]">{time}</span> : null}
            <Info className="h-4 w-4 text-[#9CA3AF]" />
          </div>
        </div>
      </div>
    </article>
  );
}

function cnLiked(liked: boolean): string {
  return liked
    ? "h-4 w-4 fill-rose-500 text-rose-500"
    : "h-4 w-4";
}
