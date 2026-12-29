import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  alignmentMarker,
  isTableSeparator,
  isTableStart,
  parseTableAlignment,
  renderTable,
  splitTableCells,
} from "../src/lib/markdown-table";
import { htmlToMarkdown as extractedHtmlToMarkdown } from "../src/lib/html-to-markdown";
import {
  escapeHtml,
  htmlToMarkdown,
  markdownToHtml,
  sanitizeMarkdownUrl,
} from "../src/lib/markdown-editor";
import { useBrowserSettings as extractedUseBrowserSettings } from "../src/hooks/use-browser-settings";
import { useVaultSettings as extractedUseVaultSettings } from "../src/hooks/use-vault-settings";
import { usePermissionsSettings as extractedUsePermissionsSettings } from "../src/hooks/use-permissions-settings";
import {
  useBrowserSettings,
  usePermissionsSettings,
  useVaultSettings,
} from "../src/hooks/use-settings-panels";
import {
  mapSandboxEntriesToSystemFiles,
  validateNewSystemFileName,
} from "../src/hooks/use-system-file-mutations";
import {
  sortEntries,
  type DeleteSystemFileTarget,
  type SystemFilesController,
  useSystemFiles,
} from "../src/hooks/use-system-files";

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (
      entry.isFile() &&
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\.(ts|tsx)$/.test(entry.name)
    ) {
      out.push(full);
    }
  }
  return out;
}

describe("Slice 1: markdown-editor deep decomposition", () => {
  it("re-exports htmlToMarkdown identically from markdown-editor.ts", () => {
    expect(htmlToMarkdown).toBe(extractedHtmlToMarkdown);
  });

  it("splits table cells with escaped pipes and parses alignments", () => {
    expect(splitTableCells("| a \\| b | c\\d |")).toEqual(["a | b", "c\\d"]);
    expect(splitTableCells("left | right |")).toEqual(["left", "right"]);
    expect(isTableSeparator("| :--- | :---: | ---: | --- |")).toBe(true);
    expect(isTableSeparator("| --- | nope |")).toBe(false);
    expect(isTableSeparator("no dashes here")).toBe(false);

    expect(parseTableAlignment(":---")).toBe("left");
    expect(parseTableAlignment(":---:")).toBe("center");
    expect(parseTableAlignment("---:")).toBe("right");
    expect(parseTableAlignment("---")).toBe(null);
    expect(parseTableAlignment("abc")).toBe(null);

    expect(alignmentMarker("left")).toBe(":---");
    expect(alignmentMarker("center")).toBe(":---:");
    expect(alignmentMarker("right")).toBe("---:");
    expect(alignmentMarker(null)).toBe("---");

    expect(
      isTableStart(["| Name | Value |", "| --- | ---: |", "| x | 1 |"], 0),
    ).toBe(true);
    expect(isTableStart(["Plain line", "| --- |"], 0)).toBe(false);
  });

  it("renders tables with injected inline renderer, uneven row padding, and XSS escaping", () => {
    const html = renderTable(
      "| Name | Score |",
      "| :--- | ---: |",
      ["| <script>alert(1)</script> |", "| ok | 10 | extra |"],
      (text) => escapeHtml(text),
    );
    expect(html).toBe(
      '<table><thead><tr><th align="left">Name</th><th align="right">Score</th></tr></thead><tbody><tr><td align="left">&lt;script&gt;alert(1)&lt;/script&gt;</td><td align="right"></td></tr><tr><td align="left">ok</td><td align="right">10</td><td>extra</td></tr></tbody></table>',
    );
  });

  it("sanitizes Markdown URLs against dangerous schemes and obfuscation", () => {
    expect(sanitizeMarkdownUrl("https://example.com/a")).toBe(
      "https://example.com/a",
    );
    expect(sanitizeMarkdownUrl("http://example.com")).toBe(
      "http://example.com",
    );
    expect(sanitizeMarkdownUrl("mailto:owner@example.com")).toBe(
      "mailto:owner@example.com",
    );
    expect(sanitizeMarkdownUrl("/docs")).toBe("/docs");
    expect(sanitizeMarkdownUrl("#section")).toBe("#section");
    expect(sanitizeMarkdownUrl("./local.md")).toBe("./local.md");
    expect(sanitizeMarkdownUrl("../up.md")).toBe("../up.md");

    expect(sanitizeMarkdownUrl("")).toBeNull();
    expect(sanitizeMarkdownUrl("   ")).toBeNull();
    expect(sanitizeMarkdownUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeMarkdownUrl("java\tscript:alert(1)")).toBeNull();
    expect(sanitizeMarkdownUrl("data:text/html,<script>1</script>")).toBeNull();
  });

  it("roundtrips rich Markdown blocks and inline syntax without loss", () => {
    const md = [
      "## Summary",
      "",
      "Check **bold**, *italic*, ~~old~~, ``a`b``, ![logo](https://example.com/l.png) and [docs](https://example.com/d).",
      "",
      "> quoted line",
      "",
      "```js",
      "const x = 1;",
      "```",
      "",
      "| Col A | Col B | Col C |",
      "| :--- | :---: | ---: |",
      "| 1 | 2 | 3 |",
      "",
      "- item 1",
      "- item 2",
      "",
      "3. third",
      "4. fourth",
      "",
      "---",
    ].join("\n");
    const html = markdownToHtml(md);
    expect(html).toContain('<ol start="3">');
    expect(html).toContain('<img src="https://example.com/l.png" alt="logo">');
    expect(html).toContain("<del>old</del>");
    expect(htmlToMarkdown(html)).toBe(md);
  });

  it("keeps escapeHtml defined solely in packages/web/src/lib/markdown-editor.ts", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const files = walkSourceFiles(srcDir);
    const definitions = files
      .filter((file) => /\bfunction\s+escapeHtml\b/.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(srcDir, file).replaceAll(path.sep, "/"));
    expect(definitions).toEqual(["lib/markdown-editor.ts"]);
  });
});

