import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { ArtifactDto, AttachmentDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { Shell } from "../../src/components/shell";
import { ArtifactPreviewModal } from "../../src/components/artifact-preview";
import { AttachmentGallery } from "../../src/components/common/attachment-gallery";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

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
    queueMicrotask(() => this.onopen?.());
  }
  close() {
    this.readyState = 3;
  }
}

const SPACE: ArtifactDto = {
  id: "space-b31",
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
  id: "doc-b31",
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
  id: "audio-b31",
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
  id: "video-b31",
  title: "演示视频",
  fileName: "demo.mp4",
  kind: "video",
  mimeType: "video/mp4",
  size: 4096,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-15T10:00:00.000Z",
};

const HTML_SPACE =
  "<!doctype html><html><body><h1>Focus Space</h1><script>document.body.dataset.ready='yes'</script></body></html>";

const PROFILE = {
  name: "Phoenix",
  locale: "zh-CN",
  avatar: { kind: "preset", preset: "phoenix", url: null },
  updatedAt: "2026-12-18T10:00:00.000Z",
};

function stubShellFetch(artifacts: ArtifactDto[] = [SPACE, DOC, AUDIO, VIDEO]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/artifacts") && url.includes("/content")) {
        if (url.includes(SPACE.id)) {
          return new Response(HTML_SPACE, {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        if (url.includes(DOC.id)) {
          return new Response("# 周报\n\n本周进展顺利", {
            status: 200,
            headers: { "content-type": "text/markdown" },
          });
        }
        return new Response("", { status: 200 });
      }
      if (url.startsWith("/api/artifacts")) {
        return jsonResponse({ artifacts });
      }
      if (url.startsWith("/api/threads")) return jsonResponse({ threads: [] });
      if (url === "/api/system/overview") {
        return jsonResponse({
          version: "test",
          sandbox: { status: "online" },
          vault: { unlocked: true },
        });
      }
      if (url === "/api/assistant/profile") {
        return jsonResponse({ profile: PROFILE });
      }
      if (url === "/api/assistant/status") {
        return jsonResponse({
          status: "connected",
          profile: PROFILE,
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: "2026-12-18T10:00:00.000Z",
        });
      }
      if (url === "/api/assistant/soul") {
        return jsonResponse({
          soulMarkdown: "# SOUL",
          updatedAt: "2026-12-18T10:00:00.000Z",
        });
      }
      if (url === "/api/connectors/mcp") {
        return jsonResponse({ servers: [] });
      }
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
      if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
      if (url === "/api/browser/state" || url.startsWith("/api/browser/state?")) {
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
      if (url === "/api/system/activity") {
        return jsonResponse({ pendingApprovals: 0, activeRuns: [] });
      }
      if (url === "/api/system-files") return jsonResponse({ files: [] });
      if (url === "/api/connectors") return jsonResponse({ connectors: [] });
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("Ticket 31 Library in a real browser", () => {
  it("defaults the Library rail entry to Spaces and wires sidebar search, sort and multi-select", async () => {
    await page.viewport(1280, 900);
    stubShellFetch();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    render(
      <LocaleProvider>
        <Shell
          session={{
            authenticated: true,
            owner: { id: 1, createdAt: "2026-12-18T10:00:00.000Z" },
          }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );
    fireEvent.click(await screen.findByTestId("rail-library"));
    expect(await screen.findByRole("heading", { name: "空间" })).toBeTruthy();
    await waitFor(() => {
      const cards = screen.getAllByTestId("library-artifact-card");
      expect(cards.map((card) => card.getAttribute("data-artifact-id"))).toEqual([
        SPACE.id,
      ]);
    });

    fireEvent.click(screen.getByTestId("library-filter-all"));
    expect(await screen.findByRole("heading", { name: "全部产物" })).toBeTruthy();
    await waitFor(() =>
      expect(screen.getAllByTestId("library-artifact-card")).toHaveLength(4),
    );

    const search = screen.getByTestId("library-sidebar-search");
    fireEvent.change(search, { target: { value: "周报" } });
    await waitFor(() => {
      const cards = screen.getAllByTestId("library-artifact-card");
      expect(cards.map((card) => card.getAttribute("data-artifact-id"))).toEqual([
        DOC.id,
      ]);
    });
    fireEvent.change(search, { target: { value: "" } });
    await waitFor(() =>
      expect(screen.getAllByTestId("library-artifact-card")).toHaveLength(4),
    );

    const cardIds = () =>
      screen
        .getAllByTestId("library-artifact-card")
        .map((card) => card.getAttribute("data-artifact-id"));
    fireEvent.click(screen.getByTestId("library-sort"));
    fireEvent.click(await screen.findByTestId("library-sort-size"));
    await waitFor(() =>
      expect(cardIds()).toEqual([VIDEO.id, AUDIO.id, SPACE.id, DOC.id]),
    );

    fireEvent.click(screen.getByTestId("library-select-toggle"));
    await waitFor(() =>
      expect(screen.getAllByTestId("library-artifact-checkbox")).toHaveLength(4),
    );
    const firstCard = screen.getAllByTestId("library-artifact-card")[0]!;
    fireEvent.click(firstCard);
    expect(screen.getByTestId("library-batch-bar-count").textContent).toContain(
      "已选 1 项",
    );
    expect(screen.queryByTestId("artifact-preview-modal")).toBeNull();
    fireEvent.click(screen.getByTestId("library-batch-bar-select-all"));
    expect(screen.getByTestId("library-batch-bar-count").textContent).toContain(
      "已选 4 项",
    );
    fireEvent.click(screen.getByTestId("library-batch-bar-delete"));
    const dialog = await screen.findByTestId("library-batch-delete-dialog");
    expect(dialog.textContent).toContain("删除 4 个产物");
    fireEvent.click(screen.getByTestId("library-batch-delete-dialog-cancel"));
    await waitFor(() =>
      expect(screen.queryByTestId("library-batch-delete-dialog")).toBeNull(),
    );
    const libraryRoot = screen.getByTestId("library-view");
    expect(libraryRoot.scrollWidth).toBeLessThanOrEqual(
      libraryRoot.clientWidth + 1,
    );
  });
});

describe("Ticket 31 media previews in a real browser", () => {
  it("plays audio/video artifacts, expands HTML Spaces fullscreen and opens image attachment lightbox", async () => {
    await page.viewport(1280, 900);
    stubShellFetch();
    const audioView = render(
      <ArtifactPreviewModal artifact={AUDIO} onClose={() => undefined} />,
      { wrapper: LocaleProvider },
    );
    const audio = screen
      .getByTestId("artifact-preview-audio")
      .querySelector("audio")!;
    expect(audio.controls).toBe(true);
    expect(audio.getBoundingClientRect().width).toBeGreaterThan(200);
    audioView.unmount();

    const videoView = render(
      <ArtifactPreviewModal artifact={VIDEO} onClose={() => undefined} />,
      { wrapper: LocaleProvider },
    );
    const video = screen.getByTestId("artifact-preview-video") as HTMLVideoElement;
    expect(video.controls).toBe(true);
    expect(video.getBoundingClientRect().width).toBeGreaterThan(200);
    videoView.unmount();

    render(<ArtifactPreviewModal artifact={SPACE} onClose={() => undefined} />, {
      wrapper: LocaleProvider,
    });
    const frame = await screen.findByTestId("artifact-preview-html");
    await waitFor(() =>
      expect(frame.getAttribute("srcdoc")).toContain("Focus Space"),
    );
    const before = frame.getBoundingClientRect().width;
    fireEvent.click(screen.getByTestId("artifact-preview-fullscreen"));
    await waitFor(() => {
      const after = screen.getByTestId("artifact-preview-html").getBoundingClientRect();
      expect(after.width).toBeGreaterThan(before);
      expect(after.height).toBeGreaterThan(500);
    });
    expect(
      screen.getByTestId("artifact-preview-html").getAttribute("sandbox"),
    ).toBe("allow-scripts");
  });

  it("renders native media controls and image lightbox in chat attachments", async () => {
    await page.viewport(1280, 900);
    const attachments: AttachmentDto[] = [
      {
        id: "img-b31",
        threadId: "main",
        messageId: 1,
        name: "photo.png",
        workspacePath: "attachments/img-b31-photo.png",
        mimeType: "image/png",
        size: 1200,
        createdAt: "2026-12-18T10:00:00.000Z",
      },
      {
        id: "aud-b31",
        threadId: "main",
        messageId: 1,
        name: "note.mp3",
        workspacePath: "attachments/aud-b31-note.mp3",
        mimeType: "audio/mpeg",
        size: 2400,
        createdAt: "2026-12-18T10:00:00.000Z",
      },
      {
        id: "vid-b31",
        threadId: "main",
        messageId: 1,
        name: "clip.mp4",
        workspacePath: "attachments/vid-b31-clip.mp4",
        mimeType: "video/mp4",
        size: 3600,
        createdAt: "2026-12-18T10:00:00.000Z",
      },
    ];
    render(<AttachmentGallery attachments={attachments} />, {
      wrapper: LocaleProvider,
    });
    const audio = screen.getByTestId("message-attachment-audio") as HTMLAudioElement;
    expect(audio.controls).toBe(true);
    expect(audio.getBoundingClientRect().width).toBeGreaterThan(180);
    const video = screen.getByTestId("message-attachment-video") as HTMLVideoElement;
    expect(video.controls).toBe(true);
    expect(video.getBoundingClientRect().width).toBeGreaterThan(180);
    fireEvent.click(screen.getByTestId("message-attachment-image"));
    const lightbox = await screen.findByTestId("attachment-lightbox");
    expect(
      lightbox.querySelector("section")?.getBoundingClientRect().width,
    ).toBeGreaterThan(400);
    expect(await screen.findByTestId("attachment-lightbox-image")).toBeTruthy();
    expect(
      screen
        .getByTestId("attachment-lightbox-download")
        .getAttribute("href"),
    ).toBe("/api/attachments/img-b31/raw?download=1");
  });
});
