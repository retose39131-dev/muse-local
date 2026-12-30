import type { ArtifactDto, AssistantStatusResponse, SystemOverviewResponse, ThreadDto } from "@muse/shared";
import { isHtmlArtifact } from "../../lib/artifacts";
import { queueRoutineEditDraft } from "../../lib/routine-edit-draft";
import type { AccentColor, Theme } from "../../lib/theme";
import { AssistantDrawer } from "../assistant-drawer";
import { CommandPalette } from "../command-palette";
import { SettingsModal, type SettingsTab } from "../settings/settings-modal";
import { ShortcutsModal } from "../shortcuts-modal";
import { ShellDiagnosticsModal } from "./shell-diagnostics-modal";

const NOOP = () => undefined;

export interface ShellOverlaysProps {
  ownerId: number;
  assistantOpen: boolean;
  browserDockVisible: boolean;
  drawerTabRequest: { tab: 0 | 1 | 2 | 3; nonce: number } | null;
  onDrawerActiveTabChange?: (tab: 0 | 1 | 2 | 3) => void;
  onCloseAssistant: () => void;
  onStatusChange: (status: AssistantStatusResponse | null) => void;
  onApprovalsChanged?: () => void;
  onOpenThread: (threadId: string) => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onOpenSystemFile: (path: string) => void;
  onSendPrompt: (prompt: string) => void;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  theme: Theme;
  onSetTheme: (theme: Theme) => void;
  accent: AccentColor;
  onSetAccent: (accent: AccentColor) => void;
  pendingMemoryOpen: boolean;
  onOpenMemoryManagerHandled: () => void;
  onCloseSettings: () => void;
  onOpenLibrary: () => void;
  onOpenSpaceById?: (spaceId: string) => void;
  onSignOut: () => void;
  paletteOpen: boolean;
  onClosePalette: () => void;
  threads: ThreadDto[];
  onOpenSpace: (artifact: ArtifactDto) => void;
  onOpenArtifactFromPalette: (artifact: ArtifactDto) => void;
  onOpenGoal: (goalId: string) => void;
  onOpenMemory: () => void;
  onOpenFeed?: () => void;
  onOpenIdeas?: () => void;
  shortcutsOpen: boolean;
  onCloseShortcuts: () => void;
  diagnosticsOpen: boolean;
  onCloseDiagnostics: () => void;
  overview: SystemOverviewResponse | null;
}

/**
 * Shell overlay stack: AssistantDrawer, SettingsModal, CommandPalette,
 * ShortcutsModal, and ShellDiagnosticsModal.
 */
export function ShellOverlays({
  ownerId,
  assistantOpen,
  browserDockVisible,
  drawerTabRequest,
  onDrawerActiveTabChange,
  onCloseAssistant,
  onStatusChange,
  onApprovalsChanged,
  onOpenThread,
  onOpenSettings,
  onOpenSystemFile,
  onSendPrompt,
  settingsOpen,
  settingsTab,
  theme,
  onSetTheme,
  accent,
  onSetAccent,
  pendingMemoryOpen,
  onOpenMemoryManagerHandled,
  onCloseSettings,
  onOpenLibrary,
  onOpenSpaceById,
  onSignOut,
  paletteOpen,
  onClosePalette,
  threads,
  onOpenSpace,
  onOpenArtifactFromPalette,
  onOpenGoal,
  onOpenMemory,
  onOpenFeed = NOOP,
  onOpenIdeas = NOOP,
  shortcutsOpen,
  onCloseShortcuts,
  diagnosticsOpen,
  onCloseDiagnostics,
  overview,
}: ShellOverlaysProps) {
  return (
    <>
      <AssistantDrawer
        open={assistantOpen}
        overlay={browserDockVisible}
        tabRequest={drawerTabRequest}
        onActiveTabChange={onDrawerActiveTabChange}
        onClose={onCloseAssistant}
        onOpenThread={onOpenThread}
        onOpenSettings={(tab) => onOpenSettings(tab ?? "general")}
        onStatusChange={onStatusChange}
        onApprovalsChanged={onApprovalsChanged}
        onOpenSystemFile={onOpenSystemFile}
        onSendPrompt={onSendPrompt}
      />

      {settingsOpen ? (
        <SettingsModal
          onClose={onCloseSettings}
          theme={theme}
          onSetTheme={onSetTheme}
          accent={accent}
          onSetAccent={onSetAccent}
          initialTab={settingsTab}
          openMemoryManager={pendingMemoryOpen}
          onOpenMemoryManagerHandled={onOpenMemoryManagerHandled}
          onOpenLibrary={onOpenLibrary}
          onOpenSpaceById={onOpenSpaceById}
          onSignOut={onSignOut}
        />
      ) : null}

      <CommandPalette
        open={paletteOpen}
        onClose={onClosePalette}
        threads={threads}
        onSelectThread={onOpenThread}
        onOpenSystemFile={onOpenSystemFile}
        onOpenArtifact={(artifact) => {
          if (isHtmlArtifact(artifact)) {
            onCloseSettings();
            onCloseAssistant();
            onOpenSpace(artifact);
          } else {
            onOpenArtifactFromPalette(artifact);
          }
        }}
        onOpenGoal={onOpenGoal}
        onOpenRoutine={(routineId) => {
          queueRoutineEditDraft(routineId);
          onOpenSettings("notifications");
        }}
        onOpenMemory={onOpenMemory}
        onOpenFeed={onOpenFeed}
        onOpenIdeas={onOpenIdeas}
      />

      {shortcutsOpen ? <ShortcutsModal onClose={onCloseShortcuts} /> : null}

      <ShellDiagnosticsModal
        open={diagnosticsOpen}
        onClose={onCloseDiagnostics}
        version={overview?.version ?? null}
        sandboxStatus={overview?.sandbox.status ?? null}
        ownerId={ownerId}
      />
    </>
  );
}
