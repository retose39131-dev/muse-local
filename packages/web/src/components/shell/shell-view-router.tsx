import type { ArtifactDto } from "@muse/shared";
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
  browserOpenNonce: number;
  onBrowserOpenNonceConsumed: () => void;
  pendingSend: { id: number; threadId: string; text: string } | null;
  onPendingSendConsumed: () => void;
  onBrowserDockChange: (visible: boolean) => void;
  onOpenActivity: () => void;
  libraryFilter: LibraryFilter;
  librarySearch: string;
  pendingArtifact: ArtifactDto | null;
  onOpenArtifactHandled: () => void;
  onSendPrompt: (text: string, threadId?: string) => void;
  pendingSystemFile: string | null;
  onOpenFileHandled: () => void;
  onSystemDocumentChange: (path: string | null) => void;
  pendingGoal: string | null;
  onFocusGoalHandled: () => void;
}

export function ShellViewRouter({
  activeView,
  activeThreadId,
  assistantOpen,
  browserOpenNonce,
  onBrowserOpenNonceConsumed,
  pendingSend,
  onPendingSendConsumed,
  onBrowserDockChange,
  onOpenActivity,
  libraryFilter,
  librarySearch,
  pendingArtifact,
  onOpenArtifactHandled,
  onSendPrompt,
  pendingSystemFile,
  onOpenFileHandled,
  onSystemDocumentChange,
  pendingGoal,
  onFocusGoalHandled,
}: ShellViewRouterProps) {
  const chatProps = {
    threadId: activeThreadId,
    assistantOpen,
    browserOpenNonce,
    onBrowserOpenNonceConsumed,
    onBrowserDockChange,
    onOpenActivity,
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
        openArtifact={pendingArtifact}
        onOpenArtifactHandled={onOpenArtifactHandled}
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
    return <FeedView onSendPrompt={(prompt) => onSendPrompt(prompt)} />;
  }

  if (activeView === "ideas") {
    return <IdeasView onSendPrompt={(prompt) => onSendPrompt(prompt)} />;
  }

  if (activeView === "goals") {
    return (
      <GoalsView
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
