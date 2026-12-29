import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WebsiteCredentialDto } from "@muse/shared";
import { useWebsiteCredentials } from "../src/hooks/use-website-credentials";
import { LocaleProvider } from "../src/lib/i18n";
import {
  EMPTY_WEBSITE_CREDENTIAL_FORM,
  INITIAL_CREDENTIAL_EDITOR_STATE,
  advanceRevealEpoch,
  applyCredentialCreated,
  applyCredentialDeleted,
  applyCredentialSaved,
  applyCredentialUpdated,
  buildWebsiteCredentialDraft,
  cancelRevealTimer,
  copyCredentialPassword,
  createEditCredentialForm,
  omitRevealedCredential,
  openEditorForCredential,
  scheduleRevealTimer,
  setEditorField,
  toggleEditorPasswordVisibility,
} from "../src/lib/website-credential-draft";
import { parseMarkdownBlocks } from "../src/lib/markdown/parse";
import {
  countIndent,
  matchListMarker,
  parseListBlock,
} from "../src/lib/markdown/parse-list";
import {
  parseTableBlock,
  parseTableSeparator,
  splitTableRow,
} from "../src/lib/markdown/parse-table";

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const CREDENTIAL: WebsiteCredentialDto = {
  id: "cred-1",
  url: "https://example.com/login",
  host: "example.com",
  name: "Example",
  username: "owner@example.com",
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
};

