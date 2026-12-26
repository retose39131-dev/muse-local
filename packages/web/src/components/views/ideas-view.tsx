import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { IdeaDto } from "@muse/shared";
import { useDockedDiscussion } from "../../hooks/use-docked-discussion";
import { useIdeas } from "../../hooks/use-ideas";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { Button } from "../ui/button";
import {
  FloatingMenu,
  menuPositionFromTrigger,
} from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";
import { DockedDiscussionPane } from "../common/docked-discussion-pane";
import { IdeaRow } from "../common/idea-row";
import { WorkspaceHeader } from "../common/workspace-header";

export function IdeasView({
  onSendPrompt,
}: {
  onSendPrompt: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const {
    ideas,
    loading,
    busyId,
    generating,
    error,
    startIdea,
    dismissIdea,
    generate,
  } = useIdeas();
  const discussion = useDockedDiscussion();
  const [menu, setMenu] = useState<{
    item: IdeaDto;
    position: { x: number; y: number };
  } | null>(null);
  const [dockDraft, setDockDraft] = useState("");

  const groups = useMemo(() => {
    const order: string[] = [];
    const byCategory = new Map<string, IdeaDto[]>();
    for (const idea of ideas) {
      if (!byCategory.has(idea.category)) {
        byCategory.set(idea.category, []);
        order.push(idea.category);
      }
      byCategory.get(idea.category)!.push(idea);
    }
    return order.map((category) => ({
      category,
      items: byCategory.get(category) ?? [],
    }));
  }, [ideas]);

  const handleStart = async (idea: IdeaDto) => {
    const prompt = await startIdea(idea);
    if (prompt) onSendPrompt(prompt);
  };

  const openDiscuss = (idea: IdeaDto) => {
    setDockDraft("");
    void discussion.open({
      key: idea.id,
      title: idea.title,
      summary: idea.description,
    });
  };

  return (
    <div className="flex min-h-full w-full">
      <DockedDiscussionPane
        open={discussion.target !== null}
        onClose={discussion.close}
        targetTitle={discussion.target?.title ?? null}
        targetSummary={discussion.target?.summary ?? null}
        messages={discussion.messages}
        loading={discussion.loading}
        sending={discussion.sending}
        error={discussion.error}
        draft={dockDraft}
        onDraftChange={setDockDraft}
        onSubmit={() => {
          const text = dockDraft.trim();
          if (!text) return;
          setDockDraft("");
          void discussion.send(text);
        }}
        inputId="ideas-dock-composer"
        formTestId="ideas-dock-composer-form"
        messageTestId="ideas-dock-message"
      />

      <div
        className={cn(
          "min-w-0 flex-1 overflow-y-auto",
          discussion.target !== null && "max-md:hidden",
        )}
      >
        <div
          data-testid="ideas-view"
          className="mx-auto w-full max-w-[768px] px-6 pb-24 pt-10 sm:pt-11"
        >
          <WorkspaceHeader
            title={t("Ideas")}
            subtitle={t(
              "I'm always thinking about new ways to help. These are my favorite ideas, ready to run.",
            )}
            actions={
              <IconButton
                icon={RefreshCw}
                label={t("Generate new ideas")}
                size={36}
                variant="filled"
                testId="ideas-refresh"
                disabled={generating}
                onClick={() => void generate()}
              />
            }
          />

          {error ? (
            <AlertBanner tone="error" testId="ideas-error" className="mt-4">
              {error}
            </AlertBanner>
          ) : null}

          {loading ? (
            <p className="mt-8 text-footnote text-text-secondary">
              {t("Loading…")}
            </p>
          ) : groups.length === 0 ? (
            <EmptyState
              testId="ideas-empty"
              title={t("No ideas right now")}
              description={t(
                "Ask Muse to generate fresh ideas based on your memories and goals.",
              )}
              action={
                <Button
                  type="button"
                  variant="secondary"
                  data-testid="ideas-empty-generate"
                  disabled={generating}
                  onClick={() => void generate()}
                >
                  {t("Generate new ideas")}
                </Button>
              }
            />
          ) : (
            <div className="mt-8 flex flex-col gap-8">
              {groups.map((group) => (
                <section key={group.category} aria-label={group.category}>
                  <h2 className="mb-2 px-2 text-body-medium-muse text-text-primary">
                    {group.category}
                  </h2>
                  <div className="flex flex-col gap-1">
                    {group.items.map((item) => (
                      <IdeaRow
                        key={item.id}
                        id={item.id}
                        title={item.title}
                        description={item.description}
                        moreLabel={t("更多选项")}
                        discussLabel={t("Discuss")}
                        className={busyId === item.id ? "opacity-60" : undefined}
                        onStart={() => void handleStart(item)}
                        onDiscuss={() => openDiscuss(item)}
                        onMore={(event) => {
                          setMenu({
                            item,
                            position: menuPositionFromTrigger(
                              event.currentTarget,
                            ),
                          });
                        }}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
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
          if (id === "start") {
            void handleStart(item);
          } else if (id === "more") {
            void generate({ focus: item.title, category: item.category });
          } else if (id === "hide") {
            void dismissIdea(item);
          }
        }}
      />
    </div>
  );
}
