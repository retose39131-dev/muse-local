import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StandInTokenDto } from "@muse/shared";
import { VaultSettingsPanel } from "../src/components/settings/vault-settings-panel";
import { LocaleProvider } from "../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeToken(
  id: string,
  overrides: Partial<StandInTokenDto> = {},
): StandInTokenDto {
  return {
    id,
    label: `Token ${id}`,
    tokenPrefix: `muse_st_${id}`,
    allowedHosts: ["api.github.com"],
    allowedMethods: null,
    vaultScope: "vault",
    vaultName: "github_pat",
    createdAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function assertCleanSpinnerIcon(
  button: HTMLElement,
  { iconOnly = false }: { iconOnly?: boolean } = {},
) {
  const icon = iconOnly
    ? button.querySelector("svg")
    : button.querySelector('svg[data-icon="inline-start"]');
  expect(icon).toBeTruthy();
  const className = icon?.getAttribute("class") ?? "";
  expect(className).toContain("animate-spin");
  if (iconOnly) {
    expect(icon?.hasAttribute("data-icon")).toBe(false);
  } else {
    expect(className).not.toMatch(/(?<![\w-])(?:size-(?:\d|\[)|[hw]-(?:\d|\[))/);
  }
}

describe("Ticket 01 v19 VaultSettingsPanel busy state, single translation, and secret hygiene", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "zh-CN");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("shows accurate aria-busy and clean Spinner for create and per-row delete without leaking full tokens", async () => {
    const existing = makeToken("st-existing", {
      label: "Existing Token",
      tokenPrefix: "muse_st_exist1",
    });
    const fullSecret = "muse_st_abc123_FULL_SECRET_DO_NOT_LEAK";
    const pendingCreate = deferred<Response>();
    const pendingDelete = deferred<Response>();
    const deletedIds: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: {} }));
        }
        if (url === "/api/connectors") {
          return Promise.resolve(jsonResponse({ connectors: [] }));
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(jsonResponse({ servers: [] }));
        }
        if (url === "/api/credentials") {
          return Promise.resolve(jsonResponse({ credentials: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return Promise.resolve(jsonResponse({ standInTokens: [existing] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "POST") {
          return pendingCreate.promise;
        }
        if (
          url.startsWith("/api/sentinel/standin-tokens/") &&
          method === "DELETE"
        ) {
          deletedIds.push(url.split("/").pop() ?? "");
          return pendingDelete.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <VaultSettingsPanel />
      </LocaleProvider>,
    );

    const existingRow = await screen.findByTestId("standin-token-row");
    expect(existingRow.textContent).toContain("Existing Token");
    expect(screen.queryByTestId("standin-token-form")).toBeNull();

    fireEvent.click(screen.getByTestId("standin-open-add"));
    fireEvent.change(await screen.findByTestId("standin-label-input"), {
      target: { value: "Created Token" },
    });
    fireEvent.change(screen.getByTestId("standin-hosts-input"), {
      target: { value: "api.github.com" },
    });
    fireEvent.change(screen.getByTestId("standin-scope-input"), {
      target: { value: "vault" },
    });
    fireEvent.change(screen.getByTestId("standin-name-input"), {
      target: { value: "github_pat" },
    });
    fireEvent.submit(screen.getByTestId("standin-token-form"));

    const submitBtn = screen.getByTestId("standin-submit");
    await waitFor(() => expect(submitBtn.getAttribute("aria-busy")).toBe("true"));
    expect(submitBtn.hasAttribute("disabled")).toBe(true);
    assertCleanSpinnerIcon(submitBtn);

    pendingCreate.resolve(
      jsonResponse(
        {
          standInToken: {
            ...makeToken("st-created", {
              label: "Created Token",
              tokenPrefix: "muse_st_abc123",
            }),
            token: fullSecret,
          },
        },
        201,
      ),
    );

    await waitFor(() =>
      expect(screen.getAllByTestId("standin-token-row")).toHaveLength(2),
    );
    expect(screen.queryByTestId("standin-token-form")).toBeNull();
    expect(screen.getByTestId("vault-notice").textContent).toContain(
      "替身令牌已创建（muse_st_abc123…）。请立即复制，系统只保存哈希。",
    );
    expect(document.body.textContent ?? "").not.toContain(fullSecret);
    expect(document.body.innerHTML).not.toContain(fullSecret);

    const rows = screen.getAllByTestId("standin-token-row");
    const firstDeleteBtn = within(rows[0]!).getByTestId("standin-delete");
    const secondDeleteBtn = within(rows[1]!).getByTestId("standin-delete");
    fireEvent.click(firstDeleteBtn);

    await waitFor(() =>
      expect(firstDeleteBtn.getAttribute("aria-busy")).toBe("true"),
    );
    expect(firstDeleteBtn.hasAttribute("disabled")).toBe(true);
    assertCleanSpinnerIcon(firstDeleteBtn, { iconOnly: true });

    expect(secondDeleteBtn.getAttribute("aria-busy")).toBe("false");
    expect(secondDeleteBtn.hasAttribute("disabled")).toBe(true);
    expect(secondDeleteBtn.querySelector(".animate-spin")).toBeNull();

    pendingDelete.resolve(new Response(null, { status: 204 }));

    await waitFor(() =>
      expect(screen.getAllByTestId("standin-token-row")).toHaveLength(1),
    );
    expect(deletedIds).toEqual(["st-existing"]);
    expect(screen.getByTestId("vault-notice").textContent).toContain(
      "替身令牌已移除。",
    );
    const remainingDeleteBtn = screen.getByTestId("standin-delete");
    expect(remainingDeleteBtn.getAttribute("aria-busy")).toBe("false");
    expect(remainingDeleteBtn.hasAttribute("disabled")).toBe(false);
    expect(document.body.innerHTML).not.toContain(fullSecret);
  });

  it("renders single-translated notices in zh-CN and en and recovers from delete errors", async () => {
    const token = makeToken("st-1", { label: "Deploy Token" });
    const pendingDeleteFail = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: {} }));
        }
        if (url === "/api/connectors") {
          return Promise.resolve(jsonResponse({ connectors: [] }));
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(jsonResponse({ servers: [] }));
        }
        if (url === "/api/credentials") {
          return Promise.resolve(jsonResponse({ credentials: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return Promise.resolve(jsonResponse({ standInTokens: [token] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "POST") {
          return Promise.resolve(
            jsonResponse(
              {
                error: {
                  code: "INVALID_STANDIN_HOST",
                  message: "At least one allowed host is required",
                },
              },
              400,
            ),
          );
        }
        if (url === "/api/sentinel/standin-tokens/st-1" && method === "DELETE") {
          return pendingDeleteFail.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <VaultSettingsPanel />
      </LocaleProvider>,
    );

    await screen.findByTestId("standin-token-row");
    fireEvent.click(screen.getByTestId("standin-open-add"));
    fireEvent.submit(await screen.findByTestId("standin-token-form"));
    expect(screen.getByTestId("vault-notice").textContent).toContain(
      "标签、主机、凭证库范围和密钥名称均为必填项。",
    );

    fireEvent.change(screen.getByTestId("standin-label-input"), {
      target: { value: "Bad" },
    });
    fireEvent.change(screen.getByTestId("standin-hosts-input"), {
      target: { value: "invalid" },
    });
    fireEvent.change(screen.getByTestId("standin-name-input"), {
      target: { value: "secret_name" },
    });
    fireEvent.submit(screen.getByTestId("standin-token-form"));
    await waitFor(() =>
      expect(screen.getByTestId("vault-notice").textContent).toContain(
        "至少需要填写一个允许的主机",
      ),
    );

    fireEvent.click(screen.getByTestId("vault-subpage-back"));
    const deleteBtn = await screen.findByTestId("standin-delete");
    fireEvent.click(deleteBtn);
    await waitFor(() => expect(deleteBtn.getAttribute("aria-busy")).toBe("true"));
    pendingDeleteFail.resolve(
      jsonResponse(
        { error: { code: "INTERNAL", message: "Delete failed" } },
        500,
      ),
    );
    await waitFor(() => expect(deleteBtn.getAttribute("aria-busy")).toBe("false"));
    expect(screen.getByTestId("standin-token-row").textContent).toContain(
      "Deploy Token",
    );
    expect(screen.getByTestId("vault-notice").textContent).toContain(
      "Delete failed",
    );

    // Switch to English and ensure notices render cleanly without CJK.
    cleanup();
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return Promise.resolve(jsonResponse({ standInTokens: [token] }));
        }
        if (url === "/api/sentinel/standin-tokens/st-1" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: {} }));
        }
        if (url === "/api/connectors") {
          return Promise.resolve(jsonResponse({ connectors: [] }));
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(jsonResponse({ servers: [] }));
        }
        return Promise.resolve(jsonResponse({ credentials: [] }));
      }),
    );

    render(
      <LocaleProvider>
        <VaultSettingsPanel />
      </LocaleProvider>,
    );
    await screen.findByTestId("standin-token-row");
    fireEvent.click(screen.getByTestId("standin-delete"));
    await waitFor(() =>
      expect(screen.getByTestId("vault-notice").textContent).toBe(
        "Stand-in Token removed.",
      ),
    );
    expect(screen.getByTestId("vault-notice").textContent).not.toMatch(
      /[\u4e00-\u9fff]/,
    );
  });
});
