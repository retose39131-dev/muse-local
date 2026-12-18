import { Mic, Plane, CalendarDays, Tags, Inbox, BookOpen, Newspaper, Link2, Lightbulb, MoreHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../../lib/i18n";

interface IdeaItem {
  id: string;
  icon: LucideIcon;
  title: string;
  description: string;
  prompt: string;
}

interface IdeaGroup {
  id: string;
  title: string;
  items: IdeaItem[];
}

const IDEA_GROUPS: IdeaGroup[] = [
  {
    id: "daily",
    title: "Everyday life",
    items: [
      {
        id: "flights",
        icon: Plane,
        title: "Track my flights and alert me to any change.",
        description:
          "Forward confirmation emails or paste flight details. If I don't reply, assume it's done.",
        prompt: "Track my flights and alert me to any change.",
      },
      {
        id: "podcast",
        icon: Mic,
        title: "Give me a topic and I'll research it into a recurring podcast.",
        description:
          "Pick something you're studying or love exploring. New episodes appear as a series.",
        prompt: "Give me a topic and I'll research it into a recurring podcast.",
      },
      {
        id: "inbox-plan",
        icon: CalendarDays,
        title: "Turn my inbox into a complete daily plan.",
        description:
          "Every morning I'll read your inbox, calendar and work, then map out the day and flag replies.",
        prompt: "Turn my inbox into a complete daily plan.",
      },
      {
        id: "subscriptions",
        icon: Tags,
        title: "Find and cancel subscriptions you forgot about.",
        description:
          "Connect your inbox and I'll surface recurring charges before you pay again.",
        prompt: "Find and cancel subscriptions you forgot about.",
      },
    ],
  },
  {
    id: "productivity",
    title: "Productivity",
    items: [
      {
        id: "sort-inbox",
        icon: Inbox,
        title: "Sort my inbox and keep only what matters.",
        description:
          "I can turn off notifications and build a short triage list with only the items you need.",
        prompt: "Sort my inbox and keep only what matters.",
      },
      {
        id: "copy-ai",
        icon: BookOpen,
        title: "Copy what other AIs already know about me and pick up where I left off.",
        description:
          "Run a prompt elsewhere, paste the answer here, then choose what I remember.",
        prompt: "Copy what other AIs already know about me and pick up where I left off.",
      },
      {
        id: "morning-brief",
        icon: Newspaper,
        title: "Print my whole day as a morning brief so I can put my phone down.",
        description:
          "Calendar, packages, pending replies and weather in one place before you wake up.",
        prompt: "Print my whole day as a morning brief so I can put my phone down.",
      },
      {
        id: "site-version",
        icon: Link2,
        title: "Paste a site you like and I'll build your own dedicated version.",
        description:
          "A portfolio, game or demo film — I'll study how it works and iterate with you.",
        prompt: "Paste a site you like and I'll build your own dedicated version.",
      },
    ],
  },
];

export function IdeasView({
  onSendPrompt,
}: {
  onSendPrompt: (prompt: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div data-testid="ideas-view" className="mx-auto w-full max-w-3xl px-5 pb-24 pt-10 sm:px-8 sm:pt-14">
      <div className="flex items-center gap-2 text-[12px] font-medium text-[#6B7280]">
        <Lightbulb className="h-4 w-4 text-[var(--accent)]" />
        {t("Ideas")}
      </div>
      <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-[#111827] dark:text-zinc-50">
        {t("Ideas")}
      </h1>
      <p className="mt-2.5 max-w-2xl text-[14px] leading-6 text-[#6B7280] dark:text-zinc-400">
        {t("I'm always thinking about new ways to help. These are my favorite ideas, ready to run.")}
      </p>

      <div className="mt-8 space-y-9">
        {IDEA_GROUPS.map((group) => (
          <section key={group.id} aria-label={t(group.title)}>
            <h2 className="mb-3 text-[13px] font-semibold text-[#111827] dark:text-zinc-200">
              {t(group.title)}
            </h2>
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.id}
                    className="group flex items-start gap-3.5 rounded-2xl px-2 py-3 transition hover:bg-[#F3F4F6] dark:hover:bg-white/[0.05]"
                  >
                    <button
                      type="button"
                      data-testid="idea-card"
                      data-idea-id={item.id}
                      onClick={() => onSendPrompt(t(item.prompt))}
                      className="flex min-w-0 flex-1 items-start gap-3.5 text-left"
                    >
                      <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F9FAFB] to-[#E5E7EB] text-[#111827] shadow-sm ring-1 ring-black/[0.04] dark:from-zinc-800 dark:to-zinc-900 dark:text-zinc-100 dark:ring-white/10">
                        <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold leading-5 text-[#111827] dark:text-zinc-100">
                          {t(item.title)}
                        </span>
                        <span className="mt-1 block text-[12px] leading-5 text-[#6B7280] dark:text-zinc-400">
                          {t(item.description)}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={t("Run this idea")}
                      title={t("Run this idea")}
                      onClick={() => onSendPrompt(t(item.prompt))}
                      className="mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] transition hover:bg-white hover:text-[#111827] dark:hover:bg-white/10 dark:hover:text-white"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
