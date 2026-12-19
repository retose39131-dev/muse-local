import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ArtifactDto,
  AttachmentDto,
  MainChatStateResponse,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { LibraryView } from "../src/components/views/library-view";
import { ArtifactPreviewModal } from "../src/components/artifact-preview";
import { AttachmentGallery } from "../src/components/common/attachment-gallery";
import { MainChatView } from "../src/components/views/main-chat-view";
import { useLibrary } from "../src/hooks/use-library";
import { attachmentRawUrl } from "../src/lib/urls";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

const SPACE: ArtifactDto = {
  id: "space-31",
  title: "专注空间",
  fileName: "focus.html",
  kind: "code",
  mimeType: "text/html",
  size: 120,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-18T10:00:00.000Z",
};

const DOC: ArtifactDto = {
  id: "doc-31",
  title: "周报",
  fileName: "weekly.md",
  kind: "markdown",
  mimeType: "text/markdown",
  size: 80,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-17T10:00:00.000Z",
};

const AUDIO: ArtifactDto = {
  id: "audio-31",
  title: "晨间播客",
  fileName: "morning.mp3",
  kind: "audio",
  mimeType: "audio/mpeg",
  size: 2048,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-16T10:00:00.000Z",
};

const VIDEO: ArtifactDto = {
  id: "video-31",
  title: "演示视频",
  fileName: "demo.mp4",
  kind: "video",
  mimeType: "video/mp4",
  size: 4096,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-15T10:00:00.000Z",
};

function cardIds(): string[] {
  return screen
    .getAllByTestId("library-artifact-card")
    .map((card) => card.getAttribute("data-artifact-id") ?? "");
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 31 Library titles, filters and search", () => {
  it("matches the Spaces title and filter, labels All artifacts distinctly and removes duplicate toolbar clutter", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ artifacts: [SPACE, DOC, AUDIO, VIDEO] })),
    );
    const { unmount } = render(
      <LibraryView filter="web" onSendPrompt={() => undefined} />,
      { wrapper },
    );
    expect(screen.getByRole("heading", { name: "空间" })).toBeTruthy();
    expect(screen.getByTestId("library-create-button").textContent).toContain(
      "创建空间",
    );
    await waitFor(() => expect(cardIds()).toEqual([SPACE.id]));
    expect(screen.queryByTestId("library-search")).toBeNull();
    expect(screen.queryByTestId("library-kind-filter")).toBeNull();
    expect(screen.queryByTestId("library-refresh")).toBeNull();
    unmount();

    render(<LibraryView filter="all" onSendPrompt={() => undefined} />, {
      wrapper,
    });
    expect(screen.getByRole("heading", { name: "全部产物" })).toBeTruthy();
    await waitFor(() => expect(cardIds()).toHaveLength(4));
    expect(
      screen
        .getAllByTestId("library-artifact-card")
        .some((card) => card.getAttribute("data-kind") === "audio"),
    ).toBe(true);
  });

  it("filters cards immediately from the externally wired sidebar search value", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ artifacts: [SPACE, DOC, AUDIO, VIDEO] })),
    );
    render(
      <LibraryView filter="all" search="周报" onSendPrompt={() => undefined} />,
      { wrapper },
    );
    await waitFor(() => expect(cardIds()).toEqual([DOC.id]));
  });
});