async function flushMicrotasks(ticks = 6) {
  await act(async () => {
    for (let i = 0; i < ticks; i += 1) {
      await Promise.resolve();
    }
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 04 v18 website-credential-draft module", () => {
  it("validates create drafts, trims non-secret fields and preserves intentional password spaces", () => {
    expect(
      buildWebsiteCredentialDraft(EMPTY_WEBSITE_CREDENTIAL_FORM, null),
    ).toEqual({ ok: false, reason: "missing_fields" });

    expect(
      buildWebsiteCredentialDraft(
        {
          url: " https://example.com ",
          name: " Example ",
          username: " owner ",
          password: "   ",
        },
        null,
      ),
    ).toEqual({ ok: false, reason: "missing_password" });

    expect(
      buildWebsiteCredentialDraft(
        {
          url: " https://example.com/login ",
          name: " Example ",
          username: " owner@example.com ",
          password: "  spaced secret  ",
        },
        null,
      ),
    ).toEqual({
      ok: true,
      mode: "create",
      payload: {
        url: "https://example.com/login",
        name: "Example",
        username: "owner@example.com",
        password: "  spaced secret  ",
      },
    });
  });

  it("omits blank password on update, rejects whitespace-only password and builds clean edit drafts", () => {
    const editForm = createEditCredentialForm(CREDENTIAL);
    expect(editForm).toEqual({
      url: CREDENTIAL.url,
      name: CREDENTIAL.name,
      username: CREDENTIAL.username,
      password: "",
    });

    const keepPassword = buildWebsiteCredentialDraft(editForm, CREDENTIAL.id);
    expect(keepPassword).toEqual({
      ok: true,
      mode: "update",
      id: CREDENTIAL.id,
      payload: {
        url: CREDENTIAL.url,
        name: CREDENTIAL.name,
        username: CREDENTIAL.username,
      },
    });
    if (keepPassword.ok) {
      expect("password" in keepPassword.payload).toBe(false);
    }

    expect(
      buildWebsiteCredentialDraft({ ...editForm, password: "   " }, CREDENTIAL.id),
    ).toEqual({ ok: false, reason: "missing_password" });

    expect(
      buildWebsiteCredentialDraft(
        { ...editForm, password: " new-pw " },
        CREDENTIAL.id,
      ),
    ).toEqual({
      ok: true,
      mode: "update",
      id: CREDENTIAL.id,
      payload: {
        url: CREDENTIAL.url,
        name: CREDENTIAL.name,
        username: CREDENTIAL.username,
        password: " new-pw ",
      },
    });
  });

  it("applies immutable credential list transitions and preserves reference when hiding absent revealed id", () => {
    const second: WebsiteCredentialDto = { ...CREDENTIAL, id: "cred-2", name: "Two" };
    const created = applyCredentialCreated([CREDENTIAL], second);
    expect(created).toEqual([CREDENTIAL, second]);

    const updated = applyCredentialUpdated(created, {
      ...second,
      name: "Two Updated",
    });
    expect(updated.map((item) => item.name)).toEqual(["Example", "Two Updated"]);

    const deleted = applyCredentialDeleted(updated, CREDENTIAL.id);
    expect(deleted.map((item) => item.id)).toEqual(["cred-2"]);

    const revealed = { "cred-1": "pw-1" };
    expect(omitRevealedCredential(revealed, "absent")).toBe(revealed);
    expect(omitRevealedCredential(revealed, "cred-1")).toEqual({});

    expect(applyCredentialSaved([CREDENTIAL], second, "create")).toEqual([
      CREDENTIAL,
      second,
    ]);
    expect(
      applyCredentialSaved(
        [CREDENTIAL, second],
        { ...second, name: "Two Saved" },
        "update",
      ).map((item) => item.name),
    ).toEqual(["Example", "Two Saved"]);
  });

  it("manages editor state transitions, reveal epochs and expiry timers", () => {
    vi.useFakeTimers();
    try {
      const edited = openEditorForCredential(CREDENTIAL);
      expect(edited).toEqual({
        form: {
          url: CREDENTIAL.url,
          name: CREDENTIAL.name,
          username: CREDENTIAL.username,
          password: "",
        },
        editingId: CREDENTIAL.id,
        showFormPassword: false,
      });
      const updated = toggleEditorPasswordVisibility(
        setEditorField(edited, "name", "Renamed"),
      );
      expect(updated.form.name).toBe("Renamed");
      expect(updated.showFormPassword).toBe(true);
      expect(INITIAL_CREDENTIAL_EDITOR_STATE.editingId).toBeNull();

      const epochs = new Map<string, number>();
      expect(advanceRevealEpoch(epochs, "cred-1")).toBe(1);
      expect(advanceRevealEpoch(epochs, "cred-1")).toBe(2);

      const timers = new Map<string, ReturnType<typeof setTimeout>>();
      const onExpire = vi.fn();
      scheduleRevealTimer(timers, "cred-1", 500, onExpire);
      cancelRevealTimer(timers, "cred-1");
      vi.advanceTimersByTime(600);
      expect(onExpire).not.toHaveBeenCalled();

      scheduleRevealTimer(timers, "cred-1", 0, onExpire);
      expect(timers.size).toBe(0);

      scheduleRevealTimer(timers, "cred-1", 500, onExpire);
      vi.advanceTimersByTime(500);
      expect(onExpire).toHaveBeenCalledTimes(1);
      expect(timers.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("copies cached password without reveal and skips clipboard write if unmounted mid-reveal", async () => {
    const writeText = vi.fn(async () => undefined);
    const reveal = vi.fn(async () => "fetched-secret");

    expect(
      await copyCredentialPassword({
        cachedPassword: "cached-secret",
        reveal,
        writeText,
        isMounted: () => true,
      }),
    ).toBe(true);
    expect(reveal).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith("cached-secret");

    let mounted = true;
    const aborted = await copyCredentialPassword({
      cachedPassword: undefined,
      reveal: async () => {
        mounted = false;
        return "late-secret";
      },
      writeText,
      isMounted: () => mounted,
    });
    expect(aborted).toBe(false);
    expect(writeText).toHaveBeenCalledTimes(1);

    expect(
      await copyCredentialPassword({
        cachedPassword: undefined,
        reveal,
        writeText,
        isMounted: () => true,
      }),
    ).toBe(true);
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenLastCalledWith("fetched-secret");
  });
});

describe("Ticket 04 v18 useWebsiteCredentials lifecycle with draft helper", () => {
  it("supports create, blank-password update (omits password), whitespace-only guard and hides revealed secret on update", async () => {
    const updatedCred: WebsiteCredentialDto = {
      ...CREDENTIAL,
      name: "Updated Example",
    };
    const bodies: Array<{ method: string; url: string; body?: unknown }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        bodies.push({ method, url, body });

        if (url === "/api/credentials" && method === "GET") {
          return Promise.resolve(jsonResponse({ credentials: [] }));
        }
        if (url === "/api/credentials" && method === "POST") {
          return Promise.resolve(jsonResponse({ credential: CREDENTIAL }, 201));
        }
        if (url === "/api/credentials/cred-1/reveal" && method === "POST") {
          return Promise.resolve(
            jsonResponse({ credentialId: "cred-1", password: "old-secret" }),
          );
        }
        if (url === "/api/credentials/cred-1" && method === "PUT") {
          return Promise.resolve(jsonResponse({ credential: updatedCred }));
        }
        return Promise.resolve(jsonResponse({ error: { message: "nf" } }, 404));
      }),
    );

    const { result } = renderHook(() => useWebsiteCredentials(), { wrapper });
    await flushMicrotasks();

    act(() => {
      result.current.setField("url", ` ${CREDENTIAL.url} `);
      result.current.setField("name", ` ${CREDENTIAL.name} `);
      result.current.setField("username", ` ${CREDENTIAL.username} `);
      result.current.setField("password", "secret-123");
    });
    await act(async () => {
      await result.current.submit();
    });
    expect(result.current.credentials).toEqual([CREDENTIAL]);
    expect(result.current.notice?.kind).toBe("ok");

    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBe("old-secret");

    act(() => {
      result.current.startEdit(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBeUndefined();

    // Whitespace-only password is blocked client-side during edit
    act(() => {
      result.current.setField("password", "   ");
    });
    await act(async () => {
      await result.current.submit();
    });
    expect(result.current.notice?.kind).toBe("error");
    expect(bodies.filter((entry) => entry.method === "PUT")).toHaveLength(0);

    // Leaving password blank omits password from update payload
    act(() => {
      result.current.setField("name", "Updated Example");
      result.current.setField("password", "");
    });
    await act(async () => {
      await result.current.submit();
    });
    const putCall = bodies.find((entry) => entry.method === "PUT");
    expect(putCall?.body).toEqual({
      url: CREDENTIAL.url,
      name: "Updated Example",
      username: CREDENTIAL.username,
    });
    expect(result.current.credentials[0]?.name).toBe("Updated Example");
    expect(result.current.editingId).toBeNull();
    expect(result.current.notice?.kind).toBe("ok");
  });
});

describe("Ticket 04 v18 Markdown parser decomposition", () => {
  it("splits table rows preserving escaped pipes and inline code pipes, and parses alignments", () => {
    expect(splitTableRow("| A \\| B | `x | y` | ``p | q`` |  plain  |")).toEqual([
      "A | B",
      "`x | y`",
      "``p | q``",
      "plain",
    ]);
    expect(splitTableRow("left | right\\|")).toEqual(["left", "right|"]);

    expect(parseTableSeparator("| :--- | :---: | ---: | --- |")).toEqual([
      "left",
      "center",
      "right",
      null,
    ]);
    expect(parseTableSeparator("not a table")).toBeNull();
    expect(parseTableSeparator("| abc | --- |")).toBeNull();

    const lines = [
      "| H1 | H2 |",
      "| :--- | ---: |",
      "| c1 | c2 |",
      "- list | stays",
      "# heading stops",
    ];
    const parsed = parseTableBlock(
      lines,
      0,
      (idx) => (lines[idx]?.startsWith("#") ?? false),
    );
    expect(parsed).toEqual({
      block: {
        kind: "table",
        header: ["H1", "H2"],
        align: ["left", "right"],
        rows: [
          ["c1", "c2"],
          ["- list", "stays"],
        ],
      },
      nextIndex: 4,
    });
  });

  it("parses indentation, ordered/unordered markers, GFM task items, nested lists and continuations", () => {
    expect(countIndent("  item")).toBe(2);
    expect(countIndent("\titem")).toBe(4);
    expect(matchListMarker("  * hello")).toEqual({
      indent: 2,
      ordered: false,
      start: 1,
      content: "hello",
    });
    expect(matchListMarker("3) third")).toEqual({
      indent: 0,
      ordered: true,
      start: 3,
      content: "third",
    });
    expect(matchListMarker("plain")).toBeNull();

    const lines = [
      "- [x] Done",
      "  1. Sub one",
      "  2. Sub two",
      "  continuation paragraph",
      "",
      "- [X] Also done",
      "- [ ] Todo",
    ];
    expect(parseListBlock(lines, 0, 0)).toEqual({
      block: {
        kind: "list",
        ordered: false,
        start: 1,
        items: [
          {
            text: "Done",
            task: true,
            checked: true,
            children: [
              {
                kind: "list",
                ordered: true,
                start: 1,
                items: [
                  { text: "Sub one", children: [] },
                  { text: "Sub two", children: [] },
                ],
              },
              { kind: "paragraph", text: "continuation paragraph" },
            ],
          },
          { text: "Also done", task: true, checked: true, children: [] },
          { text: "Todo", task: true, checked: false, children: [] },
        ],
      },
      nextIndex: lines.length,
    });
  });

  it("parses fences (backtick/tilde/unclosed), headings, hrs, nested blockquotes and paragraph interruptions", () => {
    const markdown = [
      "## Heading ##",
      "---",
      "~~~{ts} extra",
      "const a = 1;",
      "~~~",
      "> quote text",
      "> - quoted item",
      "> | K | V |",
      "> | --- | --- |",
      "> | a | b |",
      "Paragraph line 1",
      "Paragraph line 2",
      "### Next Heading",
      "```py",
      "print(1)",
    ].join("\n");

    expect(parseMarkdownBlocks(markdown)).toEqual([
      { kind: "heading", level: 2, text: "Heading" },
      { kind: "hr" },
      { kind: "code", language: "ts", code: "const a = 1;" },
      {
        kind: "blockquote",
        blocks: [
          { kind: "paragraph", text: "quote text" },
          {
            kind: "list",
            ordered: false,
            start: 1,
            items: [{ text: "quoted item", children: [] }],
          },
          {
            kind: "table",
            header: ["K", "V"],
            align: [null, null],
            rows: [["a", "b"]],
          },
        ],
      },
      { kind: "paragraph", text: "Paragraph line 1\nParagraph line 2" },
      { kind: "heading", level: 3, text: "Next Heading" },
      { kind: "code", language: "py", code: "print(1)" },
    ]);
  });
});
