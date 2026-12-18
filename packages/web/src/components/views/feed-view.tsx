import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useFeed } from "../../hooks/use-feed";
import { AlertBanner } from "../ui/alert-banner";
import { useI18n, localeCode } from "../../lib/i18n";
import { ChatComposer } from "../common/chat-composer";
import { ChatDockPane } from "../common/chat-dock-pane";
import { FeedGuidanceDialog } from "../common/feed-guidance-dialog";
import { FeedPost } from "../common/feed-post";
import { WorkspaceHeader } from "../common/workspace-header";
import { FloatingMenu } from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";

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

interface FeedPostEntry {
  id: string;
  testId: string;
  title: string;
  body: string;
  time: string;
  authorHandle?: string;
}

export function FeedView({
  onSendPrompt,
}: {
  onSendPrompt: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const {
    prompt,
    promptDraft,
    setPromptDraft,
    editingPrompt,
    setEditingPrompt,
    cancelPromptEdit,
    acknowledged,
    setAcknowledged,
    activities,
    routines,
    error,
    savePrompt,
  } = useFeed();
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<{
    post: FeedPostEntry;
    position: { x: number; y: number };
  } | null>(null);
  const [discuss, setDiscuss] = useState<FeedPostEntry | null>(null);
  const [dockDraft, setDockDraft] = useState("");

  const entries: FeedPostEntry[] = [];
  if (routines.length === 0 && activities.length === 0) {
    entries.push({
      id: "empty",
      testId: "feed-empty-post",
      title: t("Your feed isn't quite ready yet"),
      body: t(
        "You'll start to see new posts appear here as we get to know each other. Ask me about any of it and we can talk it through.",
      ),
      time: "",
    });
  }
  for (const activity of activities) {
    entries.push({
      id: `activity-${activity.runId}`,
      testId: "feed-card",
      title: activity.title,
      body: activity.summary || t("Tap Discuss to ask Muse for more details."),
      time: formatTime(activity.createdAt),
      authorHandle: "@muse",
    });
  }
  if (activities.length === 0) {
    for (const routine of routines) {
      entries.push({
        id: `routine-${routine.id}`,
        testId: "feed-card",
        title: routine.name,
        body: routine.instruction,
        time: routine.nextRunAt ? formatTime(routine.nextRunAt) : "",
        authorHandle: "@muse",
      });
    }
  }
  entries.push({
    id: "hint",
    testId: "feed-edit-hint",
    title: t("Edit the prompt to control what appears here"),
    body: t(
      "Tap the edit button at the top of the screen to see your feed prompt. Posts will be based on our conversations, your goals and any additional instructions you add.",
    ),
    time: "",
  });

  const visibleEntries = entries.filter((entry) => !hidden[entry.id]);

  const openDiscuss = (entry: FeedPostEntry) => {
    setDiscuss(entry);
    setDockDraft("");
  };

  const sendDock = () => {
    if (!dockDraft.trim() || !discuss) return;
    onSendPrompt(
      t("Discuss this briefing: {title}. {summary}", {
        title: discuss.title,
        summary: discuss.body,
      }) + `\n${dockDraft.trim()}`,
    );
    setDockDraft("");
    setDiscuss(null);
  };

  return (
    <div data-testid="feed-view" className="flex min-h-full w-full">
      <ChatDockPane
        open={discuss !== null}
        onClose={() => setDiscuss(null)}
        title={t("讨论")}
        closeLabel={t("Close")}
        composer={
          <ChatComposer
            value={dockDraft}
            onChange={setDockDraft}
            onSubmit={sendDock}
            placeholder={t("Message")}
            inputId="feed-dock-composer"
            formTestId="feed-dock-composer-form"
            attachLabel={t("Attach files")}
            sendLabel={t("Send message")}
            quote={
              discuss
                ? {
                    label: t("Replying to {title}", { title: discuss.title }),
                    dismissLabel: t("Ignore quote"),
                    onDismiss: () => setDiscuss(null),
                  }
                : null
            }
            className="text-[15px]"
          />
        }
      >
        {discuss ? (
          <div className="flex flex-col gap-3">
            <div className="rounded-16 bg-fill-secondary p-3 text-footnote text-text-secondary">
              <p className="font-medium text-text-primary">{discuss.title}</p>
              <p className="mt-1 line-clamp-4">{discuss.body}</p>
            </div>
          </div>
        ) : null}
      </ChatDockPane>

      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[896px] px-6 pb-28 pt-10 sm:px-16 sm:pt-11">
          <WorkspaceHeader
            title={t("Feed")}
            actions={
              <IconButton
                icon={SlidersHorizontal}
                label={t("动态版块说明")}
                size={36}
                variant="filled"
                testId="feed-guidance-open"
                onClick={() => setEditingPrompt(true)}
              />
            }
          />

          <section
            data-testid="feed-prompt-card"
            className="mt-5 rounded-16 bg-fill-secondary-elevated p-3"
          >
            <div className="flex items-center gap-2">
              <h2 className="text-footnote-medium text-text-primary">
                {t("动态版块说明")}
              </h2>
              <button
                type="button"
                data-testid="feed-prompt-edit"
                onClick={() => setEditingPrompt(true)}
                className="ml-auto inline-flex h-8 items-center rounded-full bg-fill-primary px-3 text-footnote-medium text-text-primary transition-colors duration-150 hover:bg-fill-secondary"
              >
                {t("Edit")}
              </button>
              <button
                type="button"
                data-testid="feed-prompt-gotit"
                onClick={() => setAcknowledged(true)}
                className="inline-flex h-8 items-center rounded-full bg-[var(--accent-action)] px-3 text-footnote-medium text-white transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--accent-action)_88%,black)]"
              >
                {t("Got it")}
              </button>
            </div>
            <p className="mt-2 text-footnote leading-5 text-text-secondary">
              {prompt}
            </p>
            {acknowledged ? (
              <p className="mt-2 text-caption-1 text-text-success">
                {t("Got it — future Feed posts will follow this prompt.")}
              </p>
            ) : null}
          </section>

          {error ? (
            <AlertBanner tone="error" className="mt-4">
              {error}
            </AlertBanner>
          ) : null}

          <div className="mt-4 flex flex-col gap-2">
            {visibleEntries.map((entry) => (
              <FeedPost
                key={entry.id}
                testId={entry.testId}
                title={entry.title}
                body={entry.body}
                timeLabel={entry.time}
                authorHandle={entry.authorHandle}
                liked={Boolean(liked[entry.id])}
                likeLabel={t("Like")}
                discussLabel={t("Discuss")}
                moreLabel={t("More options")}
                onLike={() =>
                  setLiked((current) => ({
                    ...current,
                    [entry.id]: !current[entry.id],
                  }))
                }
                onDiscuss={() => openDiscuss(entry)}
                onMore={
                  entry.id === "empty" || entry.id === "hint"
                    ? undefined
                    : (event) => {
                        const rect = event.currentTarget.getBoundingClientRect();
                        setMenu({
                          post: entry,
                          position: { x: rect.right - 224, y: rect.bottom + 4 },
                        });
                      }
                }
              />
            ))}
          </div>
        </div>
      </div>

      <FeedGuidanceDialog
        open={editingPrompt}
        title={t("动态版块说明")}
        description={t(
          "Your feed is powered by the instructions below. Any edits that you make to this prompt will apply to future posts on the feed.",
        )}
        value={promptDraft}
        onChange={setPromptDraft}
        onCancel={cancelPromptEdit}
        onSave={savePrompt}
        cancelLabel={t("Cancel")}
        saveLabel={t("Save")}
      />

      <FloatingMenu
        position={menu?.position ?? null}
        onClose={() => setMenu(null)}
        items={[
          {
            id: "why",
            label: t("我为何创建此内容"),
            testId: "feed-post-menu-why",
          },
          {
            id: "delete",
            label: t("删除"),
            danger: true,
            testId: "feed-post-menu-delete",
          },
        ]}
        onSelect={(id) => {
          if (!menu) return;
          const postId = menu.post.id;
          setMenu(null);
          if (id === "delete") {
            setHidden((current) => ({ ...current, [postId]: true }));
          } else if (id === "why") {
            openDiscuss(menu.post);
          }
        }}
      />
    </div>
  );
}