describe("Ticket 31 Library multi-select and sorting", () => {
  it("supports select mode, card toggling without preview, select-all and confirmed batch delete", async () => {
    let artifacts = [SPACE, DOC];
    const deletes: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/artifacts") && (init?.method ?? "GET") === "GET") {
          return jsonResponse({ artifacts });
        }
        if (url.startsWith("/api/artifacts/") && init?.method === "DELETE") {
          const id = url.slice("/api/artifacts/".length);
          deletes.push(id);
          artifacts = artifacts.filter((item) => item.id !== id);
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(<LibraryView filter="all" onSendPrompt={() => undefined} />, {
      wrapper,
    });
    await waitFor(() => expect(cardIds()).toHaveLength(2));
    fireEvent.click(screen.getByTestId("library-select-toggle"));
    expect(screen.getAllByTestId("library-artifact-checkbox")).toHaveLength(2);
    const batchBar = screen.getByTestId("library-batch-bar");
    expect(batchBar.textContent).toContain("已选 0 项");

    const firstCard = screen.getAllByTestId("library-artifact-card")[0]!;
    fireEvent.click(firstCard);
    expect(screen.getByTestId("library-batch-bar-count").textContent).toContain(
      "已选 1 项",
    );
    expect(screen.queryByTestId("artifact-preview-modal")).toBeNull();

    fireEvent.click(screen.getByTestId("library-batch-bar-select-all"));
    expect(screen.getByTestId("library-batch-bar-count").textContent).toContain(
      "已选 2 项",
    );
    expect(screen.getByTestId("library-batch-bar-select-all").textContent).toContain(
      "取消全选",
    );
    fireEvent.click(screen.getByTestId("library-batch-bar-select-all"));
    expect(screen.getByTestId("library-batch-bar-count").textContent).toContain(
      "已选 0 项",
    );

    fireEvent.click(screen.getByTestId("library-batch-bar-select-all"));
    fireEvent.click(screen.getByTestId("library-batch-bar-delete"));
    const dialog = await screen.findByTestId("library-batch-delete-dialog");
    expect(dialog.textContent).toContain("删除 2 个产物");
    fireEvent.click(screen.getByTestId("library-batch-delete-dialog-confirm"));
    await waitFor(() => expect(deletes).toHaveLength(2));
    expect(deletes).toEqual(expect.arrayContaining([SPACE.id, DOC.id]));
    await waitFor(() => expect(screen.getByTestId("library-empty")).toBeTruthy());
  });

  it("sorts by newest, oldest, name A-Z, name Z-A and file size", async () => {
    const oldest = { ...DOC, id: "oldest", title: "Zeta", size: 300, createdAt: "2026-01-01T00:00:00.000Z" };
    const middle = { ...DOC, id: "middle", title: "Alpha", size: 500, createdAt: "2026-06-01T00:00:00.000Z" };
    const newest = { ...DOC, id: "newest", title: "Beta", size: 100, createdAt: "2026-12-01T00:00:00.000Z" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ artifacts: [oldest, middle, newest] }),
      ),
    );
    render(<LibraryView filter="all" onSendPrompt={() => undefined} />, {
      wrapper,
    });
    await waitFor(() =>
      expect(cardIds()).toEqual(["newest", "middle", "oldest"]),
    );

    const chooseSort = async (mode: string) => {
      fireEvent.click(screen.getByTestId("library-sort"));
      fireEvent.click(await screen.findByTestId(`library-sort-${mode}`));
    };

    await chooseSort("oldest");
    expect(cardIds()).toEqual(["oldest", "middle", "newest"]);
    await chooseSort("name-asc");
    expect(cardIds()).toEqual(["middle", "newest", "oldest"]);
    await chooseSort("name-desc");
    expect(cardIds()).toEqual(["oldest", "newest", "middle"]);
    await chooseSort("size");
    expect(cardIds()).toEqual(["middle", "oldest", "newest"]);
    await chooseSort("newest");
    expect(cardIds()).toEqual(["newest", "middle", "oldest"]);
  });
});

describe("Ticket 31 audio/video artifact previews and fullscreen Space mode", () => {
  it("renders native controls for audio and video artifacts", () => {
    const audio = render(
      <ArtifactPreviewModal artifact={AUDIO} onClose={() => undefined} />,
      { wrapper },
    );
    const audioWrap = screen.getByTestId("artifact-preview-audio");
    const audioElement = audioWrap.querySelector("audio");
    expect(audioElement).toBeTruthy();
    expect(audioElement?.hasAttribute("controls")).toBe(true);
    expect(audioElement?.getAttribute("src")).toBe(
      "/api/artifacts/audio-31/content",
    );
    audio.unmount();

    render(<ArtifactPreviewModal artifact={VIDEO} onClose={() => undefined} />, {
      wrapper,
    });
    const videoElement = screen.getByTestId("artifact-preview-video");
    expect(videoElement.tagName).toBe("VIDEO");
    expect(videoElement.hasAttribute("controls")).toBe(true);
    expect(videoElement.getAttribute("src")).toBe(
      "/api/artifacts/video-31/content",
    );
  });

  it("expands an interactive HTML Space preview into fullscreen", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/artifacts/space-31/content") {
          return new Response("<!doctype html><html><body>Space</body></html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <ArtifactPreviewModal artifact={SPACE} onClose={() => undefined} />,
      { wrapper },
    );
    const frame = await screen.findByTestId("artifact-preview-html");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    const button = screen.getByTestId("artifact-preview-fullscreen");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.textContent).toContain("退出全屏");
    const panel = screen
      .getByTestId("artifact-preview-modal")
      .querySelector("section");
    expect(panel?.className).toContain("w-[calc(100vw-1rem)]");
    expect(screen.getByTestId("artifact-preview-html").getAttribute("sandbox")).toBe(
      "allow-scripts",
    );
  });
});