describe("Slice 2: use-settings-panels split re-exports", () => {
  it("re-exports split domain hooks with identical references", () => {
    expect(useBrowserSettings).toBe(extractedUseBrowserSettings);
    expect(useVaultSettings).toBe(extractedUseVaultSettings);
    expect(usePermissionsSettings).toBe(extractedUsePermissionsSettings);
  });
});

describe("Slice 3: use-system-files decomposition helpers", () => {
  it("sorts directories before files alphabetically", () => {
    const sample: Array<DeleteSystemFileTarget & { size: number | null; updatedAt: string | null; description: string | null; editable: boolean }> = [
      { name: "z.md", path: "z.md", kind: "file", isCore: false, size: 1, updatedAt: null, description: null, editable: true },
      { name: "docs", path: "docs", kind: "directory", isCore: false, size: null, updatedAt: null, description: null, editable: false },
      { name: "a.md", path: "a.md", kind: "file", isCore: false, size: 1, updatedAt: null, description: null, editable: true },
      { name: "alpha", path: "alpha", kind: "directory", isCore: false, size: null, updatedAt: null, description: null, editable: false },
    ];
    expect(sortEntries(sample).map((e) => e.name)).toEqual([
      "alpha",
      "docs",
      "a.md",
      "z.md",
    ]);
    expect(typeof useSystemFiles).toBe("function");
    const typeCheck: SystemFilesController | null = null;
    expect(typeCheck).toBeNull();
  });

  it("maps sandbox entries relative to folderPath and preserves directory description", () => {
    const mapped = mapSandboxEntriesToSystemFiles("notes", [
      { name: "sub", kind: "directory", size: 0 },
      { name: "todo.md", kind: "file", size: 42 },
    ]);
    expect(mapped).toEqual([
      {
        name: "sub",
        path: "notes/sub",
        kind: "directory",
        size: null,
        updatedAt: null,
        description: "Sandbox workspace directory",
        editable: false,
        isCore: false,
      },
      {
        name: "todo.md",
        path: "notes/todo.md",
        kind: "file",
        size: 42,
        updatedAt: null,
        description: null,
        editable: true,
        isCore: false,
      },
    ]);
  });

  it("validates new system file names against empty, separator, core, and duplicate conflicts", () => {
    const existing = [
      { name: "notes.md", path: "notes.md", kind: "file" as const, size: 10, updatedAt: null, description: null, editable: true, isCore: false },
      { name: "sub.md", path: "dir/sub.md", kind: "file" as const, size: 10, updatedAt: null, description: null, editable: true, isCore: false },
    ];
    expect(validateNewSystemFileName("   ", ".", existing)).toEqual({
      ok: false,
      errorKey: "File name is required",
    });
    expect(validateNewSystemFileName("a/b.md", ".", existing)).toEqual({
      ok: false,
      errorKey: "File names cannot contain path separators",
    });
    expect(validateNewSystemFileName("../x.md", ".", existing)).toEqual({
      ok: false,
      errorKey: "File names cannot contain path separators",
    });
    expect(validateNewSystemFileName("SOUL.md", ".", existing)).toEqual({
      ok: false,
      errorKey: "Core System Files already exist and cannot be recreated",
    });
    expect(validateNewSystemFileName("notes.md", ".", existing)).toEqual({
      ok: false,
      errorKey: "A file with this name already exists",
    });
    expect(validateNewSystemFileName("sub.md", "dir", existing)).toEqual({
      ok: false,
      errorKey: "A file with this name already exists",
    });
    expect(validateNewSystemFileName("  fresh.md ", ".", existing)).toEqual({
      ok: true,
      targetPath: "fresh.md",
    });
    expect(validateNewSystemFileName("fresh.md", "dir", existing)).toEqual({
      ok: true,
      targetPath: "dir/fresh.md",
    });
  });
});

