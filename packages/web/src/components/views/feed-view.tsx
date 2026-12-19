import { useState } from "react";
import { ExternalLink, SlidersHorizontal } from "lucide-react";
import type { FeedPostDto } from "@muse/shared";
import { useFeed } from "../../hooks/use-feed";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { DialogHeader } from "../ui/dialog-header";
import { EmptyState } from "../ui/empty-state";
import { MarkdownContent } from "../ui/markdown-content";
import { ModalDialog } from "../ui/modal-dialog";
import { useI18n, localeCode } from "../../lib/i18n";
import { ChatBubble } from "../common/chat-bubble";
import { ChatComposer } from "../common/chat-composer";
import { ChatDockPane } from "../common/chat-dock-pane";
import { FeedGuidanceDialog } from "../common/feed-guidance-dialog";
import { FeedPost } from "../common/feed-post";
import { WorkspaceHeader } from "../common/workspace-header";
import {
  FloatingMenu,
  menuPositionFromTrigger,
} from "../ui/floating-menu";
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

function urlHost(raw: string): string {
  try {
    return new URL(raw).hostname;
  } catch {
    return raw;
  }
}

export function FeedView(_props: {
  onSendPrompt?: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const {
    promptDraft,
    setPromptDraft,
    editingPrompt,
    setEditingPrompt,
    cancelPromptEdit,
    savePrompt,
    savingPrompt,
    posts,
    loading,
    error,
    toggleLike,
    deletePost,
    why,
    openWhy,
    closeWhy,
    discuss,
    openDiscuss,
    closeDiscuss,
    sendDiscuss,
  } = useFeed();
  const [menu, setMenu] = useState<{
    post: FeedPostDto;
    position: { x: number; y: number };
  } | null>(null);
  const [dockDraft, setDockDraft] = useState("");

  const renderPostMeta = (post: FeedPostDto) => (
    <>
      {post.source ? <Badge tone="outline">{post.source}</Badge> : null}
      {post.category ? <Badge tone="accent">{post.category}</Badge> : null}
      {post.tags.map((tag) => (
        <Badge key={tag} tone="neutral">
          #{tag}
        </Badge>
      ))}
      {post.url ? (
        <a
          data-testid="feed-post-link"
          href={post.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-full items-center gap-1 text-caption-1 text-accent underline underline-offset-2 hover:text-[var(--accent-hover)]"
        >
          <ExternalLink className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{urlHost(post.url)}</span>
        </a>
      ) : null}
    </>
  );

  return (
    <div data-testid="feed-view" className="flex min-h-full w-full">
      <ChatDockPane
        open={discuss !== null}
        onClose={closeDiscuss}
        title={t("讨论")}
        closeLabel={t("Close")}
        composer={
          <ChatComposer
            value={dockDraft}
            onChange={setDockDraft}
            onSubmit={() => {
              const text = dockDraft.trim();
              if (!text) return;
              setDockDraft("");
              void sendDiscuss(text);
            }}
            sending={discuss?.sending ?? false}
            placeholder={t("Message")}
            inputId="feed-dock-composer"
            formTestId="feed-dock-composer-form"
            attachLabel={t("Attach files")}
            sendLabel={t("Send message")}
            quote={
              discuss
                ? {
                    label: t("Replying to {title}", {
                      title: discuss.post.title,
                    }),
                    dismissLabel: t("Ignore quote"),
                    onDismiss: closeDiscuss,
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
              <p className="font-medium text-text-primary">
                {discuss.post.title}
              </p>
              <p className="mt-1 line-clamp-4">
                {discuss.post.summary || discuss.post.content}
              </p>
            </div>
            {discuss.loading ? (
              <p className="text-footnote text-text-secondary">
                {t("Loading…")}
              </p>
            ) : discuss.messages.length === 0 ? (
              <p className="text-footnote text-text-secondary">
                {t("Ask Muse anything about this post.")}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {discuss.messages.map((message) => (
                  <ChatBubble
                    key={message.id}
                    role={message.role === "owner" ? "owner" : "assistant"}
                  >
                    <MarkdownContent
                      content={message.content}
                      testId="feed-dock-message"
                    />
                  </ChatBubble>
                ))}
              </div>
            )}
            {discuss.error ? (
              <AlertBanner tone="error">{discuss.error}</AlertBanner>
            ) : null}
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

          {error ? (
            <AlertBanner tone="error" className="mt-4">
              {error}
            </AlertBanner>
          ) : null}

          <div className="mt-4 flex flex-col gap-2">
            {!loading && posts.length === 0 ? (
              <EmptyState
                testId="feed-empty-post"
                title={t("Your feed isn't quite ready yet")}
                description={t(
                  "You'll start to see new posts appear here as we get to know each other. Ask me about any of it and we can talk it through.",
                )}
              />
            ) : null}
            {posts.map((post) => (
              <FeedPost
                key={post.id}
                testId="feed-card"
                title={post.title}
                body={
                  <MarkdownContent
                    content={post.content || post.summary || ""}
                    testId="feed-post-content"
                  />
                }
                meta={renderPostMeta(post)}
                timeLabel={formatTime(post.createdAt)}
                authorHandle={post.source ? `@${post.source}` : "@muse"}
                liked={post.liked}
                likeLabel={t("Like")}
                discussLabel={t("Discuss")}
                moreLabel={t("More options")}
                onLike={() => void toggleLike(post)}
                onDiscuss={() => {
                  setDockDraft("");
                  void openDiscuss(post);
                }}
                onMore={(event) => {
                  setMenu({
                    post,
                    position: menuPositionFromTrigger(event.currentTarget),
                  });
                }}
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
        onSave={() => void savePrompt()}
        saving={savingPrompt}
        cancelLabel={t("Cancel")}
        saveLabel={t("Save")}
      />

      {why ? (
        <ModalDialog
          title={t("我为何创建此内容")}
          size="md"
          onClose={closeWhy}
          testId="feed-why-dialog"
          panelClassName="max-w-[512px] p-6"
        >
          <DialogHeader
            title={t("我为何创建此内容")}
            closeLabel={t("Close")}
            onClose={closeWhy}
            closeTestId="feed-why-close"
          />
          <p className="mt-2 text-body-muse text-text-secondary">
            {why.post.title}
          </p>
          {why.loading ? (
            <p className="mt-4 text-footnote text-text-secondary">
              {t("Loading…")}
            </p>
          ) : why.error ? (
            <AlertBanner tone="error" className="mt-4">
              {why.error}
            </AlertBanner>
          ) : why.provenance ? (
            <div className="mt-4 flex flex-col gap-3">
              <p
                data-testid="feed-why-explanation"
                className="rounded-16 bg-fill-secondary p-3 text-body-muse text-text-primary"
              >
                {why.provenance.explanation}
              </p>
              <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-2 text-footnote">
                {why.provenance.source ? (
                  <>
                    <dt className="text-text-secondary">{t("Source")}</dt>
                    <dd className="text-text-primary">
                      {why.provenance.source}
                    </dd>
                  </>
                ) : null}
                {why.provenance.category ? (
                  <>
                    <dt className="text-text-secondary">{t("Category")}</dt>
                    <dd className="text-text-primary">
                      {why.provenance.category}
                    </dd>
                  </>
                ) : null}
                {why.provenance.tags.length > 0 ? (
                  <>
                    <dt className="text-text-secondary">{t("Tags")}</dt>
                    <dd className="flex flex-wrap gap-1">
                      {why.provenance.tags.map((tag) => (
                        <Badge key={tag} tone="neutral">
                          #{tag}
                        </Badge>
                      ))}
                    </dd>
                  </>
                ) : null}
                {why.provenance.routineName ? (
                  <>
                    <dt className="text-text-secondary">{t("Routine")}</dt>
                    <dd className="text-text-primary">
                      {why.provenance.routineName}
                    </dd>
                  </>
                ) : null}
                {why.provenance.goalTitle ? (
                  <>
                    <dt className="text-text-secondary">{t("Goal")}</dt>
                    <dd className="text-text-primary">
                      {why.provenance.goalTitle}
                    </dd>
                  </>
                ) : null}
                {why.provenance.runTitle ? (
                  <>
                    <dt className="text-text-secondary">{t("Run")}</dt>
                    <dd className="text-text-primary">
                      {why.provenance.runTitle}
                    </dd>
                  </>
                ) : null}
                {why.provenance.threadTitle ? (
                  <>
                    <dt className="text-text-secondary">{t("Thread")}</dt>
                    <dd className="text-text-primary">
                      {why.provenance.threadTitle}
                    </dd>
                  </>
                ) : null}
              </dl>
              <div className="mt-1 flex justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={closeWhy}
                  className="h-9"
                >
                  {t("Close")}
                </Button>
              </div>
            </div>
          ) : null}
        </ModalDialog>
      ) : null}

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
          const post = menu.post;
          setMenu(null);
          if (id === "delete") {
            void deletePost(post);
          } else if (id === "why") {
            void openWhy(post);
          }
        }}
      />
    </div>
  );
}
