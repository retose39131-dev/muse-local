import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AssistantProfileDto,
  GoogleWorkspaceConnectorDto,
} from "@muse/shared";
import { AssistantProfileHeader } from "../src/components/assistant/assistant-profile-header";
import {
  GoogleConnectorCard,
  GoogleOAuthGuide,
} from "../src/components/connectors/google-oauth-card";
import { LocaleProvider } from "../src/lib/i18n";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const MOCK_PROFILE: AssistantProfileDto = {
  name: "Muse",
  locale: "en",
  avatar: { kind: "preset", preset: "phoenix", url: null },
  updatedAt: "2026-12-29T00:00:00.000Z",
};

const MOCK_CONNECTOR: GoogleWorkspaceConnectorDto = {
  id: "google-workspace",
  name: "Google Workspace",
  configured: true,
  connected: true,
  needsReauth: false,
  status: "connected",
  clientIdMasked: "123456…apps.googleusercontent.com",
  redirectUri: "http://127.0.0.1:4310/api/connectors/google/callback",
  accountEmail: "owner@example.com",
  scopes: ["gmail.modify", "calendar"],
  connectedAt: "2026-12-29T00:00:00.000Z",
  accessTokenExpiresAt: "2026-12-29T01:00:00.000Z",
  lastRefreshAt: "2026-12-29T00:30:00.000Z",
  lastError: null,
};

function assertCleanInlineStartIcon(
  button: HTMLElement,
  { spinning }: { spinning: boolean },
) {
  const icon = button.querySelector("svg[data-icon='inline-start']");
  expect(
    icon,
    `${button.getAttribute("data-testid") ?? button.textContent} should render svg[data-icon="inline-start"]`,
  ).toBeTruthy();
  const className = icon?.getAttribute("class") ?? "";
  expect(className).not.toContain("size-3.5");
  expect(className).not.toContain("size-4");
  if (spinning) {
    expect(className).toContain("animate-spin");
  } else {
    expect(className).not.toContain("animate-spin");
  }
}

describe("Ticket 02 v17 AssistantProfileHeader & GoogleOAuthCard button-icon hygiene", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("renders clean aria-busy and data-icon='inline-start' states on AssistantProfileHeader save button without CJK leaks", () => {
    const avatarInputRef = createRef<HTMLInputElement>();
    const commonProps = {
      profile: MOCK_PROFILE,
      runningActivity: null,
      statusKind: "connected",
      statusLabel: "Connected",
      sandboxOnline: { label: "Sandbox online", dot: "bg-text-success" },
      editingProfile: true,
      setEditingProfile: vi.fn(),
      nameDraft: "Muse",
      setNameDraft: vi.fn(),
      profileNotice: null,
      avatarInputRef,
      handleNameSubmit: vi.fn(),
      handleAvatarFile: vi.fn(),
      saveProfile: vi.fn(),
    };

    const { container, rerender } = render(
      <LocaleProvider>
        <AssistantProfileHeader {...commonProps} profileBusy={false} />
      </LocaleProvider>,
    );

    const saveBtn = screen.getByTestId("assistant-profile-save") as HTMLButtonElement;
    expect(saveBtn.getAttribute("aria-busy")).toBe("false");
    expect(saveBtn.disabled).toBe(false);
    assertCleanInlineStartIcon(saveBtn, { spinning: false });
    expect(container.textContent ?? "").not.toMatch(CJK_RE);

    rerender(
      <LocaleProvider>
        <AssistantProfileHeader {...commonProps} profileBusy={true} />
      </LocaleProvider>,
    );

    const busySaveBtn = screen.getByTestId("assistant-profile-save") as HTMLButtonElement;
    expect(busySaveBtn.getAttribute("aria-busy")).toBe("true");
    expect(busySaveBtn.disabled).toBe(true);
    assertCleanInlineStartIcon(busySaveBtn, { spinning: true });
    expect(container.textContent ?? "").not.toMatch(CJK_RE);
  });

  it("renders clean aria-busy and data-icon='inline-start' states on GoogleOAuthGuide and GoogleConnectorCard without CJK leaks", () => {
    const commonGuideProps = {
      connector: MOCK_CONNECTOR,
      redirectUri: MOCK_CONNECTOR.redirectUri,
      clientId: "client-id",
      clientSecret: "client-secret",
      onClientIdChange: vi.fn(),
      onClientSecretChange: vi.fn(),
      onRedirectUriChange: vi.fn(),
      onSubmit: vi.fn(),
    };

    const { container, rerender } = render(
      <LocaleProvider>
        <GoogleConnectorCard
          connector={MOCK_CONNECTOR}
          busy={null}
          onDisconnect={vi.fn()}
        />
        <GoogleOAuthGuide {...commonGuideProps} busy={null} />
      </LocaleProvider>,
    );

    const saveBtn = screen.getByTestId("google-save-credentials") as HTMLButtonElement;
    expect(saveBtn.getAttribute("aria-busy")).toBe("false");
    expect(saveBtn.disabled).toBe(false);
    assertCleanInlineStartIcon(saveBtn, { spinning: false });

    const connectLink = screen.getByTestId("google-connect");
    assertCleanInlineStartIcon(connectLink, { spinning: false });
    const disconnectBtn = screen.getByTestId("google-disconnect");
    assertCleanInlineStartIcon(disconnectBtn, { spinning: false });
    expect(container.textContent ?? "").not.toMatch(CJK_RE);

    rerender(
      <LocaleProvider>
        <GoogleConnectorCard
          connector={MOCK_CONNECTOR}
          busy="disconnect"
          onDisconnect={vi.fn()}
        />
        <GoogleOAuthGuide {...commonGuideProps} busy="disconnect" />
      </LocaleProvider>,
    );

    const otherBusySaveBtn = screen.getByTestId("google-save-credentials") as HTMLButtonElement;
    expect(otherBusySaveBtn.getAttribute("aria-busy")).toBe("false");
    expect(otherBusySaveBtn.disabled).toBe(true);
    assertCleanInlineStartIcon(otherBusySaveBtn, { spinning: false });

    rerender(
      <LocaleProvider>
        <GoogleConnectorCard
          connector={MOCK_CONNECTOR}
          busy="credentials"
          onDisconnect={vi.fn()}
        />
        <GoogleOAuthGuide {...commonGuideProps} busy="credentials" />
      </LocaleProvider>,
    );

    const credBusySaveBtn = screen.getByTestId("google-save-credentials") as HTMLButtonElement;
    expect(credBusySaveBtn.getAttribute("aria-busy")).toBe("true");
    expect(credBusySaveBtn.disabled).toBe(true);
    assertCleanInlineStartIcon(credBusySaveBtn, { spinning: true });
    expect(container.textContent ?? "").not.toMatch(CJK_RE);
  });
});