describe("Ticket 31 attachment gallery and MainChatView rich previews", () => {
  const attachments: AttachmentDto[] = [
    {
      id: "img-1",
      threadId: "main",
      messageId: 1,
      name: "photo.png",
      workspacePath: "attachments/img-1-photo.png",
      mimeType: "image/png",
      size: 1234,
      createdAt: "2026-12-18T10:00:00.000Z",
    },
    {
      id: "aud-1",
      threadId: "main",
      messageId: 1,
      name: "note.mp3",
      workspacePath: "attachments/aud-1-note.mp3",
      mimeType: "audio/mpeg",
      size: 2345,
      createdAt: "2026-12-18T10:00:00.000Z",
    },
    {
      id: "vid-1",
      threadId: "main",
      messageId: 1,
      name: "clip.mp4",
      workspacePath: "attachments/vid-1-clip.mp4",
      mimeType: "video/mp4",
      size: 3456,
      createdAt: "2026-12-18T10:00:00.000Z",
    },
    {
      id: "file-1",
      threadId: "main",
      messageId: 1,
      name: "notes.pdf",
      workspacePath: "attachments/file-1-notes.pdf",
      mimeType: "application/pdf",
      size: 456,
      createdAt: "2026-12-18T10:00:00.000Z",
    },
  ];

  it("renders image thumbnails with a lightbox, audio/video controls and downloadable files", async () => {
    render(<AttachmentGallery attachments={attachments} />, { wrapper });
    const items = screen.getAllByTestId("message-attachment");
    expect(items.map((item) => item.getAttribute("data-attachment-kind"))).toEqual([
      "image",
      "audio",
      "video",
      "file",
    ]);
    const image = screen.getByTestId("message-attachment-image");
    expect(image.getAttribute("src")).toBe(attachmentRawUrl("img-1"));
    fireEvent.click(image.closest("button")!);
    expect(await screen.findByTestId("attachment-lightbox")).toBeTruthy();
    expect(
      screen.getByTestId("attachment-lightbox-image").getAttribute("src"),
    ).toBe("/api/attachments/img-1/raw");
    expect(
      screen.getByTestId("attachment-lightbox-download").getAttribute("href"),
    ).toBe("/api/attachments/img-1/raw?download=1");
    fireEvent.click(screen.getByTestId("attachment-lightbox-close"));
    expect(screen.queryByTestId("attachment-lightbox")).toBeNull();

    const audio = screen.getByTestId("message-attachment-audio");
    expect(audio.tagName).toBe("AUDIO");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("src")).toBe("/api/attachments/aud-1/raw");
    const video = screen.getByTestId("message-attachment-video");
    expect(video.tagName).toBe("VIDEO");
    expect(video.hasAttribute("controls")).toBe(true);
    expect(video.getAttribute("src")).toBe("/api/attachments/vid-1/raw");
    const file = screen
      .getAllByTestId("message-attachment")
      .find((item) => item.getAttribute("data-attachment-kind") === "file");
    expect(file?.tagName).toBe("A");
    expect(file?.getAttribute("href")).toBe(
      "/api/attachments/file-1/raw?download=1",
    );
  });

  it("renders rich attachment previews inside MainChatView message bubbles", async () => {
    const state: MainChatStateResponse = {
      thread: {
        id: "main",
        kind: "main",
        title: "主聊天",
        pinned: false,
        titleManuallySet: false,
        archived: false,
        lastReadAt: null,
        unreadCount: 0,
        createdAt: "2026-12-18T09:00:00.000Z",
        updatedAt: "2026-12-18T10:00:00.000Z",
      },
      messages: [
        {
          id: 1,
          threadId: "main",
          role: "owner",
          content: "看看这些附件",
          status: "complete",
          runId: "run-1",
          inputTokens: 10,
          outputTokens: 0,
          options: [],
          selectedOption: null,
          selectedOptionAt: null,
          replyToMessageId: null,
          replyTo: null,
          reactions: [],
          attachments,
          createdAt: "2026-12-18T10:00:00.000Z",
          updatedAt: "2026-12-18T10:00:00.000Z",
        },
      ],
      activeRun: null,
      latestRun: null,
      approvals: [],
      artifacts: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") return jsonResponse(state);
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({
            browser: {
              available: false,
              activeRunId: null,
              activeThreadId: null,
              url: "",
              title: "",
              takeoverLocked: false,
              takeoverThreadId: null,
              takeoverRunId: null,
              tabs: [],
              vncPath: "/api/browser/vnc",
            },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(<MainChatView threadId="main" />, { wrapper });
    const bubble = await screen.findByTestId("chat-message");
    await waitFor(() =>
      expect(within(bubble).getByTestId("message-attachment-image")).toBeTruthy(),
    );
    expect(within(bubble).getByTestId("message-attachment-audio")).toBeTruthy();
    expect(within(bubble).getByTestId("message-attachment-video")).toBeTruthy();
    fireEvent.click(within(bubble).getByTestId("message-attachment-image"));
    expect(await screen.findByTestId("attachment-lightbox")).toBeTruthy();
  });
});

describe("Ticket 31 Library realtime artifact.updated refresh", () => {
  class FakeWebSocket {
    static instances: FakeWebSocket[] = [];
    url: string;
    readyState = 1;
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    constructor(url: string) {
      this.url = url;
      FakeWebSocket.instances.push(this);
    }
    close() {
      this.readyState = 3;
    }
    emit(payload: unknown) {
      this.onmessage?.({ data: JSON.stringify(payload) });
    }
  }

  it("reloads Library artifacts when artifact.updated arrives", async () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    let artifacts = [{ ...DOC, title: "旧标题" }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ artifacts })),
    );
    const { result } = renderHook(() => useLibrary("all"), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.visible[0]?.title).toBe("旧标题");
    artifacts = [{ ...DOC, title: "新标题" }];
    act(() => {
      FakeWebSocket.instances[0]!.emit({
        type: "artifact.updated",
        threadId: "main",
        artifact: artifacts[0],
      });
    });
    await waitFor(() =>
      expect(result.current.visible[0]?.title).toBe("新标题"),
    );
  });
});
