import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import type { ViewId } from "../../lib/navigation";
import type { LibraryFilter } from "../../hooks/use-library";
import { FeedView } from "../views/feed-view";
import { GoalsView } from "../views/goals-view";
import { IdeasView } from "../views/ideas-view";
import { LibraryView } from "../views/library-view";
import { MainChatView } from "../views/main-chat-view";

export interface ShellViewRouterProps {
  activeView: ViewId;
  activeThreadId: string;
  assistantOpen: boolean;
  reviewActive?: boolean;
  globalPendingApprovalCount?: number;
  sideChatOpen?: boolean;
  onToggleSideChat?: () => void;
  browserOpenNonce: number;
  onBrowserOpenNonceConsumed: () => void;
  pendingSend: { id: number; threadId: string; text: string } | null;
  onPendingSendConsumed: () => void;
  onBrowserDockChange: (visible: boolean) => void;
  onOpenActivity: () => void;
  onOpenApprovals?: () => void;
  onOpenSpace?: (artifact: ArtifactDto) => void;
  onStartCreateSpace?: () => void;
  onIterateSpace?: (artifact: ArtifactDto) => void;
  onRenameSpace?: (artifactId: string, title: string) => Promise<ArtifactDto | null>;
  onChangeSpaceIcon?: (artifactId: string, icon: SpaceIconId) => Promise<ArtifactDto | null>;
  onTogglePinSpace?: (artifact: ArtifactDto) => Promise<ArtifactDto | null>;
  libraryFilter: LibraryFilter;
  librarySearch: string;
  pendingArtifact: ArtifactDto | null;
  onOpenArtifactHandled: () => void;
  onSendPrompt: (text: string, threadId?: string) => void;
  pendingSystemFile: string | null;
  onOpenFileHandled: () => void;
  onSystemDocumentChange: (path: string | null) => void;
  onArtifactDocumentOpenChange?: (open: boolean) => void;
  pendingGoal: string | null;
  onFocusGoalHandled: () => void;
}

export function ShellViewRouter({
  activeView,
  activeThreadId,
  assistantOpen,
  reviewActive = false,
  globalPendingApprovalCount = 0,
  sideChatOpen = false,
  onToggleSideChat,
  browserOpenNonce,
  onBrowserOpenNonceConsumed,
  pendingSend,
  onPendingSendConsumed,
  onBrowserDockChange,
  onOpenActivity,
  onOpenApprovals,
  onOpenSpace,
  onStartCreateSpace,
  onIterateSpace,
  onRenameSpace,
  onChangeSpaceIcon,
  onTogglePinSpace,
  libraryFilter,
  librarySearch,
  pendingArtifact,
  onOpenArtifactHandled,
  onSendPrompt,
  pendingSystemFile,
  onOpenFileHandled,
  onSystemDocumentChange,
  onArtifactDocumentOpenChange,
  pendingGoal,
  onFocusGoalHandled,
}: ShellViewRouterProps) {
  const chatProps = {
    threadId: activeThreadId,
    assistantOpen,
    reviewActive,
    globalPendingApprovalCount,
    browserOpenNonce,
    onBrowserOpenNonceConsumed,
    onBrowserDockChange,
    onOpenActivity,
    onOpenApprovals,
    onOpenSpace,
  };

  if (activeView === "main") {
    return (
      <MainChatView
        key={activeThreadId}
        {...chatProps}
        pendingSend={
          pendingSend && pendingSend.threadId === activeThreadId
            ? pendingSend
            : null
        }
        onPendingSendConsumed={onPendingSendConsumed}
      />
    );
  }

  if (activeView === "library") {
    return (
      <LibraryView
        filter={libraryFilter}
        search={librarySearch}
        sideChatOpen={sideChatOpen}
        openArtifact={pendingArtifact}
        onOpenArtifactHandled={onOpenArtifactHandled}
        onOpenSpace={onOpenSpace}
        onStartCreateSpace={onStartCreateSpace}
        onIterateSpace={onIterateSpace}
        onRenameSpace={onRenameSpace}
        onChangeSpaceIcon={onChangeSpaceIcon}
        onTogglePinSpace={onTogglePinSpace}
        onDocumentOpenChange={onArtifactDocumentOpenChange}
        onSendPrompt={(prompt) => onSendPrompt(prompt)}
        systemFiles={{
          openFilePath: pendingSystemFile,
          onOpenFileHandled,
          onDocumentChange: onSystemDocumentChange,
        }}
      />
    );
  }

  if (activeView === "feed") {
    return (
      <FeedView
        sideChatOpen={sideChatOpen}
        onToggleSideChat={onToggleSideChat}
      />
    );
  }

  if (activeView === "ideas") {
    return (
      <IdeasView
        sideChatOpen={sideChatOpen}
        onToggleSideChat={onToggleSideChat}
        onSendPrompt={(prompt) => onSendPrompt(prompt)}
      />
    );
  }

  if (activeView === "goals") {
    return (
      <GoalsView
        sideChatOpen={sideChatOpen}
        onToggleSideChat={onToggleSideChat}
        onSendPrompt={(prompt) => onSendPrompt(prompt)}
        focusGoalId={pendingGoal}
        onFocusGoalHandled={onFocusGoalHandled}
      />
    );
  }

  return (
    <MainChatView
      key={activeThreadId}
      {...chatProps}
      pendingSend={null}
      onPendingSendConsumed={() => undefined}
    />
  );
}
