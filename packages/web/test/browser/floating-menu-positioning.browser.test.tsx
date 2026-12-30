import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessageDto } from "@muse/shared";
import { ChatMessageActions } from "../../src/components/views/main-chat/chat-message-actions";
import { LocaleProvider } from "../../src/lib/i18n";

afterEach(() => {
  cleanup();
});

const SAMPLE_MESSAGE: ChatMessageDto = {
  id: 42,
  threadId: "main",
  runId: "run-1",
  role: "assistant",
  content: "Hello from Muse",
  status: "complete",
  replyTo: null,
  attachments: [],
  options: [],
  selectedOption: null,
  reactions: [],
  inputTokens: 0,
  outputTokens: 0,
  createdAt: "2026-12-30T00:00:00.000Z",
};

describe("FloatingMenu & EmojiPicker positioning under transformed ancestors (real browser)", () => {
  it("anchors the message more-options menu directly beneath its trigger even inside a transformed animate-fade-up bubble", async () => {
    render(
      <LocaleProvider>
        <div
          style={{
            position: "relative",
            width: "1200px",
            height: "700px",
          }}
        >
          {/* Transformed ancestor matching .animate-fade-up on ChatMessageBubble */}
          <div
            data-testid="transformed-bubble-wrapper"
            className="animate-fade-up"
            style={{
              position: "absolute",
              left: "360px",
              top: "180px",
              width: "420px",
              transform: "translateY(0px)",
              display: "flex",
              justifyContent: "flex-end",
            }}
          >
            <ChatMessageActions
              message={SAMPLE_MESSAGE}
              isOwner={false}
              copied={false}
              onReply={vi.fn()}
              onCopy={vi.fn()}
              onToggleReaction={vi.fn()}
              onDeleteMessage={vi.fn()}
            />
          </div>
        </div>
      </LocaleProvider>,
    );

    const moreButton = screen.getByRole("button", { name: "更多选项" });
    const triggerRect = moreButton.getBoundingClientRect();
    expect(triggerRect.left).toBeGreaterThan(300);
    expect(triggerRect.top).toBeGreaterThan(150);

    fireEvent.click(moreButton);
    const menu = await screen.findByTestId("message-more-menu");

    await waitFor(() => {
      const menuRect = menu.getBoundingClientRect();
      // Menu must stay anchored right next to the trigger button, never offset by the transformed ancestor's coordinates.
      expect(Math.abs(menuRect.right - triggerRect.right)).toBeLessThan(28);
      expect(Math.abs(menuRect.top - (triggerRect.bottom + 4))).toBeLessThan(28);
    });

    // Dismiss and verify EmojiPicker is also anchored directly beneath its trigger.
    fireEvent.keyDown(menu, { key: "Escape" });
    const moodButton = screen.getByRole("button", { name: "留下心情" });
    const moodRect = moodButton.getBoundingClientRect();
    fireEvent.click(moodButton);
    const picker = await screen.findByTestId("emoji-picker");
    await waitFor(() => {
      const pickerRect = picker.getBoundingClientRect();
      expect(Math.abs(pickerRect.top - (moodRect.bottom + 6))).toBeLessThan(28);
      expect(pickerRect.right).toBeLessThanOrEqual(moodRect.right + 80);
    });
  });
});
