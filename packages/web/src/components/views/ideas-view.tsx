import { useState } from "react";
import { useI18n } from "../../lib/i18n";
import { FloatingMenu } from "../ui/floating-menu";
import { IdeaRow } from "../common/idea-row";
import { WorkspaceHeader } from "../common/workspace-header";

interface IdeaItem {
  id: string;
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
        title: "Track my flights and alert me to any change.",
        description:
          "Forward confirmation emails or paste flight details. If I don't reply, assume it's done.",
        prompt: "Track my flights and alert me to any change.",
      },
      {
        id: "podcast",
        title: "Give me a topic and I'll research it into a recurring podcast.",
        description:
          "Pick something you're studying or love exploring. New episodes appear as a series.",
        prompt: "Give me a topic and I'll research it into a recurring podcast.",
      },
      {
        id: "inbox-plan",
        title: "Turn my inbox into a complete daily plan.",
        description:
          "Every morning I'll read your inbox, calendar and work, then map out the day and flag replies.",
        prompt: "Turn my inbox into a complete daily plan.",
      },
      {
        id: "subscriptions",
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
        title: "Sort my inbox and keep only what matters.",
        description:
          "I can turn off notifications and build a short triage list with only the items you need.",
        prompt: "Sort my inbox and keep only what matters.",
      },
      {
        id: "copy-ai",
        title: "Copy what other AIs already know about me and pick up where I left off.",
        description:
          "Run a prompt elsewhere, paste the answer here, then choose what I remember.",
        prompt: "Copy what other AIs already know about me and pick up where I left off.",
      },
      {
        id: "morning-brief",
        title: "Print my whole day as a morning brief so I can put my phone down.",
        description:
          "Calendar, packages, pending replies and weather in one place before you wake up.",
        prompt: "Print my whole day as a morning brief so I can put my phone down.",
      },
      {
        id: "site-version",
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
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<{
    item: IdeaItem;
    position: { x: number; y: number };
  } | null>(null);

  return (
    <div
      data-testid="ideas-view"
      className="mx-auto w-full max-w-[768px] px-6 pb-24 pt-10 sm:pt-11"
    >
      <WorkspaceHeader
        title={t("Ideas")}
        subtitle={t(
          "I'm always thinking about new ways to help. These are my favorite ideas, ready to run.",
        )}
      />

      <div className="mt-8 flex flex-col gap-8">
        {IDEA_GROUPS.map((group) => {
          const items = group.items.filter((item) => !hidden[item.id]);
          if (items.length === 0) return null;
          return (
            <section key={group.id} aria-label={t(group.title)}>
              <h2 className="mb-2 px-2 text-body-medium-muse text-text-primary">
                {t(group.title)}
              </h2>
              <div className="flex flex-col gap-1">
                {items.map((item) => (
                  <IdeaRow
                    key={item.id}
                    id={item.id}
                    title={t(item.title)}
                    description={t(item.description)}
                    moreLabel={t("更多选项")}
                    onStart={() => onSendPrompt(t(item.prompt))}
                    onMore={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      setMenu({
                        item,
                        position: { x: rect.right - 224, y: rect.bottom + 4 },
                      });
                    }}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <FloatingMenu
        position={menu?.position ?? null}
        onClose={() => setMenu(null)}
        items={[
          {
            id: "start",
            label: t("立即开始"),
            testId: "idea-menu-start",
          },
          {
            id: "more",
            label: t("更多类似内容"),
            testId: "idea-menu-more",
          },
          {
            id: "hide",
            label: t("不感兴趣"),
            danger: true,
            testId: "idea-menu-hide",
          },
        ]}
        onSelect={(id) => {
          if (!menu) return;
          const item = menu.item;
          setMenu(null);
          if (id === "start") onSendPrompt(t(item.prompt));
          else if (id === "more") {
            onSendPrompt(t("Give me more ideas like: {title}", { title: t(item.title) }));
          } else if (id === "hide") {
            setHidden((current) => ({ ...current, [item.id]: true }));
          }
        }}
      />
    </div>
  );
}
