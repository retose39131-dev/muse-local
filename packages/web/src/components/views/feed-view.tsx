import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import type { FeedPostDto } from "@muse/shared";
import { useFeed } from "../../hooks/use-feed";
import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { FloatingMenu, menuPositionFromTrigger } from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";
import { MarkdownContent } from "../ui/markdown-content";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { DockedDiscussionPane } from "../common/docked-discussion-pane";
import { FeedGuidanceDialog } from "../common/feed-guidance-dialog";
import { FeedPost } from "../common/feed-post";
import { FeedPostMeta, formatFeedPostTime } from "../common/feed-post-meta";
import { FeedWhyDialog } from "../common/feed-why-dialog";
import { SideChatToggle } from "../common/side-chat-toggle";
import { WorkspaceHeader } from "../common/workspace-header";

export function FeedView({
  sideChatOpen = false,
  onToggleSideChat,
}: {
  sideChatOpen?: boolean;
  onToggleSideChat?: () => void;
} = {}) {
  const { t, locale } = useI18n();
  const {
    promptDraft, setPromptDraft, editingPrompt, setEditingPrompt,
    cancelPromptEdit, savePrompt, savingPrompt, posts, loading, error,
    toggleLike, deletePost, why, openWhy, closeWhy, discuss, openDiscuss,
    closeDiscuss, discussQuoteDismissed, dismissDiscussQuote,
    discussDraft, setDiscussDraft, submitDiscussDraft,
  } = useFeed();
  const [menu, setMenu] = useState<{
    post: FeedPostDto;
    position: { x: number; y: number };
  } | null>(null);

  return (
    <div data-testid="feed-view" className="flex min-h-full w-full">
      <DockedDiscussionPane
        open={discuss !== null}
        onClose={closeDiscuss}
        targetTitle={discuss?.post.title ?? null}
        targetSummary={
          discuss ? discuss.post.summary || discuss.post.content : null
        }
        messages={discuss?.messages ?? []}
        loading={discuss?.loading ?? false}
        sending={discuss?.sending ?? false}
        error={discuss?.error ?? null}
        quoteDismissed={discussQuoteDismissed}
        onDismissQuote={dismissDiscussQuote}
        draft={discussDraft}
        onDraftChange={setDiscussDraft}
        onSubmit={submitDiscussDraft}
        inputId="feed-dock-composer"
        formTestId="feed-dock-composer-form"
        messageTestId="feed-dock-message"
      />

      <div
        className={cn(
          "min-w-0 flex-1 overflow-y-auto",
          discuss !== null && "max-md:hidden",
        )}
      >
        {onToggleSideChat ? (
          <SideChatToggle open={sideChatOpen} onToggle={onToggleSideChat} />
        ) : null}
        <div
          data-testid="feed-content"
          className="mx-auto w-full max-w-[768px] px-6 pb-28 pt-6 md:pl-16 md:pr-8"
        >
          <WorkspaceHeader
            title={t("Feed")}
            actions={
              <IconButton
                icon={SlidersHorizontal}
                label={t("Feed instructions")}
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
                meta={
                  <FeedPostMeta
                    source={post.source}
                    category={post.category}
                    tags={post.tags}
                    url={post.url}
                  />
                }
                timeLabel={formatFeedPostTime(post.createdAt, locale)}
                liked={post.liked}
                likeLabel={t("Like")}
                discussLabel={t("Discuss")}
                moreLabel={t("More options")}
                onLike={() => void toggleLike(post)}
                onDiscuss={() => {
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
        title={t("Feed instructions")}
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

      <FeedWhyDialog
        open={why !== null}
        postTitle={why?.post.title ?? ""}
        provenance={why?.provenance ?? null}
        loading={why?.loading ?? false}
        error={why?.error ?? null}
        onClose={closeWhy}
      />

      <FloatingMenu
        position={menu?.position ?? null}
        onClose={() => setMenu(null)}
        items={[
          {
            id: "why",
            label: t("Why I created this"),
            testId: "feed-post-menu-why",
          },
          {
            id: "delete",
            label: t("Delete"),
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
