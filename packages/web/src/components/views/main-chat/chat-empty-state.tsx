import { CalendarDays, FileSpreadsheet, Inbox } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import { Spinner } from "../../ui/spinner";

const SUGGESTIONS = [
  {
    title: "Plan my week",
    prompt: "Review my calendar for next week and suggest a balanced plan.",
    icon: CalendarDays,
  },
  {
    title: "Triage my inbox",
    prompt: "Summarize the important emails from today and draft replies for approval.",
    icon: Inbox,
  },
  {
    title: "Build a deliverable",
    prompt: "Turn these notes into a clean report and publish it to the Library.",
    icon: FileSpreadsheet,
  },
] as const;

function greetingForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export interface ChatEmptyStateProps {
  isSideChat: boolean;
  sidePane?: boolean;
  ownerName: string;
  onSuggestion: (prompt: string) => void;
}

export function ChatEmptyState({
  isSideChat,
  sidePane = false,
  ownerName,
  onSuggestion,
}: ChatEmptyStateProps) {
  const { t } = useI18n();
  return (
    <>
      <section className="animate-fade-up mt-6">
        <p className="text-[12px] font-medium uppercase tracking-[0.16em] text-text-tertiary">
          {t(isSideChat ? "Side Chat" : "Main Chat")}
        </p>
        <h1 className="mt-2 text-[30px] font-semibold leading-[1.15] tracking-[-0.035em] text-text-primary sm:text-[38px]">
          {t(greetingForNow())}，{ownerName}
        </h1>
        <p className="mt-4 max-w-2xl text-[14.5px] leading-7 text-text-secondary">
          {t(
            isSideChat
              ? "This Side Chat keeps one topic focused while sharing your global Memory with Main Chat and every other Thread."
              : "This is your continuous thread with Muse. Delegate research, files, browser work and follow-ups — your Memory follows you across every Thread.",
          )}
        </p>
      </section>

      <section
        aria-label={t("Example requests")}
        className={sidePane ? "mt-6 grid grid-cols-1 gap-2.5" : "mt-8 grid gap-3 sm:grid-cols-3"}
      >
        {SUGGESTIONS.map((suggestion, index) => {
          const Icon = suggestion.icon;
          return (
            <button
              key={suggestion.title}
              type="button"
              onClick={() => onSuggestion(t(suggestion.prompt))}
              style={{ animationDelay: `${90 + index * 70}ms` }}
              className="animate-fade-up group rounded-2xl border border-transparent bg-fill-secondary p-4 text-left transition hover:-translate-y-0.5 hover:bg-fill-secondary-elevated-hover"
            >
              <span className="inline-flex size-8 items-center justify-center rounded-xl bg-fill-secondary-elevated text-text-secondary transition group-hover:bg-text-primary group-hover:text-fill-primary">
                <Icon className="size-4" />
              </span>
              <span className="mt-3 block text-[13px] font-semibold text-text-primary">
                {t(suggestion.title)}
              </span>
              <span className="mt-1 block text-[11.5px] leading-5 text-text-secondary">
                {t(suggestion.prompt)}
              </span>
            </button>
          );
        })}
      </section>
    </>
  );
}

export function ChatLoadingState({ isSideChat }: { isSideChat: boolean }) {
  const { t } = useI18n();
  return (
    <div className="mt-10 flex items-center gap-2 text-sm text-text-tertiary">
      <Spinner />
      {t(
        isSideChat
          ? "Restoring your Side Chat…"
          : "Restoring your Main Chat…",
      )}
    </div>
  );
}