function resolveRelativeModule(
  fromFile: string,
  specifier: string,
): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

describe("Slice 4: v16 Web architecture, shadcn/ui hygiene, and acyclic imports", () => {
  it("contains all extracted modules and keeps settings, hooks, and markdown graphs acyclic", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const required = [
      "components/settings/usage-budget-card.tsx",
      "components/settings/appearance-language-card.tsx",
      "hooks/use-system-file-mutations.ts",
      "hooks/use-browser-settings.ts",
      "hooks/use-vault-settings.ts",
      "hooks/use-permissions-settings.ts",
      "lib/markdown-table.ts",
      "lib/html-to-markdown.ts",
    ];
    for (const rel of required) {
      expect(existsSync(path.join(srcDir, rel)), rel).toBe(true);
    }

    const targets = [
      ...walkSourceFiles(path.join(srcDir, "components/settings")),
      ...walkSourceFiles(path.join(srcDir, "hooks")).filter((file) =>
        /(?:use-settings-panels|use-browser-settings|use-vault-settings|use-permissions-settings|use-passthrough-domains|use-system-files|use-system-file-mutations|use-general-settings|use-usage|use-owner-settings|use-search-settings)\.ts$/.test(
          file,
        ),
      ),
      path.join(srcDir, "lib/markdown-editor.ts"),
      path.join(srcDir, "lib/markdown-table.ts"),
      path.join(srcDir, "lib/html-to-markdown.ts"),
    ];
    const targetSet = new Set(targets);
    const importRe =
      /(?:^|\n)\s*(?:import|export)\s+(?!type\s+)(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g;
    const graph = new Map<string, string[]>();

    for (const file of targets) {
      const source = readFileSync(file, "utf8");
      const deps: string[] = [];
      for (const match of source.matchAll(importRe)) {
        const spec = match[1];
        if (!spec) continue;
        const resolved = resolveRelativeModule(file, spec);
        if (resolved && targetSet.has(resolved)) deps.push(resolved);
      }
      graph.set(file, deps);
    }

    const state = new Map<string, "visiting" | "done">();
    const stack: string[] = [];
    const cycles: string[][] = [];

    function visit(node: string) {
      const current = state.get(node);
      if (current === "done") return;
      if (current === "visiting") {
        const start = stack.indexOf(node);
        cycles.push(
          [...stack.slice(start), node].map((entry) =>
            path.relative(srcDir, entry).replaceAll(path.sep, "/"),
          ),
        );
        return;
      }
      state.set(node, "visiting");
      stack.push(node);
      for (const dep of graph.get(node) ?? []) visit(dep);
      stack.pop();
      state.set(node, "done");
    }

    for (const file of targets) visit(file);
    expect(cycles).toEqual([]);
  });

  it("removes raw input/button/label controls, space-* classes, and direct API calls from GeneralSettingsPanel and extracted cards", () => {
    const settingsDir = path.resolve(process.cwd(), "src/components/settings");
    const files = [
      "general-settings-panel.tsx",
      "usage-budget-card.tsx",
      "appearance-language-card.tsx",
    ];
    const rawTagRe = /<(?:input|button|label)\b/;
    const spaceClassRe = /\bspace-[xy]-/;
    const forbiddenApiRe =
      /(?<![/\w])api\.[a-zA-Z_$]|\bfetch\s*\(|from\s+["'][^"']*\/lib\/api(?:\.js|\.ts)?["']/;

    for (const name of files) {
      const content = readFileSync(path.join(settingsDir, name), "utf8");
      expect(content, `${name} raw tag`).not.toMatch(rawTagRe);
      expect(content, `${name} space-*`).not.toMatch(spaceClassRe);
      expect(content, `${name} api/fetch`).not.toMatch(forbiddenApiRe);
    }
  });
});
