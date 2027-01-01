#!/usr/bin/env node
/**
 * Deterministic repository guardrails encoded from AGENTS.md, shadcn, codebase-design,
 * software-factory (Ratchet), and principle-encode-lessons-in-structure.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const STRICT_RATCHET = process.argv.includes("--strict-ratchet");

const violations = [];
const notices = [];

function walkFiles(dir, predicate, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".cache") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, out);
    } else if (entry.isFile() && predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

function rel(filePath) {
  return path.relative(REPO_ROOT, filePath).replaceAll(path.sep, "/");
}

function countLines(filePath) {
  const content = readFileSync(filePath, "utf8");
  if (content.length === 0) return 0;
  return content.split(/\r?\n/).length;
}

function lineNumberAt(content, index) {
  return content.slice(0, index).split(/\r?\n/).length;
}

// 1. Core domain and steering docs must exist and be non-empty.
const requiredDocs = [
  "AGENTS.md",
  "GLOSSARY.md",
  "docs/README.md",
  "docs/adr/0001-oci-sandbox-with-sentinel-egress.md",
  "docs/adr/0002-control-plane-orchestrator-sandbox-executor.md",
  "docs/adr/0003-sentinel-internal-ca-https-interception.md",
];
for (const doc of requiredDocs) {
  const full = path.join(REPO_ROOT, doc);
  if (!existsSync(full) || statSync(full).size === 0) {
    violations.push(`[docs] Missing or empty required document: ${doc}`);
  }
}

// 1b. Sentinel reason templates stay locale-neutral English; Chinese belongs in Web i18n.
const sentinelIndexPath = path.join(
  REPO_ROOT,
  "packages/shared/src/sentinel.ts",
);
if (
  !existsSync(sentinelIndexPath) ||
  !/export\s+\*\s+from\s+["']\.\/sentinel-reasons\.js["']/.test(
    readFileSync(sentinelIndexPath, "utf8"),
  )
) {
  violations.push(
    '[i18n-sentinel] packages/shared/src/sentinel.ts must re-export "./sentinel-reasons.js" so shared reason catalogs stay intact.',
  );
}
const sentinelSharedPath = path.join(
  REPO_ROOT,
  "packages/shared/src/sentinel-reasons.ts",
);
if (!existsSync(sentinelSharedPath)) {
  violations.push(
    "[i18n-sentinel] Missing packages/shared/src/sentinel-reasons.ts.",
  );
} else {
  const sentinelShared = readFileSync(sentinelSharedPath, "utf8");
  const blockStart = sentinelShared.indexOf("export const SENTINEL_REASON_TEMPLATES");
  const blockEnd =
    blockStart === -1 ? -1 : sentinelShared.indexOf("};", blockStart);
  if (blockStart === -1 || blockEnd === -1) {
    violations.push(
      "[i18n-sentinel] Could not locate SENTINEL_REASON_TEMPLATES in packages/shared/src/sentinel-reasons.ts.",
    );
  } else {
    const block = sentinelShared.slice(blockStart, blockEnd + 2);
    const blockOffset = sentinelShared.slice(0, blockStart).split(/\r?\n/).length - 1;
    const blockLines = block.split(/\r?\n/);
    for (let i = 0; i < blockLines.length; i += 1) {
      const line = blockLines[i];
      if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) continue;
      if (/[\u3400-\u9fff\uf900-\ufaff]/.test(line)) {
        violations.push(
          `[i18n-sentinel] packages/shared/src/sentinel-reasons.ts:${blockOffset + i + 1} SENTINEL_REASON_TEMPLATES must stay locale-neutral English; move Chinese copy into packages/web i18n.`,
        );
      }
    }
  }
}

// 1c. Brand consistency: user-facing approval copy addresses the Owner as Muse.
const brandScanRoots = [
  path.join(REPO_ROOT, "packages/control-plane/src"),
  path.join(REPO_ROOT, "packages/web/src"),
];
const legacyBrandCopyRe = /phoenix\s*(?:想要|wants)|允许\s*phoenix/i;
for (const root of brandScanRoots) {
  for (const file of walkFiles(root, (p) => /\.(ts|tsx)$/.test(p))) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (/^\s*(?:\/\/|\*|\/\*|\{\/\*)/.test(line)) continue;
      if (legacyBrandCopyRe.test(line)) {
        violations.push(
          `[brand-consistency] ${rel(file)}:${i + 1} uses legacy "Phoenix" approval copy; address the Owner as "Muse" (e.g. "Muse 想要...").`,
        );
      }
    }
  }
}

// 2. Ratchet file-size checks (prevent god-file regressions).
const ratchetPath = path.join(REPO_ROOT, "scripts/loop/ratchet-limits.json");
const ratchetConfig = JSON.parse(readFileSync(ratchetPath, "utf8"));

for (const skillPath of ratchetConfig.skills ?? []) {
  if (!existsSync(path.join(REPO_ROOT, skillPath))) {
    violations.push(`[ratchet] scripts/loop/ratchet-limits.json references missing skill file: ${skillPath}`);
  }
}

for (const [fileRel, rule] of Object.entries(ratchetConfig.limits ?? {})) {
  const full = path.join(REPO_ROOT, fileRel);
  if (!existsSync(full)) {
    notices.push(`[ratchet] ${fileRel} removed (target met).`);
    continue;
  }
  const lines = countLines(full);
  if (lines > rule.maxLines) {
    violations.push(
      `[ratchet] ${fileRel} has ${lines} lines (limit ${rule.maxLines}, target ${rule.targetLines}, ticket #${rule.ownerTicket}). Extract deep modules instead of growing god files.`,
    );
  } else if (lines < rule.maxLines) {
    const message = `[ratchet] ${fileRel} dropped to ${lines} lines below its ceiling ${rule.maxLines}. Tighten maxLines to ${lines} in scripts/loop/ratchet-limits.json so the smaller baseline cannot grow back.`;
    if (STRICT_RATCHET) {
      violations.push(message);
    } else {
      notices.push(message);
    }
  }
}

// 2b. shadcn/ui project configuration stays aligned with Vite + Radix + semantic tokens.
const shadcnConfigPath = path.join(REPO_ROOT, "packages/web/components.json");
if (!existsSync(shadcnConfigPath)) {
  violations.push("[shadcn] Missing packages/web/components.json (Radix-based shadcn/ui config).");
} else {
  try {
    const shadcnConfig = JSON.parse(readFileSync(shadcnConfigPath, "utf8"));
    if (!String(shadcnConfig.style ?? "").startsWith("radix")) {
      violations.push(
        `[shadcn] packages/web/components.json must use a Radix base style (got ${JSON.stringify(shadcnConfig.style)}).`,
      );
    }
    if (shadcnConfig.rsc !== false || shadcnConfig.tsx !== true) {
      violations.push("[shadcn] packages/web/components.json must set rsc=false and tsx=true.");
    }
    if (shadcnConfig.iconLibrary !== "lucide") {
      violations.push("[shadcn] packages/web/components.json must configure iconLibrary=lucide.");
    }
    if (
      shadcnConfig.tailwind?.css !== "src/styles.css" ||
      shadcnConfig.tailwind?.cssVariables !== true
    ) {
      violations.push(
        "[shadcn] packages/web/components.json must point tailwind.css at src/styles.css with cssVariables=true.",
      );
    }
    const aliases = shadcnConfig.aliases ?? {};
    if (
      !String(aliases.ui ?? "").endsWith("components/ui") ||
      !String(aliases.utils ?? "").endsWith("lib/utils") ||
      !String(aliases.components ?? "").endsWith("components")
    ) {
      violations.push(
        "[shadcn] packages/web/components.json aliases must resolve components, ui and utils under the web src tree.",
      );
    }
  } catch (error) {
    violations.push(
      `[shadcn] packages/web/components.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

// 3. Presentation/Business isolation for all Web UI modules under components/ (AGENTS.md).
// Hooks and container views own api.*, fetch, and WebSocket; presentational modules receive props.
const isolatedDirs = [path.join(REPO_ROOT, "packages/web/src/components")];
const forbiddenInIsolated = [
  // Skip URL text such as "https://api.example.com/v1" when scanning api.* identifiers.
  { regex: /(?<![/\w])api\.[a-zA-Z_$]/, label: "direct api.* call" },
  { regex: /\bnew\s+WebSocket\b/, label: "direct WebSocket construction" },
  { regex: /\bfetch\s*\(/, label: "direct fetch() call" },
  { regex: /from\s+["'][^"']*\/lib\/api(?:\.js|\.ts)?["']/, label: "import from lib/api" },
];

for (const dir of isolatedDirs) {
  const files = walkFiles(
    dir,
    (p) => /\.(ts|tsx)$/.test(p) && !/\.test\.(ts|tsx)$/.test(p),
  );
  for (const file of files) {
    const content = readFileSync(file, "utf8");
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) continue;
      for (const check of forbiddenInIsolated) {
        if (check.regex.test(line)) {
          violations.push(
            `[isolation] ${rel(file)}:${i + 1} violates AGENTS.md UI/business isolation (${check.label})`,
          );
        }
      }
    }
  }
}

// 3b. Brake 1 must include browser tests and the deterministic loop gates by default.
const loopScriptPath = path.join(REPO_ROOT, "scripts/loop/bootstrap-loop.sh");
if (!existsSync(loopScriptPath)) {
  violations.push("[gate] Missing scripts/loop/bootstrap-loop.sh.");
} else {
  const loopScript = readFileSync(loopScriptPath, "utf8");
  for (const command of [
    "pnpm test:browser",
    "pnpm run check:guardrails",
    "pnpm run check:traceability",
  ]) {
    if (!loopScript.includes(command)) {
      violations.push(`[gate] scripts/loop/bootstrap-loop.sh Brake 1 must run ${command}.`);
    }
  }
  if (!/^RUN_BROWSER_TESTS=1$/m.test(loopScript)) {
    violations.push(
      "[gate] scripts/loop/bootstrap-loop.sh must default RUN_BROWSER_TESTS=1 so Brake 1 catches browser regressions before review.",
    );
  }
  // Escalation commits must run from the integration repo root, and merge
  // trailers must deduplicate Skills entries (Ticket 02 /
  // principle-encode-lessons-in-structure).
  const loopScriptNoComments = loopScript
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
  const escalationBlock = loopScriptNoComments.match(
    /if \[ "\$SUCCESS" -ne 1 \]; then([\s\S]*?)git commit/,
  );
  if (!escalationBlock || !/^\s*cd "\$REPO_ROOT"\s*$/m.test(escalationBlock[1])) {
    violations.push(
      '[loop-hygiene] scripts/loop/bootstrap-loop.sh must cd "$REPO_ROOT" before committing ready-for-human escalations so the commit lands on the integration branch rather than inside the ticket worktree or caller cwd.',
    );
  }
  if (
    !/MERGE_SKILLS="\$\(dedupe_skills_csv "\$PICKED_SKILLS"/.test(loopScriptNoComments) ||
    !/Skills:\s*\$\{MERGE_SKILLS\}/.test(loopScriptNoComments)
  ) {
    violations.push(
      "[loop-hygiene] scripts/loop/bootstrap-loop.sh must dedupe merge commit Skills: trailers through dedupe_skills_csv so implement-spec/code-review paths are never listed twice.",
    );
  }
  const piInvocationLines = loopScriptNoComments
    .split(/\r?\n/)
    .filter((line) => /^\s*pi\s+(?:.*\s)?--model(?:\s|=)/.test(line));
  if (
    piInvocationLines.length < 2 ||
    piInvocationLines.some((line) => !line.includes("< /dev/null"))
  ) {
    violations.push(
      "[loop-hygiene] scripts/loop/bootstrap-loop.sh must redirect stdin from /dev/null on every pi --model invocation so headless loop runs cannot hang waiting on stdin.",
    );
  }
}

// 4. Web presentation guards: shared event contracts, Radix overlay stacking, shadcn styling.
const webSrcDir = path.join(REPO_ROOT, "packages/web/src");
const webFiles = walkFiles(
  webSrcDir,
  (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts") && !p.endsWith(".test.tsx"),
);

const stringConstRe =
  /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*(?:"([^"]+)"|'([^']+)'|`([^`]+)`)/g;
const customEventDispatchRe =
  /\bnew\s+CustomEvent\s*\(\s*(?:"([^"]+)"|'([^']+)'|`([^`]+)`|([A-Za-z_$][\w$]*))/g;
const eventListenerRe =
  /\baddEventListener\s*\(\s*(?:"([^"]+)"|'([^']+)'|`([^`]+)`|([A-Za-z_$][\w$]*))/g;
const radixOverlayImportRe =
  /from\s+["']@radix-ui\/react-(?:dialog|popover|dropdown-menu|tooltip)["']/;

const eventListeners = new Set();
const eventDispatches = [];

for (const file of webFiles) {
  const content = readFileSync(file, "utf8");
  const fileRel = rel(file);
  const consts = new Map();
  for (const match of content.matchAll(stringConstRe)) {
    const [, name, doubleQuoted, singleQuoted, templateQuoted] = match;
    consts.set(name, doubleQuoted ?? singleQuoted ?? templateQuoted ?? "");
  }
  const resolveName = (match) => {
    const [, doubleQuoted, singleQuoted, templateQuoted, identifier] = match;
    if (doubleQuoted ?? singleQuoted ?? templateQuoted) {
      return doubleQuoted ?? singleQuoted ?? templateQuoted;
    }
    return consts.get(identifier) ?? null;
  };
  for (const match of content.matchAll(eventListenerRe)) {
    const name = resolveName(match);
    if (name) eventListeners.add(name);
  }
  for (const match of content.matchAll(customEventDispatchRe)) {
    const name = resolveName(match);
    if (!name) continue;
    eventDispatches.push({
      name,
      fileRel,
      line: lineNumberAt(content, match.index ?? 0),
    });
  }

  if (radixOverlayImportRe.test(content)) {
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) continue;
      if (/(?<![\w-])zIndex\b/.test(line) || /(?<![\w-])z(?:-\[[^\]]+\]|-\d+\b|-auto\b)/.test(line)) {
        violations.push(
          `[shadcn] ${fileRel}:${i + 1} sets a manual z-index on a Radix overlay surface (let the primitive own stacking per .agents/skills/shadcn/rules/styling.md).`,
        );
      }
    }
  }

  if (
    /window\.addEventListener\(\s*["']keydown["']/.test(content) &&
    /\bEscape\b/.test(content) &&
    !/\bdefaultPrevented\b/.test(content)
  ) {
    violations.push(
      `[event-contract] ${fileRel} handles global Escape without honoring event.defaultPrevented first; Radix overlays would leak Escape into Shell shortcuts.`,
    );
  }
}

for (const dispatch of eventDispatches) {
  if (!eventListeners.has(dispatch.name)) {
    violations.push(
      `[event-contract] ${dispatch.fileRel}:${dispatch.line} dispatches CustomEvent "${dispatch.name}" with no addEventListener handler in packages/web/src.`,
    );
  }
}

const rawHexAllowlist = ratchetConfig.rawHexAllowlist ?? {};
const hexRegex = /#[0-9a-fA-F]{3,8}\b/g;

for (const file of webFiles) {
  const fileRel = rel(file);
  const content = readFileSync(file, "utf8");
  const lines = content.split(/\r?\n/);
  let hexCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/\bspace-[xy]-(?:\d+|px|\[)/.test(line)) {
      violations.push(
        `[shadcn] ${fileRel}:${i + 1} uses space-x-*/space-y-* (use flex + gap-* per .agents/skills/shadcn/SKILL.md)`,
      );
    }
    if (!/^\s*\/\//.test(line) && !/^\s*\*/.test(line)) {
      const matches = line.match(hexRegex);
      if (matches) hexCount += matches.length;
    }
  }

  const allowedHex = rawHexAllowlist[fileRel] ?? 0;
  if (hexCount > allowedHex) {
    violations.push(
      `[shadcn] ${fileRel} has ${hexCount} raw hex color literals (allowed ${allowedHex}). Use semantic CSS tokens from styles.css.`,
    );
  }
}

// 4a. Web translation keys stay canonical English so English locale never leaks
// Chinese; Chinese copy lives in the i18n dictionaries. Any Chinese literal
// t()/tr() key (including mixed-quote literals and ternary branches) fails.
const cjkTranslationKeyRe =
  /\b(?:t|tr)\(\s*(?:[^()]*[?:]\s*)?(?:"([^"\n]*[\u3400-\u9fff][^"\n]*)"|'([^'\n]*[\u3400-\u9fff][^'\n]*)'|`([^`]*[\u3400-\u9fff][^`]*)`)/g;
const stripSourceComments = (source, { blankTemplateBodies = false } = {}) => {
  const REGEX_PRECEDING_KEYWORDS = new Set([
    "return", "case", "throw", "in", "instanceof", "typeof", "void",
    "delete", "new", "else", "do", "of", "yield", "await", "export", "default",
  ]);
  const CONTROL_FLOW_PAREN_KEYWORDS = new Set(["if", "while", "for", "with"]);
  const out = [];
  let quote = null;
  let inTemplate = false;
  let braceDepth = 0;
  const templateBraceDepths = [];
  const parenStack = [];
  let canStartRegex = true;
  let lastWord = "";
  const prevNonWsChar = (index) => {
    for (let j = index - 1; j >= 0; j -= 1) {
      if (!/\s/.test(source[j])) return source[j];
    }
    return "";
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out.push(ch);
      if (ch === "\\" && i + 1 < source.length) {
        out.push(source[i + 1]);
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
        canStartRegex = false;
        lastWord = "";
      }
      continue;
    }
    if (inTemplate) {
      if (ch === "\\" && i + 1 < source.length) {
        if (blankTemplateBodies) {
          out.push(" ", source[i + 1] === "\n" ? "\n" : " ");
        } else {
          out.push(ch, source[i + 1]);
        }
        i += 1;
        continue;
      }
      if (ch === "`") {
        out.push(ch);
        inTemplate = false;
        canStartRegex = false;
        lastWord = "";
        continue;
      }
      if (ch === "$" && next === "{") {
        out.push("$", "{");
        inTemplate = false;
        braceDepth += 1;
        templateBraceDepths.push(braceDepth);
        canStartRegex = true;
        lastWord = "";
        i += 1;
        continue;
      }
      out.push(blankTemplateBodies ? (ch === "\n" ? "\n" : " ") : ch);
      continue;
    }
    if (/\s/.test(ch)) {
      out.push(ch);
      continue;
    }
    if (ch === "/") {
      if (next === "/") {
        i += 2;
        while (i < source.length && source[i] !== "\n" && source[i] !== "\r") {
          i += 1;
        }
        if (i < source.length) out.push(source[i]);
        continue;
      }
      if (next === "*") {
        out.push(" ", " ");
        i += 2;
        while (i < source.length) {
          if (source[i] === "*" && source[i + 1] === "/") {
            out.push(" ", " ");
            i += 1;
            break;
          }
          out.push(source[i] === "\n" ? "\n" : " ");
          i += 1;
        }
        continue;
      }
      const prevNonWs = prevNonWsChar(i);
      const isJsxTagSlash =
        next === ">" ||
        (prevNonWs === "<" &&
          /^[A-Za-z_$][\w$.-]*\s*>/.test(source.slice(i + 1, i + 64)));
      if (isJsxTagSlash) {
        out.push(ch);
        canStartRegex = false;
        lastWord = "";
        continue;
      }
      if (canStartRegex) {
        out.push(ch);
        let inCharClass = false;
        for (i += 1; i < source.length; i += 1) {
          const rch = source[i];
          out.push(rch);
          if (rch === "\\") {
            if (i + 1 < source.length && source[i + 1] !== "\n" && source[i + 1] !== "\r") {
              out.push(source[i + 1]);
              i += 1;
            }
            continue;
          }
          if (rch === "\n" || rch === "\r") break;
          if (inCharClass) {
            if (rch === "]") inCharClass = false;
            continue;
          }
          if (rch === "[") {
            inCharClass = true;
            continue;
          }
          if (rch === "/") break;
        }
        canStartRegex = false;
        lastWord = "";
        continue;
      }
      out.push(ch);
      if (next === "=") {
        out.push("=");
        i += 1;
      }
      canStartRegex = true;
      lastWord = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out.push(ch);
      lastWord = "";
      continue;
    }
    if (ch === "`") {
      inTemplate = true;
      out.push(ch);
      lastWord = "";
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i + 1 < source.length && /[A-Za-z0-9_$]/.test(source[i + 1])) i += 1;
      const word = source.slice(start, i + 1);
      out.push(word);
      if (prevNonWsChar(start) === ".") {
        canStartRegex = false;
        lastWord = "";
      } else {
        canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
        lastWord = word;
      }
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i + 1 < source.length && /[0-9A-Za-z_$.]/.test(source[i + 1])) i += 1;
      out.push(source.slice(start, i + 1));
      canStartRegex = false;
      lastWord = "";
      continue;
    }
    out.push(ch);
    if (ch === "{") {
      braceDepth += 1;
      canStartRegex = true;
      lastWord = "";
      continue;
    }
    if (ch === "}") {
      if (
        templateBraceDepths.length > 0 &&
        templateBraceDepths[templateBraceDepths.length - 1] === braceDepth
      ) {
        templateBraceDepths.pop();
        braceDepth -= 1;
        inTemplate = true;
        lastWord = "";
        continue;
      }
      if (braceDepth > 0) braceDepth -= 1;
      canStartRegex = true;
      lastWord = "";
      continue;
    }
    if (ch === "(") {
      parenStack.push(CONTROL_FLOW_PAREN_KEYWORDS.has(lastWord));
      canStartRegex = true;
      lastWord = "";
      continue;
    }
    if (ch === ")") {
      canStartRegex = parenStack.length > 0 ? parenStack.pop() : false;
      lastWord = "";
      continue;
    }
    if (ch === "]") {
      canStartRegex = false;
      lastWord = "";
      continue;
    }
    if ((ch === "+" && next === "+") || (ch === "-" && next === "-")) {
      out.push(next);
      i += 1;
      canStartRegex = false;
      lastWord = "";
      continue;
    }
    if (ch === "!") {
      lastWord = "";
      continue;
    }
    canStartRegex = ch !== ".";
    lastWord = "";
  }
  return out.join("");
};
for (const file of webFiles) {
  const fileRel = rel(file);
  const clean = stripSourceComments(readFileSync(file, "utf8"));
  const matches = [...clean.matchAll(cjkTranslationKeyRe)];
  for (const match of matches) {
    const line = lineNumberAt(clean, match.index ?? 0);
    violations.push(
      `[i18n-keys] ${fileRel}:${line} uses a Chinese literal as a t()/tr() key; use a canonical English key and keep Chinese copy in packages/web/src/lib/i18n*.ts.`,
    );
  }
}

// 4a-bis. Shared shadcn/ui primitives replace hand-rolled spinners and raw backdrops
// (Ticket 02 / principle-encode-lessons-in-structure).
const componentDir = path.join(REPO_ROOT, "packages/web/src/components");
const componentFiles = walkFiles(componentDir, (p) => /\.(ts|tsx)$/.test(p));
const spinnerPrimitiveRel = "packages/web/src/components/ui/spinner.tsx";
for (const file of componentFiles) {
  const fileRel = rel(file);
  const content = readFileSync(file, "utf8");
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) continue;
    if (fileRel !== spinnerPrimitiveRel && /\banimate-spin\b/.test(line)) {
      violations.push(
        `[shadcn-spinner] ${fileRel}:${i + 1} uses animate-spin directly; render <Spinner /> from packages/web/src/components/ui/spinner.tsx instead.`,
      );
    }
    const backdrop = line.match(/\bbg-(?:black|white)\//);
    if (backdrop) {
      violations.push(
        `[shadcn-backdrop] ${fileRel}:${i + 1} uses raw backdrop utility ${backdrop[0]}; use semantic tokens such as bg-bg-scrim from styles.css.`,
      );
    }
  }
}

// 4a-ter. Shared Checkbox primitive replaces raw type="checkbox" inputs outside ui/.
const uiComponentsPrefix = "packages/web/src/components/ui/";
for (const file of componentFiles) {
  const fileRel = rel(file);
  if (fileRel.startsWith(uiComponentsPrefix)) continue;
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) continue;
    if (/\btype\s*=\s*(?:\{\s*)?["']checkbox["']/.test(line)) {
      violations.push(
        `[shadcn-checkbox] ${fileRel}:${i + 1} renders a raw type="checkbox" input; use <Checkbox /> from packages/web/src/components/ui/checkbox.tsx instead.`,
      );
    }
  }
}

// 4a-ter-icon. Button icons using data-icon, <Spinner> inside <Button>, and
// direct child icons inside any <Button> (including icon-only and asChild
// triggers) let Button own sizing instead of manual size overrides.
const NON_ICON_BUTTON_CHILD_TAGS = new Set([
  "AlertBanner",
  "Avatar",
  "Badge",
  "BrandMark",
  "Button",
  "Card",
  "Checkbox",
  "ConfirmBar",
  "EmptyState",
  "Field",
  "FieldDescription",
  "FieldGroup",
  "FieldLabel",
  "FormField",
  "IconButton",
  "Input",
  "ModalDialog",
  "Progress",
  "SectionCard",
  "Select",
  "Separator",
  "Skeleton",
  "Switch",
  "Textarea",
  "Tooltip",
]);

function scanJsxButtonIconIssues(source, fileName = "snippet.tsx") {
  const issues = [];
  const manualSizeClassRe = /(?<![\w-])(?:size-(?:\d|\[)|[hw]-(?:\d|\[))/;
  const dataIconValueRe = /^\s*(?:inline-start|inline-end)\s*$/;
  const dataIconExprRe = /^\s*["'`](?:inline-start|inline-end)["'`]\s*$/;
  const iconButtonSizeRe = /^\s*(?:["'`]?)icon(?:-sm|-lg)?(?:["'`]?)\s*$/;
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

  const inspectOpening = (opening, selfClosing, ctx) => {
    const tagName = opening.tagName.getText(sf);
    let hasDataIcon = false;
    let hasSizeProp = false;
    let isIconOnlyButton = false;
    let hasAsChild = false;
    let hasManualSizeClass = false;

    for (const prop of opening.attributes.properties) {
      if (!ts.isJsxAttribute(prop)) continue;
      const attrName = prop.name.getText(sf);
      if (attrName === "asChild") {
        hasAsChild = true;
      }
      if (!prop.initializer) continue;
      let attrVal = "";
      let attrIsExpr = false;
      if (ts.isStringLiteral(prop.initializer)) {
        attrVal = prop.initializer.text;
      } else if (ts.isJsxExpression(prop.initializer) && prop.initializer.expression) {
        attrVal = prop.initializer.expression.getText(sf);
        attrIsExpr = true;
      }
      if (attrName === "data-icon") {
        if (
          (!attrIsExpr && dataIconValueRe.test(attrVal)) ||
          (attrIsExpr && dataIconExprRe.test(attrVal))
        ) {
          hasDataIcon = true;
        }
      } else if (attrName === "size") {
        hasSizeProp = true;
        if (tagName === "Button" && iconButtonSizeRe.test(attrVal)) {
          isIconOnlyButton = true;
        }
      } else if (attrName === "className") {
        if (manualSizeClassRe.test(attrVal)) {
          hasManualSizeClass = true;
        }
      }
    }

    const line = sf.getLineAndCharacterOfPosition(opening.getStart(sf)).line + 1;
    const insideButton = ctx.inButton;
    const insideLabeledButton = insideButton && !ctx.buttonIconOnly;

    if (/^[A-Z]/.test(tagName)) {
      if (hasDataIcon && (hasSizeProp || hasManualSizeClass)) {
        issues.push({
          line,
          tagName,
          reason: hasSizeProp
            ? `<${tagName}> with data-icon must not pass a manual size prop.`
            : `<${tagName}> with data-icon must not pass manual size-/w-/h- classes.`,
        });
      } else if (insideButton && tagName === "Spinner") {
        if (hasSizeProp || hasManualSizeClass) {
          issues.push({
            line,
            tagName,
            reason: `<Spinner> inside <Button> must not pass size prop or manual size-/w-/h- classes; use data-icon="inline-start".`,
          });
        } else if (insideLabeledButton && !hasDataIcon) {
          issues.push({
            line,
            tagName,
            reason: `<Spinner> inside <Button> must carry data-icon="inline-start" or data-icon="inline-end".`,
          });
        }
      } else if (
        insideButton &&
        ctx.directChildOfButton &&
        selfClosing &&
        (hasManualSizeClass || hasSizeProp) &&
        !NON_ICON_BUTTON_CHILD_TAGS.has(tagName)
      ) {
        issues.push({
          line,
          tagName,
          reason: hasSizeProp
            ? `<${tagName}> inside <Button> must not pass a manual size prop; let Button own icon sizing.`
            : `<${tagName}> inside <Button> must not pass manual size-/w-/h- classes; let Button own icon sizing.`,
        });
      }
    }

    return { tagName, isIconOnlyButton, hasAsChild };
  };

  const visit = (node, ctx) => {
    if (ts.isJsxSelfClosingElement(node)) {
      inspectOpening(node, true, ctx);
      for (const prop of node.attributes.properties) {
        visit(prop, { ...ctx, directChildOfButton: false });
      }
      return;
    }
    if (ts.isJsxElement(node)) {
      const info = inspectOpening(node.openingElement, false, ctx);
      for (const prop of node.openingElement.attributes.properties) {
        visit(prop, { ...ctx, directChildOfButton: false });
      }
      let childCtx;
      if (info.tagName === "Button") {
        childCtx = {
          inButton: true,
          buttonIconOnly: info.isIconOnlyButton,
          buttonAsChild: info.hasAsChild,
          directChildOfButton: true,
        };
      } else if (
        ctx.inButton &&
        ctx.directChildOfButton &&
        ctx.buttonAsChild &&
        /^[a-z]/.test(info.tagName)
      ) {
        childCtx = {
          inButton: true,
          buttonIconOnly: ctx.buttonIconOnly,
          buttonAsChild: false,
          directChildOfButton: true,
        };
      } else {
        childCtx = {
          inButton: ctx.inButton,
          buttonIconOnly: ctx.buttonIconOnly,
          buttonAsChild: false,
          directChildOfButton: false,
        };
      }
      for (const child of node.children) {
        visit(child, childCtx);
      }
      return;
    }
    if (ts.isJsxFragment(node)) {
      for (const child of node.children) {
        visit(child, ctx);
      }
      return;
    }
    if (ts.isJsxExpression(node)) {
      if (node.expression) visit(node.expression, ctx);
      return;
    }
    if (ts.isConditionalExpression(node)) {
      visit(node.condition, { ...ctx, directChildOfButton: false });
      visit(node.whenTrue, ctx);
      visit(node.whenFalse, ctx);
      return;
    }
    if (ts.isBinaryExpression(node)) {
      visit(node.left, { ...ctx, directChildOfButton: false });
      visit(node.right, ctx);
      return;
    }
    if (ts.isParenthesizedExpression(node)) {
      visit(node.expression, ctx);
      return;
    }
    ts.forEachChild(node, (child) =>
      visit(child, { ...ctx, directChildOfButton: false }),
    );
  };

  visit(sf, {
    inButton: false,
    buttonIconOnly: false,
    buttonAsChild: false,
    directChildOfButton: false,
  });
  return issues;
}

{
  const buttonIconFixtures = [
    {
      name: "data-icon paired with manual size class",
      source: '<ArrowRight className="size-4" data-icon="inline-end" />',
      expectCount: 1,
    },
    {
      name: "Spinner data-icon paired with size prop",
      source: '<Spinner size="sm" data-icon="inline-start" />',
      expectCount: 1,
    },
    {
      name: "Spinner size prop inside Button",
      source: '<Button type="submit"><Spinner size="sm" />Save</Button>',
      expectCount: 1,
    },
    {
      name: "Spinner manual size class inside Button",
      source: '<Button type="submit"><Spinner className="size-3.5" />Save</Button>',
      expectCount: 1,
    },
    {
      name: "Spinner with data-icon inside Button passes",
      source: '<Button type="submit"><Spinner data-icon="inline-start" />Save</Button>',
      expectCount: 0,
    },
    {
      name: "SectionCard with icon prop and nested clean Button passes",
      source:
        '<SectionCard icon={<Database className="size-[18px]" />} action={<Button><Download data-icon="inline-start" />Export</Button>} />',
      expectCount: 0,
    },
    {
      name: "SectionCard action with nested Button Spinner size prop fails",
      source:
        '<SectionCard action={<Button><Spinner size="sm" />Save</Button>} />',
      expectCount: 1,
    },
    {
      name: "JSX text apostrophe before Button Spinner violation still fails",
      source:
        '<div><p>Today\'s plan</p><Button type="submit"><Spinner size="sm" />Save</Button></div>',
      expectCount: 1,
    },
    {
      name: "JSX text apostrophe before data-icon manual size violation still fails",
      source:
        '<div><p>Don\'t panic</p><Button><Save data-icon="inline-start" className="size-4" />Save</Button></div>',
      expectCount: 1,
    },
    {
      name: "Nested prop expression inside Button preserves buttonDepth for Spinner",
      source: '<Button><Wrapper icon={<Spinner size="sm" />} />Save</Button>',
      expectCount: 1,
    },
    {
      name: "Manual size class on unlabeled icon inside labeled Button fails while comparison x < MAX is ignored",
      source:
        'const ok = x < MAX_COUNT && y > 0; const el = <Button><FileJson className="size-3.5" />Choose</Button>;',
      expectCount: 1,
    },
    {
      name: "Button asChild label direct icon manual size fails",
      source:
        '<Button asChild><label><FileJson className="size-3.5" />Choose</label></Button>',
      expectCount: 1,
    },
    {
      name: "Manual size prop on direct Button icon fails",
      source: '<Button><Check size={14} />Save</Button>',
      expectCount: 1,
    },
    {
      name: "Manual size class inside icon-only Button fails",
      source: '<Button size="icon"><Check className="size-4" /></Button>',
      expectCount: 1,
    },
    {
      name: "min-w-4 and max-h-6 utility classes are not misclassified as manual icon sizing",
      source:
        '<Button><Check className="min-w-4 max-h-6" data-icon="inline-start" />Save</Button>',
      expectCount: 0,
    },
    {
      name: "Decorative icon nested inside non-asChild span inside Button is allowed",
      source:
        '<Button><span><Activity className="size-3.5" /></span>Main</Button>',
      expectCount: 0,
    },
  ];
  for (const fixture of buttonIconFixtures) {
    const found = scanJsxButtonIconIssues(fixture.source);
    if (found.length !== fixture.expectCount) {
      violations.push(
        `[shadcn-button-icon] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) but found ${found.length}: ${JSON.stringify(found)}.`,
      );
    }
  }
}

for (const file of componentFiles) {
  const fileRel = rel(file);
  if (!fileRel.endsWith(".tsx") || /\.test\.tsx$/.test(fileRel)) continue;
  const found = scanJsxButtonIconIssues(readFileSync(file, "utf8"), fileRel);
  for (const issue of found) {
    violations.push(`[shadcn-button-icon] ${fileRel}:${issue.line} ${issue.reason}`);
  }
}

// 4a-ter-i18n. Hooks translate notices once; components render {notice.text}
// directly without t(notice.text) / t(notice?.text) / tr(<x>Notice.text)
// double-translation (principle-encode-lessons-in-structure).
const NOTICE_IDENTIFIER_RE = /(?:^|_)notice$|[a-z0-9]Notice$/;

function scanDoubleTranslatedNotices(source, fileName = "snippet.tsx") {
  const issues = [];
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

  const isNoticeTarget = (expr, scopes = []) => {
    const cur = unwrapTsExpression(expr);
    if (ts.isIdentifier(cur)) {
      for (let i = scopes.length - 1; i >= 0; i -= 1) {
        if (scopes[i].has(cur.text)) {
          const entry = scopes[i].get(cur.text);
          if (entry?.kind === "notice") return true;
          if (entry?.kind === "non-notice") return false;
          break;
        }
      }
      return NOTICE_IDENTIFIER_RE.test(cur.text);
    }
    if (ts.isPropertyAccessExpression(cur)) {
      return NOTICE_IDENTIFIER_RE.test(cur.name.text);
    }
    if (ts.isElementAccessExpression(cur) && cur.argumentExpression) {
      const arg = unwrapTsExpression(cur.argumentExpression);
      if (ts.isStringLiteral(arg)) return NOTICE_IDENTIFIER_RE.test(arg.text);
    }
    if (
      ts.isBinaryExpression(cur) &&
      (cur.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        cur.operatorToken.kind === ts.SyntaxKind.BarBarToken)
    ) {
      return isNoticeTarget(cur.left, scopes);
    }
    return false;
  };

  const findNoticeTextAccess = (expr, scopes) => {
    const cur = unwrapTsExpression(expr);
    if (ts.isIdentifier(cur)) {
      for (let i = scopes.length - 1; i >= 0; i -= 1) {
        if (scopes[i].has(cur.text)) {
          const entry = scopes[i].get(cur.text);
          return entry?.kind === "text" ? entry.expr : null;
        }
      }
      return null;
    }
    if (
      ts.isPropertyAccessExpression(cur) &&
      cur.name.text === "text" &&
      isNoticeTarget(cur.expression, scopes)
    ) {
      return cur.getText(sf);
    }
    if (
      ts.isElementAccessExpression(cur) &&
      cur.argumentExpression &&
      isNoticeTarget(cur.expression, scopes)
    ) {
      const arg = unwrapTsExpression(cur.argumentExpression);
      if (ts.isStringLiteral(arg) && arg.text === "text") {
        return cur.getText(sf);
      }
    }
    if (ts.isConditionalExpression(cur)) {
      return (
        findNoticeTextAccess(cur.whenTrue, scopes) ??
        findNoticeTextAccess(cur.whenFalse, scopes)
      );
    }
    if (ts.isBinaryExpression(cur)) {
      const kind = cur.operatorToken.kind;
      if (
        kind === ts.SyntaxKind.QuestionQuestionToken ||
        kind === ts.SyntaxKind.BarBarToken ||
        kind === ts.SyntaxKind.AmpersandAmpersandToken
      ) {
        return (
          findNoticeTextAccess(cur.left, scopes) ??
          findNoticeTextAccess(cur.right, scopes)
        );
      }
    }
    return null;
  };

  const resolveTranslateCallee = (expr) => {
    const callee = unwrapTsExpression(expr);
    if (ts.isIdentifier(callee)) {
      if (
        callee.text === "t" ||
        callee.text === "tr" ||
        callee.text === "translateError"
      ) {
        return { name: callee.text, argIndex: 0 };
      }
      if (callee.text === "translateText") {
        return { name: callee.text, argIndex: 1 };
      }
      return null;
    }
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "i18n" &&
      (callee.name.text === "t" || callee.name.text === "tr")
    ) {
      return {
        name: `${callee.expression.text}.${callee.name.text}`,
        argIndex: 0,
      };
    }
    return null;
  };

  const shadowBindingNames = (nameNode, scope) => {
    const names = new Set();
    collectBindingNames(nameNode, names);
    for (const name of names) {
      scope.set(name, null);
    }
  };

  const recordVariableDeclaration = (node, scopes) => {
    const currentScope = scopes[scopes.length - 1];
    if (!node.initializer) {
      shadowBindingNames(node.name, currentScope);
      return;
    }
    if (ts.isIdentifier(node.name)) {
      const matched = findNoticeTextAccess(node.initializer, scopes);
      if (matched) {
        currentScope.set(node.name.text, { kind: "text", expr: matched });
      } else if (isNoticeTarget(node.initializer, scopes)) {
        currentScope.set(node.name.text, { kind: "notice" });
      } else {
        currentScope.set(node.name.text, { kind: "non-notice" });
      }
      return;
    }
    if (
      ts.isObjectBindingPattern(node.name) &&
      isNoticeTarget(node.initializer, scopes)
    ) {
      const targetText = unwrapTsExpression(node.initializer).getText(sf);
      for (const element of node.name.elements) {
        if (element.dotDotDotToken || !ts.isIdentifier(element.name)) {
          shadowBindingNames(element.name, currentScope);
          continue;
        }
        const propName = element.propertyName
          ? ts.isIdentifier(element.propertyName) ||
            ts.isStringLiteral(element.propertyName)
            ? element.propertyName.text
            : null
          : element.name.text;
        if (propName === "text") {
          currentScope.set(element.name.text, {
            kind: "text",
            expr: `${targetText}.text`,
          });
        } else {
          currentScope.set(element.name.text, null);
        }
      }
      return;
    }
    shadowBindingNames(node.name, currentScope);
  };

  const isScopeNode = (node) =>
    ts.isBlock(node) ||
    ts.isCaseBlock(node) ||
    ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isCatchClause(node) ||
    ts.isFunctionLike(node);

  const visit = (node, scopes) => {
    if (ts.isCallExpression(node)) {
      const callee = resolveTranslateCallee(node.expression);
      if (callee && node.arguments.length > callee.argIndex) {
        const matchedExpr = findNoticeTextAccess(
          node.arguments[callee.argIndex],
          scopes,
        );
        if (matchedExpr) {
          issues.push({
            line:
              sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
            callee: callee.name,
            expr: matchedExpr,
            reason: `${callee.name}(${matchedExpr}) double-translates a hook-translated notice; render {${matchedExpr}} directly.`,
          });
        }
      }
    }

    if (ts.isVariableDeclaration(node)) {
      recordVariableDeclaration(node, scopes);
    }

    if (isScopeNode(node)) {
      const nextScope = new Map();
      if (ts.isFunctionLike(node)) {
        for (const param of node.parameters) {
          shadowBindingNames(param.name, nextScope);
        }
      } else if (ts.isCatchClause(node) && node.variableDeclaration) {
        shadowBindingNames(node.variableDeclaration.name, nextScope);
      }
      const nextScopes = [...scopes, nextScope];
      ts.forEachChild(node, (child) => visit(child, nextScopes));
      return;
    }

    ts.forEachChild(node, (child) => visit(child, scopes));
  };

  visit(sf, [new Map()]);
  return issues;
}

{
  const doubleNoticeFixtures = [
    {
      name: "catches t(notice.text)",
      source:
        "export function A({ notice }: any) { return <p>{t(notice.text)}</p>; }",
      expectCount: 1,
    },
    {
      name: "catches t(notice?.text)",
      source:
        'export function A({ notice }: any) { return <p>{notice?.text ? t(notice?.text) : t("Fallback")}</p>; }',
      expectCount: 1,
    },
    {
      name: "catches tr(antiNoiseNotice.text) and member <x>Notice?.text",
      source:
        'export function A({ antiNoiseNotice, data }: any) { return <p>{tr(antiNoiseNotice.text)}{t(data.saveNotice?.text ?? "Fallback")}</p>; }',
      expectCount: 2,
    },
    {
      name: "catches translateError(notice.text)",
      source:
        "export function A({ notice }: any) { return <p>{translateError(notice.text)}</p>; }",
      expectCount: 1,
    },
    {
      name: "catches translateText(locale, antiNoiseNotice.text)",
      source:
        "export function A({ locale, antiNoiseNotice }: any) { return <p>{translateText(locale, antiNoiseNotice.text)}</p>; }",
      expectCount: 1,
    },
    {
      name: "catches destructured const { text } = notice and aliased const msg = notice?.text",
      source:
        "export function A({ notice, saveNotice }: any) { const { text } = notice; const msg = saveNotice?.text; return <p>{t(text)}{tr(msg)}</p>; }",
      expectCount: 2,
    },
    {
      name: "ignores shadowed inner variable not derived from notice",
      source:
        'export function A({ notice }: any) { const { text } = notice; const renderLabel = () => { const text = "Literal key"; return <span>{t(text)}</span>; }; return <p>{text}{renderLabel()}</p>; }',
      expectCount: 0,
    },
    {
      name: "ignores comments mentioning t(notice.text)",
      source:
        "// t(notice.text)\n/* tr(antiNoiseNotice.text) */\nexport function A({ notice }: any) { return <p>{notice.text}</p>; }",
      expectCount: 0,
    },
    {
      name: "ignores string and template literals containing t(notice.text)",
      source:
        'export function A() { const s = "t(notice.text)"; const tpl = `tr(notice?.text)`; return <p>{s}{tpl}</p>; }',
      expectCount: 0,
    },
    {
      name: "catches destructured fallback notice ?? {} and aliased notice object",
      source:
        "export function A({ notice }: any) { const { text } = notice ?? {}; const n = notice; return <p>{t(text)}{tr(n.text)}</p>; }",
      expectCount: 2,
    },
    {
      name: 'allows valid {notice.text} and t("Literal key")',
      source:
        'export function A({ notice, antiNoiseNotice }: any) { return <div><p>{notice.text}</p><p>{notice?.text ?? t("Literal key")}</p><p>{antiNoiseNotice?.text}</p><span>{t("Literal key")}</span></div>; }',
      expectCount: 0,
    },
  ];
  for (const fixture of doubleNoticeFixtures) {
    const found = scanDoubleTranslatedNotices(fixture.source);
    if (found.length !== fixture.expectCount) {
      violations.push(
        `[no-double-translated-notice] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) but found ${found.length}: ${JSON.stringify(found)}.`,
      );
    }
  }
}

for (const file of componentFiles) {
  const fileRel = rel(file);
  if (!fileRel.endsWith(".tsx") || /\.test\.tsx$/.test(fileRel)) continue;
  const found = scanDoubleTranslatedNotices(readFileSync(file, "utf8"), fileRel);
  for (const issue of found) {
    violations.push(
      `[no-double-translated-notice] ${fileRel}:${issue.line} ${issue.reason}`,
    );
  }
}

// 4a-ter-bis. Custom Provider edits preserve Vault-encrypted headers unless the
// Owner explicitly clears or replaces them (Ticket 02 /
// principle-encode-lessons-in-structure).
const modelProvidersDraftPath = path.join(
  REPO_ROOT,
  "packages/web/src/lib/model-providers-draft.ts",
);
if (!existsSync(modelProvidersDraftPath)) {
  violations.push(
    "[provider-header-preservation] Missing packages/web/src/lib/model-providers-draft.ts.",
  );
} else {
  const draftSource = stripSourceComments(
    readFileSync(modelProvidersDraftPath, "utf8"),
  );
  const validateBody = extractMethodBody(
    draftSource,
    /^\s*export\s+function\s+validateCustomProviderDraft\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  if (!validateBody) {
    violations.push(
      "[provider-header-preservation] model-providers-draft.ts must implement validateCustomProviderDraft().",
    );
  } else if (
    !/if\s*\(\s*input\.editingProviderId\s*\)\s*\{\s*if\s*\(\s*!name\s*\|\|\s*!baseUrl\s*\)/.test(
      validateBody,
    )
  ) {
    violations.push(
      "[provider-header-preservation] validateCustomProviderDraft() must require non-empty name and baseUrl while editing a provider.",
    );
  }
  const updateBody = extractMethodBody(
    draftSource,
    /^\s*export\s+function\s+buildCustomProviderUpdateRequest\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  const compactUpdate = updateBody.replace(/\s+/g, "");
  if (
    !updateBody ||
    !compactUpdate.includes(
      "validated.hasHeaders?{headers:validated.headers}:validated.clearHeaders?{headers:null}:{}",
    )
  ) {
    violations.push(
      "[provider-header-preservation] buildCustomProviderUpdateRequest() must omit headers on blank input to preserve Vault headers, send headers: null only when clearHeaders is true, and send the parsed map when headers are entered.",
    );
  }
}
const customProviderStorePath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/llm/custom-provider-store.ts",
);
if (!existsSync(customProviderStorePath)) {
  violations.push(
    "[provider-header-preservation] Missing packages/control-plane/src/llm/custom-provider-store.ts.",
  );
} else {
  const storeSource = stripSourceComments(
    readFileSync(customProviderStorePath, "utf8"),
  );
  const storeUpdateBody = extractMethodBody(
    storeSource,
    /^\s*update\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  if (!/request\.headers\s*!==\s*undefined/.test(storeUpdateBody)) {
    violations.push(
      "[provider-header-preservation] CustomProviderStore.update() must treat request.headers !== undefined (omitted preserves, null clears) as the Vault header seam.",
    );
  }
}
const customProvidersPanelPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/custom-providers-panel.tsx",
);
const customProviderFormPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/custom-provider-form.tsx",
);
if (!existsSync(customProvidersPanelPath) || !existsSync(customProviderFormPath)) {
  violations.push(
    "[provider-header-preservation] Missing packages/web/src/components/settings/custom-providers-panel.tsx or custom-provider-form.tsx.",
  );
} else {
  const customProvidersPanelSource = stripSourceComments(
    readFileSync(customProvidersPanelPath, "utf8"),
  );
  if (
    !/import\s*\{[^}]*\bCustomProviderForm\b[^}]*\}\s*from\s*["']\.\/custom-provider-form["']/.test(
      customProvidersPanelSource,
    ) ||
    !customProvidersPanelSource.includes("<CustomProviderForm")
  ) {
    violations.push(
      "[provider-header-preservation] custom-providers-panel.tsx must import and render <CustomProviderForm /> from ./custom-provider-form.",
    );
  }
  const customProviderFormSource = stripSourceComments(
    readFileSync(customProviderFormPath, "utf8"),
  );
  for (const token of [
    '"custom-provider-clear-headers"',
    "<Checkbox",
    "editingHeaderNames.join",
    "aria-busy",
    "<Spinner",
  ]) {
    if (!customProviderFormSource.includes(token)) {
      violations.push(
        `[provider-header-preservation] custom-provider-form.tsx must render the saved Vault header note and custom-provider-clear-headers <Checkbox> affordance (${token}).`,
      );
    }
  }
}

// 4a-ter-ter. MCP Connector edits preserve Vault-encrypted headers/env unless the
// Owner explicitly clears or replaces them (Ticket 01 /
// principle-encode-lessons-in-structure).
const mcpDraftPath = path.join(
  REPO_ROOT,
  "packages/web/src/lib/mcp-connector-draft.ts",
);
if (!existsSync(mcpDraftPath)) {
  violations.push(
    "[mcp-secret-preservation] Missing packages/web/src/lib/mcp-connector-draft.ts.",
  );
} else {
  const mcpDraftSource = stripSourceComments(
    readFileSync(mcpDraftPath, "utf8"),
  );
  for (const fn of ["validateMcpServerDraft", "buildMcpServerUpdateRequest"]) {
    if (!new RegExp(`export\\s+function\\s+${fn}\\b`).test(mcpDraftSource)) {
      violations.push(
        `[mcp-secret-preservation] mcp-connector-draft.ts must export ${fn}().`,
      );
    }
  }
  const mcpUpdateBody = extractMethodBody(
    mcpDraftSource,
    /^\s*export\s+function\s+buildMcpServerUpdateRequest\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  const compactMcpUpdate = mcpUpdateBody.replace(/\s+/g, "");
  for (const expected of [
    "validated.hasHeaders?{headers:validated.headers}:validated.clearHeaders?{headers:null}:{}",
    "validated.hasEnv?{env:validated.env}:validated.clearEnv?{env:null}:{}",
  ]) {
    if (!compactMcpUpdate.includes(expected)) {
      violations.push(
        "[mcp-secret-preservation] buildMcpServerUpdateRequest() must omit headers/env on blank input to preserve Vault secrets, send headers: null / env: null only when clearHeaders / clearEnv is true, and send the parsed map for replacement secrets.",
      );
    }
  }
}
const mcpServicePath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/connectors/mcp/service.ts",
);
if (!existsSync(mcpServicePath)) {
  violations.push(
    "[mcp-secret-preservation] Missing packages/control-plane/src/connectors/mcp/service.ts.",
  );
} else {
  const mcpServiceSource = stripSourceComments(
    readFileSync(mcpServicePath, "utf8"),
  );
  const mcpServiceUpdateBody = extractMethodBody(
    mcpServiceSource,
    /^\s*async\s+updateServer\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  for (const token of [
    "input.headers !== undefined",
    "input.headers === null",
    "input.env !== undefined",
    "input.env === null",
  ]) {
    if (!mcpServiceUpdateBody.includes(token)) {
      violations.push(
        `[mcp-secret-preservation] McpConnectorService.updateServer() must branch on input.headers/input.env presence and support explicit null clearing (${token}).`,
      );
    }
  }
}
const mcpServerFormPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/connectors/mcp-server-form.tsx",
);
const mcpTransportFieldsPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/connectors/mcp-transport-fields.tsx",
);
if (!existsSync(mcpServerFormPath) || !existsSync(mcpTransportFieldsPath)) {
  violations.push(
    "[mcp-secret-preservation] Missing packages/web/src/components/connectors/mcp-server-form.tsx or mcp-transport-fields.tsx.",
  );
} else {
  const mcpServerFormSource = stripSourceComments(
    readFileSync(mcpServerFormPath, "utf8"),
  );
  if (
    !mcpServerFormSource.includes("<Card") ||
    !/import\s*\{[^}]*\bMcpTransportFields\b[^}]*\}\s*from\s*["']\.\/mcp-transport-fields["']/.test(
      mcpServerFormSource,
    ) ||
    !mcpServerFormSource.includes("<McpTransportFields") ||
    !mcpServerFormSource.includes("aria-busy") ||
    !mcpServerFormSource.includes("<Spinner")
  ) {
    violations.push(
      "[mcp-secret-preservation] mcp-server-form.tsx must render the glass Card wrapper, import/render <McpTransportFields /> from ./mcp-transport-fields, set aria-busy, and render <Spinner />.",
    );
  }
  const mcpTransportFieldsSource = stripSourceComments(
    readFileSync(mcpTransportFieldsPath, "utf8"),
  );
  for (const token of [
    "mcp-clear-headers",
    "mcp-clear-env",
    "<Checkbox",
    "editingHeaderNames.join",
    "editingEnvNames.join",
  ]) {
    if (!mcpTransportFieldsSource.includes(token)) {
      violations.push(
        `[mcp-secret-preservation] mcp-transport-fields.tsx must render mcp-clear-headers / mcp-clear-env <Checkbox> controls and saved header/env notes (${token}).`,
      );
    }
  }
}

// 4a-ter-quater. Notification Webhook edits preserve Vault-encrypted headers
// unless the Owner explicitly clears or replaces them, share one header parser,
// and wrap Vault + SQLite mutations in synchronous transactions.
const vaultHeadersPath = path.join(
  REPO_ROOT,
  "packages/web/src/lib/vault-headers.ts",
);
if (!existsSync(vaultHeadersPath)) {
  violations.push(
    "[webhook-header-preservation] Missing packages/web/src/lib/vault-headers.ts.",
  );
} else {
  const vaultHeadersSource = stripSourceComments(
    readFileSync(vaultHeadersPath, "utf8"),
  );
  if (!/export\s+function\s+parseVaultHeadersInput\b/.test(vaultHeadersSource)) {
    violations.push(
      "[webhook-header-preservation] vault-headers.ts must export parseVaultHeadersInput().",
    );
  }
}
const webhookDraftPath = path.join(
  REPO_ROOT,
  "packages/web/src/lib/webhook-draft.ts",
);
if (!existsSync(webhookDraftPath)) {
  violations.push(
    "[webhook-header-preservation] Missing packages/web/src/lib/webhook-draft.ts.",
  );
} else {
  const webhookDraftSource = stripSourceComments(
    readFileSync(webhookDraftPath, "utf8"),
  );
  for (const fn of ["validateWebhookDraft", "buildWebhookUpdateRequest"]) {
    if (!new RegExp(`export\\s+function\\s+${fn}\\b`).test(webhookDraftSource)) {
      violations.push(
        `[webhook-header-preservation] webhook-draft.ts must export ${fn}().`,
      );
    }
  }
  const webhookUpdateBody = extractMethodBody(
    webhookDraftSource,
    /^\s*export\s+function\s+buildWebhookUpdateRequest\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  const compactWebhookUpdate = webhookUpdateBody.replace(/\s+/g, "");
  if (
    !compactWebhookUpdate.includes(
      "validated.hasHeaders?{headers:validated.headers}:validated.clearHeaders?{headers:null}:{}",
    )
  ) {
    violations.push(
      "[webhook-header-preservation] buildWebhookUpdateRequest() must omit headers on blank input to preserve Vault headers, send headers: null only when clearHeaders is true, and send the parsed map for replacement headers.",
    );
  }
}
const webhookStorePath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/notifications/webhook-store.ts",
);
if (!existsSync(webhookStorePath)) {
  violations.push(
    "[webhook-header-preservation] Missing packages/control-plane/src/notifications/webhook-store.ts.",
  );
} else {
  const webhookStoreSource = stripSourceComments(
    readFileSync(webhookStorePath, "utf8"),
  );
  for (const method of ["createWebhook", "updateWebhook", "deleteWebhook"]) {
    const methodBody = extractMethodBody(
      webhookStoreSource,
      new RegExp(`^\\s*${method}\\s*\\([^)]*\\)\\s*(?::[^{]+)?\\{`, "m"),
    );
    if (!methodBody.includes("this.db.transaction(")) {
      violations.push(
        `[webhook-header-preservation] WebhookStore.${method}() must wrap Vault and SQLite mutations inside this.db.transaction().`,
      );
    }
    if (
      method === "updateWebhook" &&
      !methodBody.includes("request.headers !== undefined")
    ) {
      violations.push(
        "[webhook-header-preservation] WebhookStore.updateWebhook() must branch on request.headers !== undefined (omitted preserves, null clears).",
      );
    }
  }
}
const webhookSectionCardPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/notifications/webhook-section-card.tsx",
);
const webhookFormPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/notifications/webhook-form.tsx",
);
if (!existsSync(webhookSectionCardPath) || !existsSync(webhookFormPath)) {
  violations.push(
    "[webhook-header-preservation] Missing packages/web/src/components/notifications/webhook-section-card.tsx or webhook-form.tsx.",
  );
} else {
  const webhookCardSource = stripSourceComments(
    readFileSync(webhookSectionCardPath, "utf8"),
  );
  if (
    !webhookCardSource.includes("<Card") ||
    !/import\s*\{[^}]*\bWebhookForm\b[^}]*\}\s*from\s*["']\.\/webhook-form["']/.test(
      webhookCardSource,
    ) ||
    !webhookCardSource.includes("<WebhookForm")
  ) {
    violations.push(
      "[webhook-header-preservation] webhook-section-card.tsx must render the Card container and import/render <WebhookForm /> from ./webhook-form.",
    );
  }
  const webhookFormSource = stripSourceComments(
    readFileSync(webhookFormPath, "utf8"),
  );
  for (const token of [
    "webhook-clear-headers",
    "<Checkbox",
    "editingHeaderNames.join",
    "aria-busy",
    "<Spinner",
  ]) {
    if (!webhookFormSource.includes(token)) {
      violations.push(
        `[webhook-header-preservation] webhook-form.tsx must render the saved Vault header notice, webhook-clear-headers <Checkbox> control, aria-busy, and <Spinner /> (${token}).`,
      );
    }
  }
}

// 4a-ter-quinquies. Web Search Vault API keys support tri-state preservation,
// atomic Vault + SQLite transactions, safe hook concurrency, and shadcn/ui icon hygiene.
const searchSettingsPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/web/search-settings.ts",
);
if (!existsSync(searchSettingsPath)) {
  violations.push(
    "[search-key-preservation] Missing packages/control-plane/src/web/search-settings.ts.",
  );
} else {
  const searchSettingsSource = stripSourceComments(
    readFileSync(searchSettingsPath, "utf8"),
  );
  const updateBody = extractMethodBody(
    searchSettingsSource,
    /^\s*update\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  for (const token of [
    "this.db.transaction(",
    "this.vault.deleteSecret(",
    "=== null",
  ]) {
    if (!updateBody.includes(token)) {
      violations.push(
        `[search-key-preservation] SearchSettingsService.update() must wrap Vault and SQLite mutations inside this.db.transaction() and explicitly call deleteSecret on null (${token}).`,
      );
    }
  }
}
const searchDraftPath = path.join(
  REPO_ROOT,
  "packages/web/src/lib/search-settings-draft.ts",
);
if (!existsSync(searchDraftPath)) {
  violations.push(
    "[search-key-preservation] Missing packages/web/src/lib/search-settings-draft.ts.",
  );
} else {
  const searchDraftSource = stripSourceComments(
    readFileSync(searchDraftPath, "utf8"),
  );
  if (
    !/export\s+function\s+buildSearchSettingsUpdateRequest\b/.test(
      searchDraftSource,
    )
  ) {
    violations.push(
      "[search-key-preservation] search-settings-draft.ts must export buildSearchSettingsUpdateRequest().",
    );
  }
  const builderBody = extractMethodBody(
    searchDraftSource,
    /^\s*export\s+function\s+buildSearchSettingsUpdateRequest\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  if (!builderBody.includes("clearApiKey") || !builderBody.includes("= null")) {
    violations.push(
      "[search-key-preservation] buildSearchSettingsUpdateRequest() must send null only when clearApiKey is true.",
    );
  }
}
const useSearchSettingsPath = path.join(
  REPO_ROOT,
  "packages/web/src/hooks/use-search-settings.ts",
);
if (!existsSync(useSearchSettingsPath)) {
  violations.push(
    "[search-key-preservation] Missing packages/web/src/hooks/use-search-settings.ts.",
  );
} else {
  const useSearchSource = stripSourceComments(
    readFileSync(useSearchSettingsPath, "utf8"),
  );
  for (const token of ["mountedRef", "busyRef"]) {
    if (!useSearchSource.includes(token)) {
      violations.push(
        `[search-key-preservation] use-search-settings.ts must guard lifecycle and concurrency with ${token}.`,
      );
    }
  }
}
const searchSettingsCardPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/search-settings-card.tsx",
);
if (!existsSync(searchSettingsCardPath)) {
  violations.push(
    "[search-key-preservation] Missing packages/web/src/components/settings/search-settings-card.tsx.",
  );
} else {
  const searchCardSource = stripSourceComments(
    readFileSync(searchSettingsCardPath, "utf8"),
  );
  for (const token of [
    "search-clear-api-key",
    "<Checkbox",
    "aria-busy",
    '<Spinner data-icon="inline-start"',
  ]) {
    if (!searchCardSource.includes(token)) {
      violations.push(
        `[search-key-preservation] search-settings-card.tsx must render search-clear-api-key <Checkbox>, aria-busy, and <Spinner data-icon="inline-start" (${token}).`,
      );
    }
  }
}
const ownerTimezoneCardPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/owner-timezone-card.tsx",
);
if (!existsSync(ownerTimezoneCardPath)) {
  violations.push(
    "[search-key-preservation] Missing packages/web/src/components/settings/owner-timezone-card.tsx.",
  );
} else {
  const timezoneCardSource = stripSourceComments(
    readFileSync(ownerTimezoneCardPath, "utf8"),
  );
  for (const token of ["aria-busy", '<Spinner data-icon="inline-start"']) {
    if (!timezoneCardSource.includes(token)) {
      violations.push(
        `[search-key-preservation] owner-timezone-card.tsx must apply aria-busy and <Spinner data-icon="inline-start" (${token}).`,
      );
    }
  }
}

// 4a-ter-sexies. Website Credentials Vault hardening, Sentinel Passthrough
// toggle persistence, and Passkey shadcn/ui conventions stay encoded in source.
const websiteCredentialsServicePath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/credentials/service.ts",
);
if (!existsSync(websiteCredentialsServicePath)) {
  violations.push(
    "[credentials-passthrough-hardening] Missing packages/control-plane/src/credentials/service.ts.",
  );
} else {
  const credsSource = stripSourceComments(
    readFileSync(websiteCredentialsServicePath, "utf8"),
  );
  const createBody = extractMethodBody(
    credsSource,
    /^\s*create\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  for (const token of ["requireTrimmedField(", "requireNonBlankPassword("]) {
    if (!createBody.includes(token)) {
      violations.push(
        `[credentials-passthrough-hardening] WebsiteCredentialService.create() must validate trimmed fields and non-blank password (${token}).`,
      );
    }
  }
  const updateBody = extractMethodBody(
    credsSource,
    /^\s*update\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  for (const token of [
    "requireTrimmedField(",
    "requireNonBlankPassword(",
    "input.password !== undefined",
    "existing.passwordCiphertext",
  ]) {
    if (!updateBody.includes(token)) {
      violations.push(
        `[credentials-passthrough-hardening] WebsiteCredentialService.update() must validate trimmed fields, preserve existing password ciphertext when omitted, and reject blank passwords (${token}).`,
      );
    }
  }
}
const useWebsiteCredentialsPath = path.join(
  REPO_ROOT,
  "packages/web/src/hooks/use-website-credentials.ts",
);
if (!existsSync(useWebsiteCredentialsPath)) {
  violations.push(
    "[credentials-passthrough-hardening] Missing packages/web/src/hooks/use-website-credentials.ts.",
  );
} else {
  const useCredsSource = stripSourceComments(
    readFileSync(useWebsiteCredentialsPath, "utf8"),
  );
  for (const token of [
    "DEFAULT_CREDENTIAL_REVEAL_TIMEOUT_MS",
    "mountedRef",
    "busyRef",
    "revealTimersRef",
    "clearTimeout(",
  ]) {
    if (!useCredsSource.includes(token)) {
      violations.push(
        `[credentials-passthrough-hardening] use-website-credentials.ts must enforce lifecycle, concurrency, and reveal-timer cleanup (${token}).`,
      );
    }
  }
}
const secureCredentialStoragePath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/secure-credential-storage.tsx",
);
const websiteCredentialFormPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/website-credential-form.tsx",
);
if (
  !existsSync(secureCredentialStoragePath) ||
  !existsSync(websiteCredentialFormPath)
) {
  violations.push(
    "[credentials-passthrough-hardening] Missing packages/web/src/components/settings/secure-credential-storage.tsx or website-credential-form.tsx.",
  );
} else {
  const secureStorageSource = stripSourceComments(
    readFileSync(secureCredentialStoragePath, "utf8"),
  );
  if (
    !/import\s*\{[^}]*\bWebsiteCredentialForm\b[^}]*\}\s*from\s*["']\.\/website-credential-form["']/.test(
      secureStorageSource,
    ) ||
    !secureStorageSource.includes("<WebsiteCredentialForm")
  ) {
    violations.push(
      "[credentials-passthrough-hardening] secure-credential-storage.tsx must import and render <WebsiteCredentialForm /> from ./website-credential-form.",
    );
  }
  const credentialFormSource = stripSourceComments(
    readFileSync(websiteCredentialFormPath, "utf8"),
  );
  for (const token of [
    "data-editing",
    "aria-busy",
    '<Spinner data-icon="inline-start"',
  ]) {
    if (!credentialFormSource.includes(token)) {
      violations.push(
        `[credentials-passthrough-hardening] website-credential-form.tsx must expose data-editing, aria-busy, and <Spinner data-icon="inline-start" (${token}).`,
      );
    }
  }
}
const sentinelApiPath = path.join(
  REPO_ROOT,
  "packages/web/src/lib/api/sentinel.ts",
);
if (!existsSync(sentinelApiPath)) {
  violations.push(
    "[credentials-passthrough-hardening] Missing packages/web/src/lib/api/sentinel.ts.",
  );
} else {
  const sentinelApiSource = stripSourceComments(
    readFileSync(sentinelApiPath, "utf8"),
  );
  for (const token of [
    "updatePassthroughDomain:",
    "/api/sentinel/passthrough/",
    "PUT",
  ]) {
    if (!sentinelApiSource.includes(token)) {
      violations.push(
        `[credentials-passthrough-hardening] sentinelApi must wire PUT /api/sentinel/passthrough/:id via updatePassthroughDomain (${token}).`,
      );
    }
  }
}
const usePassthroughDomainsPath = path.join(
  REPO_ROOT,
  "packages/web/src/hooks/use-passthrough-domains.ts",
);
if (!existsSync(usePassthroughDomainsPath)) {
  violations.push(
    "[credentials-passthrough-hardening] Missing packages/web/src/hooks/use-passthrough-domains.ts.",
  );
} else {
  const usePassthroughSource = stripSourceComments(
    readFileSync(usePassthroughDomainsPath, "utf8"),
  );
  if (!/export\s+function\s+usePassthroughDomains\b/.test(usePassthroughSource)) {
    violations.push(
      "[credentials-passthrough-hardening] use-passthrough-domains.ts must export usePassthroughDomains().",
    );
  }
  for (const token of [
    "mountedRef",
    "busyRef",
    "api.updatePassthroughDomain(",
  ]) {
    if (!usePassthroughSource.includes(token)) {
      violations.push(
        `[credentials-passthrough-hardening] use-passthrough-domains.ts must guard lifecycle/concurrency and persist toggles via api.updatePassthroughDomain (${token}).`,
      );
    }
  }
}
const directNetworkDetailPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/permissions/permissions-direct-network-detail.tsx",
);
if (!existsSync(directNetworkDetailPath)) {
  violations.push(
    "[credentials-passthrough-hardening] Missing packages/web/src/components/settings/permissions/permissions-direct-network-detail.tsx.",
  );
} else {
  const directNetworkSource = stripSourceComments(
    readFileSync(directNetworkDetailPath, "utf8"),
  );
  for (const token of [
    "<Switch",
    "passthrough-domain-toggle",
    "passthrough-domain-description",
    "aria-busy",
    '<Spinner data-icon="inline-start"',
  ]) {
    if (!directNetworkSource.includes(token)) {
      violations.push(
        `[credentials-passthrough-hardening] permissions-direct-network-detail.tsx must render passthrough-domain-toggle <Switch>, description input, aria-busy, and <Spinner data-icon="inline-start" (${token}).`,
      );
    }
  }
}
const passkeySettingsPanelPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/views/passkey-settings-panel.tsx",
);
if (!existsSync(passkeySettingsPanelPath)) {
  violations.push(
    "[credentials-passthrough-hardening] Missing packages/web/src/components/views/passkey-settings-panel.tsx.",
  );
} else {
  const passkeySource = stripSourceComments(
    readFileSync(passkeySettingsPanelPath, "utf8"),
  );
  for (const token of [
    '<Card variant="glass"',
    "aria-busy",
    '<Spinner data-icon="inline-start"',
  ]) {
    if (!passkeySource.includes(token)) {
      violations.push(
        `[credentials-passthrough-hardening] passkey-settings-panel.tsx must use <Card variant="glass">, aria-busy, and <Spinner data-icon="inline-start" (${token}).`,
      );
    }
  }
}

// 4a-ter-quinquies. Data Controls export security headers, synchronous hook
// concurrency guards, and shadcn/ui busy hygiene (principle-encode-lessons-in-structure).
const dataControlsRoutesPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/data-controls-routes.ts",
);
if (!existsSync(dataControlsRoutesPath)) {
  violations.push(
    "[data-export-security] Missing packages/control-plane/src/http/routes/data-controls-routes.ts.",
  );
} else {
  const dataControlsRoutesSource = stripSourceComments(
    readFileSync(dataControlsRoutesPath, "utf8"),
  );
  const exportHandlerBody = extractMethodBody(
    dataControlsRoutesSource,
    /app\.get\(\s*["']\/api\/data\/export["']\s*,\s*async\s*\([^)]*\)\s*=>\s*\{/,
  );
  if (
    !exportHandlerBody ||
    !/cache-control[\s\S]*?no-store/i.test(exportHandlerBody)
  ) {
    violations.push(
      "[data-export-security] GET /api/data/export in data-controls-routes.ts must set Cache-Control: no-store.",
    );
  }
  if (
    !exportHandlerBody ||
    !/content-disposition[\s\S]*?attachment/i.test(exportHandlerBody)
  ) {
    violations.push(
      "[data-export-security] GET /api/data/export in data-controls-routes.ts must set Content-Disposition: attachment.",
    );
  }
}
const workspaceRoutesExportPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/workspace-routes.ts",
);
if (existsSync(workspaceRoutesExportPath)) {
  const workspaceRoutesSource = stripSourceComments(
    readFileSync(workspaceRoutesExportPath, "utf8"),
  );
  const memoryExportBody = extractMethodBody(
    workspaceRoutesSource,
    /app\.get\(\s*["']\/api\/memories\/export["'][\s\S]{0,120}?\{/,
  );
  if (
    !memoryExportBody ||
    !/cache-control[\s\S]*?no-store/i.test(memoryExportBody)
  ) {
    violations.push(
      "[data-export-security] GET /api/memories/export in workspace-routes.ts must set Cache-Control: no-store.",
    );
  }
}
const useDataControlsPath = path.join(
  REPO_ROOT,
  "packages/web/src/hooks/use-data-controls.ts",
);
if (!existsSync(useDataControlsPath)) {
  violations.push(
    "[data-export-security] Missing packages/web/src/hooks/use-data-controls.ts.",
  );
} else {
  const useDataControlsSource = stripSourceComments(
    readFileSync(useDataControlsPath, "utf8"),
  );
  for (const token of [
    "mountedRef.current = true",
    "mountedRef.current = false",
    "busyRef.current = null",
  ]) {
    if (!useDataControlsSource.includes(token)) {
      violations.push(
        `[data-export-security] use-data-controls.ts must enforce StrictMode lifecycle & synchronous busyRef unlock (${token}).`,
      );
    }
  }
  const importFileBody = extractMethodBody(
    useDataControlsSource,
    /const\s+importFile\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
  );
  if (
    !importFileBody ||
    !/busyRef\.current\s*=\s*["']memory-import["'][\s\S]*?await\s+file\.text\(\)/.test(
      importFileBody,
    )
  ) {
    violations.push(
      "[data-export-security] use-data-controls.ts importFile() must acquire busyRef synchronously before awaiting file.text().",
    );
  }
}
const useSandboxResetPath = path.join(
  REPO_ROOT,
  "packages/web/src/hooks/use-sandbox-reset.ts",
);
if (!existsSync(useSandboxResetPath)) {
  violations.push(
    "[data-export-security] Missing packages/web/src/hooks/use-sandbox-reset.ts.",
  );
} else {
  const useSandboxResetSource = stripSourceComments(
    readFileSync(useSandboxResetPath, "utf8"),
  );
  for (const token of [
    "mountedRef.current = true",
    "mountedRef.current = false",
    "busyRef.current = false",
  ]) {
    if (!useSandboxResetSource.includes(token)) {
      violations.push(
        `[data-export-security] use-sandbox-reset.ts must enforce StrictMode lifecycle & synchronous busyRef unlock (${token}).`,
      );
    }
  }
}
const dataControlsPanelChecks = [
  {
    fileRel: "packages/web/src/components/settings/data-controls-panel.tsx",
    tokens: ["aria-busy", '<Spinner data-icon="inline-start"', "DataMemoryCard", "DataResetCard"],
  },
  {
    fileRel: "packages/web/src/components/settings/data-memory-card.tsx",
    tokens: ["aria-busy", '<Spinner data-icon="inline-start"', "<FieldGroup", "<Field"],
  },
  {
    fileRel: "packages/web/src/components/settings/data-reset-card.tsx",
    tokens: ["aria-busy", '<Spinner data-icon="inline-start"', "<FieldGroup", "<Field"],
  },
];
for (const check of dataControlsPanelChecks) {
  const fullPath = path.join(REPO_ROOT, check.fileRel);
  if (!existsSync(fullPath)) {
    violations.push(`[data-export-security] Missing ${check.fileRel}.`);
    continue;
  }
  const source = stripSourceComments(readFileSync(fullPath, "utf8"));
  for (const token of check.tokens) {
    if (!source.includes(token)) {
      violations.push(
        `[data-export-security] ${check.fileRel} must enforce busy and Field layout hygiene (${token}).`,
      );
    }
  }
}

// 4a-ter-sexies. Settings hooks lifecycle, GLOSSARY terminology & global busy
// hygiene (principle-encode-lessons-in-structure).
const settingsHooksLifecycleRules = [
  {
    fileRel: "packages/web/src/hooks/use-heartbeat-settings.ts",
    requiredTokens: [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef.current += 1",
      "busyRef.current = false",
    ],
  },
  {
    fileRel: "packages/web/src/hooks/use-owner-settings.ts",
    requiredTokens: [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef.current += 1",
      "busyRef.current = false",
      "Routine schedules",
    ],
    forbiddenRe: /cron\s+schedules/i,
    forbiddenHint: 'must use GLOSSARY terminology "Routine schedules" instead of "Cron schedules"',
  },
  {
    fileRel: "packages/web/src/hooks/use-memory-settings.ts",
    requiredTokens: [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef.current += 1",
      "providersLoadSeqRef",
      "busyRef.current = null",
    ],
  },
  {
    fileRel: "packages/web/src/components/assistant/assistant-profile-header.tsx",
    requiredTokens: [
      "aria-busy",
      '<Spinner data-icon="inline-start"',
      '<Check data-icon="inline-start"',
    ],
  },
  {
    fileRel: "packages/web/src/components/connectors/google-oauth-card.tsx",
    requiredTokens: [
      '<ExternalLink data-icon="inline-start"',
      '<Trash2 data-icon="inline-start"',
      "GoogleOAuthGuide",
    ],
  },
  {
    fileRel: "packages/web/src/components/connectors/google-oauth-guide.tsx",
    requiredTokens: [
      "aria-busy",
      '<Spinner data-icon="inline-start"',
      '<ShieldCheck data-icon="inline-start"',
    ],
  },
];
for (const rule of settingsHooksLifecycleRules) {
  const fullPath = path.join(REPO_ROOT, rule.fileRel);
  if (!existsSync(fullPath)) {
    violations.push(`[settings-hooks-lifecycle] Missing ${rule.fileRel}.`);
    continue;
  }
  const source = stripSourceComments(readFileSync(fullPath, "utf8"));
  for (const token of rule.requiredTokens) {
    if (!source.includes(token)) {
      violations.push(
        `[settings-hooks-lifecycle] ${rule.fileRel} must include ${token}.`,
      );
    }
  }
  if (rule.forbiddenRe && rule.forbiddenRe.test(source)) {
    violations.push(
      `[settings-hooks-lifecycle] ${rule.fileRel} ${rule.forbiddenHint}.`,
    );
  }
}

// 4a-ter-septies. Owner multi-device session security, bulk revocation &
// DevicesPanel hardening (principle-encode-lessons-in-structure).
const authRoutesGuardPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/auth-routes.ts",
);
if (!existsSync(authRoutesGuardPath)) {
  violations.push(
    "[auth-session-security] Missing packages/control-plane/src/http/routes/auth-routes.ts.",
  );
} else {
  const authRoutesSource = stripSourceComments(
    readFileSync(authRoutesGuardPath, "utf8"),
  );
  for (const [label, sigRe] of [
    [
      "GET /api/auth/status",
      /app\.get\(\s*["']\/api\/auth\/status["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
    ],
    [
      "GET /api/auth/me",
      /app\.get\(\s*["']\/api\/auth\/me["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
    ],
    [
      "GET /api/auth/sessions",
      /app\.get\(\s*["']\/api\/auth\/sessions["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
    ],
  ]) {
    const body = extractMethodBody(authRoutesSource, sigRe);
    if (!body || !/cache-control[\s\S]*?no-store/i.test(body)) {
      violations.push(
        `[auth-session-security] ${label} in auth-routes.ts must set Cache-Control: no-store.`,
      );
    }
  }
  const bulkRevokeBody = extractMethodBody(
    authRoutesSource,
    /app\.delete\(\s*["']\/api\/auth\/sessions["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
  );
  if (!bulkRevokeBody || !bulkRevokeBody.includes("revokeOtherSessions")) {
    violations.push(
      "[auth-session-security] DELETE /api/auth/sessions in auth-routes.ts must revoke non-current Owner sessions via revokeOtherSessions().",
    );
  }
  if (
    !bulkRevokeBody ||
    !/cache-control[\s\S]*?no-store/i.test(bulkRevokeBody)
  ) {
    violations.push(
      "[auth-session-security] DELETE /api/auth/sessions in auth-routes.ts must set Cache-Control: no-store.",
    );
  }
  const singleRevokeBody = extractMethodBody(
    authRoutesSource,
    /app\.delete\(\s*["']\/api\/auth\/sessions\/:sessionId["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
  );
  if (
    !singleRevokeBody ||
    !singleRevokeBody.includes("isCurrentSession") ||
    !singleRevokeBody.includes("deleteCookie")
  ) {
    violations.push(
      "[auth-session-security] DELETE /api/auth/sessions/:sessionId in auth-routes.ts must check isCurrentSession() and call deleteCookie() when revoking the caller's active session.",
    );
  }
}
const useOwnerSessionsPath = path.join(
  REPO_ROOT,
  "packages/web/src/hooks/use-owner-sessions.ts",
);
if (!existsSync(useOwnerSessionsPath)) {
  violations.push(
    "[auth-session-security] Missing packages/web/src/hooks/use-owner-sessions.ts.",
  );
} else {
  const useOwnerSessionsSource = stripSourceComments(
    readFileSync(useOwnerSessionsPath, "utf8"),
  );
  for (const token of [
    "mountedRef.current = true",
    "mountedRef.current = false",
    "loadSeqRef.current += 1",
    "busyRef.current = true",
    "busyRef.current = false",
    "revokeOtherSessions",
  ]) {
    if (!useOwnerSessionsSource.includes(token)) {
      violations.push(
        `[auth-session-security] use-owner-sessions.ts must include ${token}.`,
      );
    }
  }
}
const devicesWalletPanelsPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/devices-wallet-panels.tsx",
);
if (!existsSync(devicesWalletPanelsPath)) {
  violations.push(
    "[auth-session-security] Missing packages/web/src/components/settings/devices-wallet-panels.tsx.",
  );
} else {
  const devicesWalletSource = stripSourceComments(
    readFileSync(devicesWalletPanelsPath, "utf8"),
  );
  if (
    !/export\s*\{[^}]*\bDevicesPanel\b[^}]*\}\s*from\s*["']\.\/devices-panel["']/.test(
      devicesWalletSource,
    ) ||
    !/export\s*\{[^}]*\bWalletPanel\b[^}]*\}\s*from\s*["']\.\/wallet-panel["']/.test(
      devicesWalletSource,
    )
  ) {
    violations.push(
      "[auth-session-security] devices-wallet-panels.tsx must re-export DevicesPanel from ./devices-panel and WalletPanel from ./wallet-panel.",
    );
  }
}
const devicesPanelPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/devices-panel.tsx",
);
if (!existsSync(devicesPanelPath)) {
  violations.push(
    "[auth-session-security] Missing packages/web/src/components/settings/devices-panel.tsx.",
  );
} else {
  const devicesPanelSource = stripSourceComments(
    readFileSync(devicesPanelPath, "utf8"),
  );
  for (const token of [
    'data-testid="sessions-revoke-others"',
    "aria-busy={revokingOthers}",
    '<Spinner data-icon="inline-start"',
    "<Skeleton",
    "<EmptyState",
  ]) {
    if (!devicesPanelSource.includes(token)) {
      violations.push(
        `[auth-session-security] devices-panel.tsx must include ${token}.`,
      );
    }
  }
}

// 4a-ter-octies. Browser permissions matrix, Permissions presets & Help
// diagnostics hardening (principle-encode-lessons-in-structure).
const browserPermissionsHardeningRules = [
  {
    fileRel: "packages/web/src/hooks/use-browser-settings.ts",
    requiredTokens: [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef",
      "loadSeqRef.current += 1",
      "permSeqRef",
      "permSeqRef.current[key]",
      "clearingRef.current = true",
      "clearingRef.current = false",
    ],
    forbiddenRe: /setValues\(\s*\{\s*\.\.\.result\.permissions\s*\}\s*\)/,
    forbiddenHint:
      "must merge permission updates per key instead of overwriting the whole matrix",
  },
  {
    fileRel: "packages/web/src/components/settings/browser-settings-panel.tsx",
    requiredTokens: [
      'data-testid="browser-clear-cookies"',
      "aria-busy={clearing}",
      '<Spinner data-icon="inline-start"',
    ],
  },
  {
    fileRel: "packages/web/src/hooks/use-permissions-settings.ts",
    requiredTokens: [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef",
      "loadSeqRef.current += 1",
      "connectorSeqRef",
      "networkSeqRef",
      "busyRef.current = true",
      "busyRef.current = false",
    ],
  },
  {
    fileRel: "packages/web/src/hooks/use-help-diagnostics.ts",
    requiredTokens: [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "busyRef.current = true",
      "busyRef.current = false",
      'kind: "ok"',
      'kind: "error"',
    ],
  },
  {
    fileRel: "packages/web/src/components/settings/help-legal-panels.tsx",
    requiredTokens: ["tone={notice.kind}", 'testId="help-notice"'],
    forbiddenRe: /<AlertBanner\s+tone="ok"\s+testId="help-notice">/,
    forbiddenHint:
      'must pass tone={notice.kind} instead of hardcoding tone="ok" on help-notice',
  },
];
for (const rule of browserPermissionsHardeningRules) {
  const fullPath = path.join(REPO_ROOT, rule.fileRel);
  if (!existsSync(fullPath)) {
    violations.push(`[browser-permissions-hardening] Missing ${rule.fileRel}.`);
    continue;
  }
  const source = stripSourceComments(readFileSync(fullPath, "utf8"));
  for (const token of rule.requiredTokens) {
    if (!source.includes(token)) {
      violations.push(
        `[browser-permissions-hardening] ${rule.fileRel} must include ${token}.`,
      );
    }
  }
  if (rule.forbiddenRe && rule.forbiddenRe.test(source)) {
    violations.push(
      `[browser-permissions-hardening] ${rule.fileRel} ${rule.forbiddenHint}.`,
    );
  }
  if (rule.fileRel === "packages/web/src/hooks/use-permissions-settings.ts") {
    const resetBody = extractMethodBody(
      source,
      /const\s+resetDefaults\s*=\s*useCallback\(\s*async\s*\(\)\s*=>\s*\{/,
    );
    if (
      !resetBody ||
      !resetBody.includes("loadSeqRef.current") ||
      !resetBody.includes("connectorSeqRef.current") ||
      !resetBody.includes("networkSeqRef.current")
    ) {
      violations.push(
        "[browser-permissions-hardening] resetDefaults() in use-permissions-settings.ts must bump loadSeqRef.current, connectorSeqRef.current, and networkSeqRef.current.",
      );
    }
  }
}

// 4a-ter-nonies. Vault/Credentials Cache-Control: no-store, Stand-in Token
// non-blank validation & Vault/Passkey hook concurrency
// (principle-encode-lessons-in-structure).
function checkNoStoreMiddlewareCoverage(
  source,
  { fileLabel, requiredPatterns, afterWildcardRoutes = [] },
) {
  const issues = [];
  const sf = ts.createSourceFile(
    fileLabel,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  const isNoStoreHeaderCall = (node) => {
    if (
      !ts.isCallExpression(node) ||
      !ts.isPropertyAccessExpression(node.expression) ||
      node.expression.name.text !== "header" ||
      node.arguments.length < 2
    ) {
      return false;
    }
    const arg0 = node.arguments[0];
    const arg1 = node.arguments[1];
    return (
      ts.isStringLiteralLike(arg0) &&
      arg0.text.toLowerCase() === "cache-control" &&
      ts.isStringLiteralLike(arg1) &&
      /\bno-store\b/i.test(arg1.text)
    );
  };

  const isAwaitNextExpr = (node) =>
    ts.isAwaitExpression(node) &&
    ts.isCallExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === "next";

  const isValidNoStoreMiddlewareFn = (fnNode) => {
    if (
      !fnNode ||
      !(ts.isArrowFunction(fnNode) || ts.isFunctionExpression(fnNode) || ts.isFunctionDeclaration(fnNode)) ||
      !fnNode.body
    ) {
      return false;
    }
    const headerPositions = [];
    const nextPositions = [];
    const walkBody = (node) => {
      if (!node) return;
      if (isNoStoreHeaderCall(node)) {
        headerPositions.push(node.getStart(sf));
      }
      if (isAwaitNextExpr(node)) {
        nextPositions.push(node.getStart(sf));
      }
      ts.forEachChild(node, walkBody);
    };
    walkBody(fnNode.body);
    if (nextPositions.length === 0 || headerPositions.length === 0) {
      return false;
    }
    const lastNextPos = Math.max(...nextPositions);
    return headerPositions.some((pos) => pos > lastNextPos);
  };

  const noStoreMiddlewareNames = new Set();
  const useCalls = [];
  const routeCalls = [];

  const walk = (node) => {
    if (!node) return;
    if (ts.isFunctionDeclaration(node) && node.name) {
      if (isValidNoStoreMiddlewareFn(node)) {
        noStoreMiddlewareNames.add(node.name.text);
      }
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const init = unwrapTsExpression(node.initializer);
      if (isValidNoStoreMiddlewareFn(init)) {
        noStoreMiddlewareNames.add(node.name.text);
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "app" &&
      node.arguments.length >= 2 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      const method = node.expression.name.text;
      const routePath = node.arguments[0].text;
      const pos = node.getStart(sf);
      if (method === "use") {
        const handler = unwrapTsExpression(node.arguments[1]);
        const valid =
          (handler &&
            ts.isIdentifier(handler) &&
            noStoreMiddlewareNames.has(handler.text)) ||
          isValidNoStoreMiddlewareFn(handler);
        if (valid) {
          useCalls.push({ pattern: routePath, pos });
        }
      } else if (
        ["get", "post", "put", "delete", "patch", "all"].includes(method)
      ) {
        routeCalls.push({ method, routePath, pos });
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);

  const registeredPosByPattern = new Map();
  for (const call of useCalls) {
    const prev = registeredPosByPattern.get(call.pattern);
    if (prev === undefined || call.pos < prev) {
      registeredPosByPattern.set(call.pattern, call.pos);
    }
  }

  for (const routePattern of requiredPatterns) {
    const usePos = registeredPosByPattern.get(routePattern) ?? -1;
    if (usePos < 0) {
      issues.push(
        `${fileLabel} must register Cache-Control: no-store middleware (with post-next() header enforcement) on ${routePattern}.`,
      );
      continue;
    }
    const isWildcard = routePattern.endsWith("/*");
    const basePath = isWildcard ? routePattern.slice(0, -2) : routePattern;
    const matchingRoutes = routeCalls.filter((r) =>
      isWildcard
        ? r.routePath.startsWith(`${basePath}/`)
        : r.routePath === basePath,
    );
    const earliestMatchingPos =
      matchingRoutes.length > 0
        ? Math.min(...matchingRoutes.map((r) => r.pos))
        : Number.POSITIVE_INFINITY;
    if (usePos > earliestMatchingPos) {
      issues.push(
        `${fileLabel} must register no-store middleware for ${routePattern} before matching routes.`,
      );
    }
  }

  for (const { wildcardPattern, method, routePath } of afterWildcardRoutes) {
    const wildcardPos = registeredPosByPattern.get(wildcardPattern) ?? -1;
    const matching = routeCalls.filter(
      (r) => r.method === method && r.routePath === routePath,
    );
    const routePos =
      matching.length > 0 ? Math.min(...matching.map((r) => r.pos)) : -1;
    if (routePos < 0 || (wildcardPos >= 0 && routePos < wildcardPos)) {
      issues.push(
        `${fileLabel} must register ${method.toUpperCase()} ${routePath} after ${wildcardPattern} no-store middleware.`,
      );
    }
  }

  return issues;
}

{
  const requiredNoStorePatterns = [
    "/api/sentinel/standin-tokens",
    "/api/sentinel/standin-tokens/*",
    "/api/credentials",
    "/api/credentials/*",
  ];
  const afterWildcardRoutes = [
    {
      wildcardPattern: "/api/credentials/*",
      method: "post",
      routePath: "/api/credentials/:credentialId/reveal",
    },
  ];
  const noStoreFixtures = [
    {
      name: "valid setNoStore after unrelated middleware",
      source: [
        "const logRequest = async (c, next) => { await next(); };",
        'const setNoStore = async (c, next) => { c.header("Cache-Control", "no-store"); await next(); c.header("Cache-Control", "no-store"); };',
        'app.use("/api/sentinel/standin-tokens", setNoStore);',
        'app.use("/api/sentinel/standin-tokens/*", setNoStore);',
        'app.use("/api/credentials", setNoStore);',
        'app.use("/api/credentials/*", setNoStore);',
        'app.get("/api/sentinel/standin-tokens", () => {});',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
      ].join("\n"),
      expectValid: true,
    },
    {
      name: "valid async function and typed arrow with try/finally",
      source: [
        'const setNoStore: (c: any, next: () => Promise<void>) => Promise<void> = async (c, next) => { try { await next(); } finally { c.header("cache-control", "no-store"); } };',
        'app.use("/api/sentinel/standin-tokens", setNoStore);',
        'app.use("/api/sentinel/standin-tokens/*", setNoStore);',
        'app.get("/api/sentinel/standin-tokens", () => {});',
        'app.use("/api/credentials", setNoStore);',
        'app.use("/api/credentials/*", setNoStore);',
        'app.get("/api/credentials", () => {});',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
      ].join("\n"),
      expectValid: true,
    },
    {
      name: "valid inline no-store middleware setting header after next()",
      source: [
        'app.use("/api/sentinel/standin-tokens", async (c, next) => { await next(); c.header("Cache-Control", "no-store"); });',
        'app.use("/api/sentinel/standin-tokens/*", async (c, next) => { await next(); c.header("Cache-Control", "no-store"); });',
        'app.use("/api/credentials", async (c, next) => { await next(); c.header("Cache-Control", "no-store"); });',
        'app.use("/api/credentials/*", async (c, next) => { await next(); c.header("Cache-Control", "no-store"); });',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
      ].join("\n"),
      expectValid: true,
    },
    {
      name: "invalid missing /api/credentials/* middleware",
      source: [
        'const setNoStore = async (c, next) => { c.header("Cache-Control", "no-store"); await next(); c.header("Cache-Control", "no-store"); };',
        'app.use("/api/sentinel/standin-tokens", setNoStore);',
        'app.use("/api/sentinel/standin-tokens/*", setNoStore);',
        'app.use("/api/credentials", setNoStore);',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
      ].join("\n"),
      expectValid: false,
    },
    {
      name: "invalid reveal route registered before /api/credentials/* middleware",
      source: [
        'const setNoStore = async (c, next) => { c.header("Cache-Control", "no-store"); await next(); c.header("Cache-Control", "no-store"); };',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
        'app.use("/api/sentinel/standin-tokens", setNoStore);',
        'app.use("/api/sentinel/standin-tokens/*", setNoStore);',
        'app.use("/api/credentials", setNoStore);',
        'app.use("/api/credentials/*", setNoStore);',
      ].join("\n"),
      expectValid: false,
    },
    {
      name: "invalid middleware without no-store bound to route",
      source: [
        "const logRequest = async (c, next) => { await next(); };",
        'const setNoStore = async (c, next) => { c.header("Cache-Control", "no-store"); await next(); c.header("Cache-Control", "no-store"); };',
        'app.use("/api/sentinel/standin-tokens", setNoStore);',
        'app.use("/api/sentinel/standin-tokens/*", setNoStore);',
        'app.use("/api/credentials", setNoStore);',
        'app.use("/api/credentials/*", logRequest);',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
      ].join("\n"),
      expectValid: false,
    },
    {
      name: "invalid middleware missing post-next() Cache-Control enforcement for error responses",
      source: [
        'const setNoStore = async (c, next) => { c.header("Cache-Control", "no-store"); await next(); };',
        'app.use("/api/sentinel/standin-tokens", setNoStore);',
        'app.use("/api/sentinel/standin-tokens/*", setNoStore);',
        'app.use("/api/credentials", setNoStore);',
        'app.use("/api/credentials/*", setNoStore);',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
      ].join("\n"),
      expectValid: false,
    },
    {
      name: "invalid unprotected inline middleware followed later by unrelated no-store middleware",
      source: [
        'const setNoStore = async (c, next) => { c.header("Cache-Control", "no-store"); await next(); c.header("Cache-Control", "no-store"); };',
        'app.use("/api/sentinel/standin-tokens", setNoStore);',
        'app.use("/api/sentinel/standin-tokens/*", setNoStore);',
        'app.use("/api/credentials", setNoStore);',
        'app.use("/api/credentials/*", async (c, next) => { await next(); });',
        'app.use("/api/other", async (c, next) => { c.header("Cache-Control", "no-store"); await next(); c.header("Cache-Control", "no-store"); });',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
      ].join("\n"),
      expectValid: false,
    },
    {
      name: "invalid credentials route registered before /api/credentials middleware",
      source: [
        'const setNoStore = async (c, next) => { await next(); c.header("Cache-Control", "no-store"); };',
        'app.use("/api/sentinel/standin-tokens", setNoStore);',
        'app.use("/api/sentinel/standin-tokens/*", setNoStore);',
        'app.get("/api/credentials", () => {});',
        'app.use("/api/credentials", setNoStore);',
        'app.use("/api/credentials/*", setNoStore);',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
      ].join("\n"),
      expectValid: false,
    },
    {
      name: "invalid async function missing await next()",
      source: [
        'async function brokenNoStore(c) { c.header("Cache-Control", "no-store"); }',
        'app.use("/api/sentinel/standin-tokens", brokenNoStore);',
        'app.use("/api/sentinel/standin-tokens/*", brokenNoStore);',
        'app.use("/api/credentials", brokenNoStore);',
        'app.use("/api/credentials/*", brokenNoStore);',
        'app.post("/api/credentials/:credentialId/reveal", () => {});',
      ].join("\n"),
      expectValid: false,
    },
  ];
  for (const fixture of noStoreFixtures) {
    const fixtureIssues = checkNoStoreMiddlewareCoverage(fixture.source, {
      fileLabel: "fixture.ts",
      requiredPatterns: requiredNoStorePatterns,
      afterWildcardRoutes,
    });
    if (fixture.expectValid && fixtureIssues.length !== 0) {
      violations.push(
        `[vault-passkey-security] Self-test fixture "${fixture.name}" expected 0 issue(s) but found ${fixtureIssues.length}: ${JSON.stringify(fixtureIssues)}.`,
      );
    } else if (!fixture.expectValid && fixtureIssues.length === 0) {
      violations.push(
        `[vault-passkey-security] Self-test fixture "${fixture.name}" expected violation(s) but found 0.`,
      );
    }
  }

  const sentinelSecurityRoutesPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/http/routes/sentinel-security-routes.ts",
  );
  if (!existsSync(sentinelSecurityRoutesPath)) {
    violations.push(
      "[vault-passkey-security] Missing packages/control-plane/src/http/routes/sentinel-security-routes.ts.",
    );
  } else {
    for (const issue of checkSharedNoStoreRegistration(
      readFileSync(sentinelSecurityRoutesPath, "utf8"),
      {
        fileLabel: "sentinel-security-routes.ts",
        requiredPatterns: requiredNoStorePatterns,
      },
    )) {
      violations.push(`[vault-passkey-security] ${issue}`);
    }
  }

  const standInServicePath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/sentinel/standin-service.ts",
  );
  if (!existsSync(standInServicePath)) {
    violations.push(
      "[vault-passkey-security] Missing packages/control-plane/src/sentinel/standin-service.ts.",
    );
  } else {
    const standInSource = stripSourceComments(
      readFileSync(standInServicePath, "utf8"),
    );
    const trimHelperBody = extractMethodBody(
      standInSource,
      /function\s+requireTrimmedField\s*\([^)]*\)\s*(?::\s*string)?\s*\{/,
    );
    if (
      !trimHelperBody ||
      !trimHelperBody.includes(".trim()") ||
      !/new\s+AppError\(\s*400\s*,\s*["']VALIDATION_ERROR["']/.test(trimHelperBody)
    ) {
      violations.push(
        '[vault-passkey-security] standin-service.ts must define requireTrimmedField() trimming input and throwing AppError(400, "VALIDATION_ERROR", ...).',
      );
    }
    const createBody = extractMethodBody(
      standInSource,
      /create\s*\(\s*input:\s*StandInTokenCreateRequest\s*\)\s*(?::\s*StandInTokenCreatedDto)?\s*\{/,
    );
    const insertIdx = createBody ? createBody.indexOf("this.db.insert") : -1;
    for (const field of ["input.label", "input.vaultScope", "input.vaultName"]) {
      const callIdx = createBody
        ? createBody.search(
            new RegExp(`requireTrimmedField\\(\\s*${field.replace(".", "\\.")}\\b`),
          )
        : -1;
      if (!createBody || callIdx < 0 || insertIdx < 0 || callIdx > insertIdx) {
        violations.push(
          `[vault-passkey-security] StandInTokenService.create() must validate ${field} via requireTrimmedField() before inserting a row.`,
        );
      }
    }
  }

  const useVaultSettingsPath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-vault-settings.ts",
  );
  if (!existsSync(useVaultSettingsPath)) {
    violations.push(
      "[vault-passkey-security] Missing packages/web/src/hooks/use-vault-settings.ts.",
    );
  } else {
    const useVaultSource = stripSourceComments(
      readFileSync(useVaultSettingsPath, "utf8"),
    );
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef",
      "++loadSeqRef.current",
      "loadSeqRef.current += 1",
      "tokensSeqRef",
      "tokensSeqRef.current += 1",
      "busyRef.current = true",
      "busyRef.current = false",
      "deletingId",
      "setDeletingId(token.id)",
      "setDeletingId(null)",
    ]) {
      if (!useVaultSource.includes(token)) {
        violations.push(
          `[vault-passkey-security] use-vault-settings.ts must include ${token}.`,
        );
      }
    }
    for (const [fnLabel, fnRe] of [
      [
        "createToken",
        /const\s+createToken\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
      [
        "deleteToken",
        /const\s+deleteToken\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
    ]) {
      const fnBody = extractMethodBody(useVaultSource, fnRe);
      if (!fnBody || !fnBody.includes("tokensSeqRef.current += 1")) {
        violations.push(
          `[vault-passkey-security] ${fnLabel}() in use-vault-settings.ts must bump tokensSeqRef.current += 1 so token mutations reconcile cleanly without dropping models/connectors/mcp.`,
        );
      }
    }
  }

  const vaultSettingsPanelPath = path.join(
    REPO_ROOT,
    "packages/web/src/components/settings/vault-settings-panel.tsx",
  );
  if (!existsSync(vaultSettingsPanelPath)) {
    violations.push(
      "[vault-passkey-security] Missing packages/web/src/components/settings/vault-settings-panel.tsx.",
    );
  } else {
    const vaultPanelSource = stripSourceComments(
      readFileSync(vaultSettingsPanelPath, "utf8"),
    );
    for (const token of [
      "deletingId",
      'data-testid="standin-delete"',
      "aria-busy={deletingId === token.id}",
      "<Spinner",
      "{notice.text}",
    ]) {
      if (!vaultPanelSource.includes(token)) {
        violations.push(
          `[vault-passkey-security] vault-settings-panel.tsx must include ${token}.`,
        );
      }
    }
    if (/\{\s*t\(\s*notice\.text\s*\)\s*\}/.test(vaultPanelSource)) {
      violations.push(
        "[vault-passkey-security] vault-settings-panel.tsx must render {notice.text} directly without redundant {t(notice.text)} double-translation.",
      );
    }
  }

  const usePasskeysPath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-passkeys.ts",
  );
  if (!existsSync(usePasskeysPath)) {
    violations.push(
      "[vault-passkey-security] Missing packages/web/src/hooks/use-passkeys.ts.",
    );
  } else {
    const usePasskeysSource = stripSourceComments(
      readFileSync(usePasskeysPath, "utf8"),
    );
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef",
      "++loadSeqRef.current",
      "loadSeqRef.current += 1",
      "mutatedSeqRef",
      "mutatedSeqRef.current += 1",
      "busyRef.current = true",
      "busyRef.current = false",
    ]) {
      if (!usePasskeysSource.includes(token)) {
        violations.push(
          `[vault-passkey-security] use-passkeys.ts must include ${token}.`,
        );
      }
    }
    for (const [fnLabel, fnRe] of [
      [
        "handleRegister",
        /const\s+handleRegister\s*=\s*useCallback\(\s*async\s*\(\)\s*=>\s*\{/,
      ],
      [
        "commitRename",
        /const\s+commitRename\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
      [
        "handleDelete",
        /const\s+handleDelete\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
    ]) {
      const fnBody = extractMethodBody(usePasskeysSource, fnRe);
      if (
        !fnBody ||
        !fnBody.includes("busyRef.current") ||
        !fnBody.includes("busyRef.current = true") ||
        !fnBody.includes("busyRef.current = false") ||
        !fnBody.includes("mutatedSeqRef.current += 1")
      ) {
        violations.push(
          `[vault-passkey-security] ${fnLabel}() in use-passkeys.ts must lock via busyRef.current and bump mutatedSeqRef.current += 1 so mutations reconcile cleanly with initial loads.`,
        );
      }
    }
  }
}

// 4a-ter-decies. Core workspace hooks (useFeed, useGoals, useIdeas) concurrency
// hardening and shared <ConfirmBar> shadcn/ui migration
// (principle-encode-lessons-in-structure).
{
  const useFeedPath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-feed.ts",
  );
  if (!existsSync(useFeedPath)) {
    violations.push(
      "[workspace-hooks-and-confirm-bar] Missing packages/web/src/hooks/use-feed.ts.",
    );
  } else {
    const useFeedSource = stripSourceComments(readFileSync(useFeedPath, "utf8"));
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef",
      "++loadSeqRef.current",
      "loadSeqRef.current += 1",
      "mutatingPostsRef",
      "useFeedProvenance",
      "useFeedGuidance",
    ]) {
      if (!useFeedSource.includes(token)) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] use-feed.ts must include ${token}.`,
        );
      }
    }
    for (const [fnLabel, fnRe] of [
      [
        "loadPosts",
        /const\s+loadPosts\s*=\s*useCallback\(\s*async\s*\(\)\s*=>\s*\{/,
      ],
      [
        "load",
        /const\s+load\s*=\s*useCallback\(\s*async\s*\(\)\s*=>\s*\{/,
      ],
    ]) {
      const fnBody = extractMethodBody(useFeedSource, fnRe);
      if (
        !fnBody ||
        !fnBody.includes("++loadSeqRef.current") ||
        !fnBody.includes("mountedRef.current")
      ) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] ${fnLabel}() in use-feed.ts must supersede stale loads with ++loadSeqRef.current and guard mountedRef.current.`,
        );
      }
    }
    for (const [fnLabel, fnRe] of [
      [
        "toggleLike",
        /const\s+toggleLike\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
      [
        "deletePost",
        /const\s+deletePost\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
    ]) {
      const fnBody = extractMethodBody(useFeedSource, fnRe);
      if (
        !fnBody ||
        !fnBody.includes("mutatingPostsRef.current.has(") ||
        !fnBody.includes("mutatingPostsRef.current.add(") ||
        !fnBody.includes("mutatingPostsRef.current.delete(") ||
        !fnBody.includes("loadSeqRef.current += 1") ||
        !fnBody.includes("mountedRef.current") ||
        (fnLabel === "deletePost" && !fnBody.includes("invalidateWhyForPost("))
      ) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] ${fnLabel}() in use-feed.ts must lock per post via mutatingPostsRef, bump loadSeqRef.current += 1, and guard mountedRef.current${fnLabel === "deletePost" ? " while calling invalidateWhyForPost()" : ""}.`,
        );
      }
    }
  }

  const useFeedProvenancePath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-feed-provenance.ts",
  );
  if (!existsSync(useFeedProvenancePath)) {
    violations.push(
      "[workspace-hooks-and-confirm-bar] Missing packages/web/src/hooks/use-feed-provenance.ts.",
    );
  } else {
    const provenanceSource = stripSourceComments(
      readFileSync(useFeedProvenancePath, "utf8"),
    );
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "whySeqRef",
      "++whySeqRef.current",
      "whySeqRef.current += 1",
    ]) {
      if (!provenanceSource.includes(token)) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] use-feed-provenance.ts must include ${token}.`,
        );
      }
    }
    const openWhyBody = extractMethodBody(
      provenanceSource,
      /const\s+openWhy\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
    );
    if (
      !openWhyBody ||
      !openWhyBody.includes("++whySeqRef.current") ||
      !openWhyBody.includes("mountedRef.current")
    ) {
      violations.push(
        "[workspace-hooks-and-confirm-bar] openWhy() in use-feed-provenance.ts must guard stale provenance responses with ++whySeqRef.current and mountedRef.current.",
      );
    }
    for (const [fnLabel, fnRe] of [
      [
        "closeWhy",
        /const\s+closeWhy\s*=\s*useCallback\(\s*\(\)\s*=>\s*\{/,
      ],
      [
        "invalidateWhyForPost",
        /const\s+invalidateWhyForPost\s*=\s*useCallback\(\s*\([^)]*\)\s*=>\s*\{/,
      ],
    ]) {
      const fnBody = extractMethodBody(provenanceSource, fnRe);
      if (!fnBody || !fnBody.includes("whySeqRef.current += 1")) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] ${fnLabel}() in use-feed-provenance.ts must invalidate in-flight provenance requests via whySeqRef.current += 1.`,
        );
      }
    }
  }

  const useFeedGuidancePath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-feed-guidance.ts",
  );
  if (!existsSync(useFeedGuidancePath)) {
    violations.push(
      "[workspace-hooks-and-confirm-bar] Missing packages/web/src/hooks/use-feed-guidance.ts.",
    );
  } else {
    const guidanceSource = stripSourceComments(
      readFileSync(useFeedGuidancePath, "utf8"),
    );
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "promptSeqRef",
      "++promptSeqRef.current",
      "promptSeqRef.current += 1",
      "savingPromptRef.current = true",
      "savingPromptRef.current = false",
    ]) {
      if (!guidanceSource.includes(token)) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] use-feed-guidance.ts must include ${token}.`,
        );
      }
    }
    const savePromptBody = extractMethodBody(
      guidanceSource,
      /const\s+savePrompt\s*=\s*useCallback\(\s*async\s*\(\)\s*=>\s*\{/,
    );
    if (
      !savePromptBody ||
      !savePromptBody.includes("if (savingPromptRef.current)") ||
      !savePromptBody.includes("savingPromptRef.current = true") ||
      !savePromptBody.includes("savingPromptRef.current = false") ||
      !savePromptBody.includes("mountedRef.current") ||
      !savePromptBody.includes("promptSeqRef.current += 1")
    ) {
      violations.push(
        "[workspace-hooks-and-confirm-bar] savePrompt() in use-feed-guidance.ts must lock via savingPromptRef.current, bump promptSeqRef.current += 1, and guard mountedRef.current.",
      );
    }
  }

  const useGoalsPath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-goals.ts",
  );
  if (!existsSync(useGoalsPath)) {
    violations.push(
      "[workspace-hooks-and-confirm-bar] Missing packages/web/src/hooks/use-goals.ts.",
    );
  } else {
    const useGoalsSource = stripSourceComments(
      readFileSync(useGoalsPath, "utf8"),
    );
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef",
      "++loadSeqRef.current",
      "loadSeqRef.current += 1",
      "busyRef.current = true",
      "busyRef.current = false",
    ]) {
      if (!useGoalsSource.includes(token)) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] use-goals.ts must include ${token}.`,
        );
      }
    }
    const goalsLoadBody = extractMethodBody(
      useGoalsSource,
      /const\s+load\s*=\s*useCallback\(\s*async\s*\(\)\s*(?::\s*Promise<[^>]+>)?\s*=>\s*\{/,
    );
    if (
      !goalsLoadBody ||
      !goalsLoadBody.includes("++loadSeqRef.current") ||
      !goalsLoadBody.includes("mountedRef.current")
    ) {
      violations.push(
        "[workspace-hooks-and-confirm-bar] load() in use-goals.ts must supersede stale loads with ++loadSeqRef.current and guard mountedRef.current.",
      );
    }
    for (const [fnLabel, fnRe] of [
      [
        "submitGoal",
        /const\s+submitGoal\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*(?::\s*Promise<[^>]+>)?\s*=>\s*\{/,
      ],
      [
        "toggleStatus",
        /const\s+toggleStatus\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
      [
        "togglePause",
        /const\s+togglePause\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
      [
        "handleDelete",
        /const\s+handleDelete\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
      [
        "linkRoutine",
        /const\s+linkRoutine\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
    ]) {
      const fnBody = extractMethodBody(useGoalsSource, fnRe);
      if (
        !fnBody ||
        !fnBody.includes("if (busyRef.current)") ||
        !fnBody.includes("busyRef.current = true") ||
        !fnBody.includes("busyRef.current = false") ||
        !fnBody.includes("mountedRef.current")
      ) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] ${fnLabel}() in use-goals.ts must lock via busyRef.current and guard mountedRef.current.`,
        );
      }
    }
  }

  const useIdeasPath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-ideas.ts",
  );
  if (!existsSync(useIdeasPath)) {
    violations.push(
      "[workspace-hooks-and-confirm-bar] Missing packages/web/src/hooks/use-ideas.ts.",
    );
  } else {
    const useIdeasSource = stripSourceComments(
      readFileSync(useIdeasPath, "utf8"),
    );
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef",
      "++loadSeqRef.current",
      "loadSeqRef.current += 1",
      "busyRef.current = true",
      "busyRef.current = false",
      "generatingRef.current = true",
      "generatingRef.current = false",
    ]) {
      if (!useIdeasSource.includes(token)) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] use-ideas.ts must include ${token}.`,
        );
      }
    }
    const ideasLoadBody = extractMethodBody(
      useIdeasSource,
      /const\s+load\s*=\s*useCallback\(\s*async\s*\(\)\s*=>\s*\{/,
    );
    if (
      !ideasLoadBody ||
      !ideasLoadBody.includes("++loadSeqRef.current") ||
      !ideasLoadBody.includes("mountedRef.current")
    ) {
      violations.push(
        "[workspace-hooks-and-confirm-bar] load() in use-ideas.ts must supersede stale loads with ++loadSeqRef.current and guard mountedRef.current.",
      );
    }
    for (const [fnLabel, fnRe] of [
      [
        "startIdea",
        /const\s+startIdea\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
      [
        "dismissIdea",
        /const\s+dismissIdea\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
    ]) {
      const fnBody = extractMethodBody(useIdeasSource, fnRe);
      if (
        !fnBody ||
        !fnBody.includes("if (busyRef.current)") ||
        !fnBody.includes("busyRef.current = true") ||
        !fnBody.includes("busyRef.current = false") ||
        !fnBody.includes("removedIdsRef.current.add(") ||
        !fnBody.includes("mountedRef.current")
      ) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] ${fnLabel}() in use-ideas.ts must lock via busyRef.current, track removedIdsRef.current.add(), and guard mountedRef.current.`,
        );
      }
    }
    const generateBody = extractMethodBody(
      useIdeasSource,
      /const\s+generate\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
    );
    if (
      !generateBody ||
      !generateBody.includes("if (generatingRef.current)") ||
      !generateBody.includes("generatingRef.current = true") ||
      !generateBody.includes("generatingRef.current = false") ||
      !generateBody.includes("mountedRef.current")
    ) {
      violations.push(
        "[workspace-hooks-and-confirm-bar] generate() in use-ideas.ts must lock via generatingRef.current and guard mountedRef.current.",
      );
    }
  }

  const confirmBarPath = path.join(
    REPO_ROOT,
    "packages/web/src/components/ui/confirm-bar.tsx",
  );
  if (!existsSync(confirmBarPath)) {
    violations.push(
      "[workspace-hooks-and-confirm-bar] Missing packages/web/src/components/ui/confirm-bar.tsx.",
    );
  } else {
    const confirmBarSource = stripSourceComments(
      readFileSync(confirmBarPath, "utf8"),
    );
    for (const token of [
      "<Button",
      'variant="ghost"',
      'variant={tone === "danger" ? "destructive" : "default"}',
      'size="sm"',
      '<Spinner data-icon="inline-start"',
      "aria-busy={busy}",
      "aria-labelledby={messageId}",
      'role="alertdialog"',
    ]) {
      if (!confirmBarSource.includes(token)) {
        violations.push(
          `[workspace-hooks-and-confirm-bar] confirm-bar.tsx must include ${token}.`,
        );
      }
    }
    if (/<button\b/.test(confirmBarSource)) {
      violations.push(
        "[workspace-hooks-and-confirm-bar] confirm-bar.tsx must use shared shadcn/ui <Button> controls with zero raw <button> tags.",
      );
    }
  }
}

// 4a-ter-undecies. Artifact & Sandbox safe download headers, Feed URL scheme
// defense-in-depth, and unified post-next() Cache-Control: no-store coverage
// across secret/config route modules (principle-encode-lessons-in-structure).
function checkSharedNoStoreRegistration(
  source,
  { fileLabel, requiredPatterns },
) {
  const issues = [];
  const sf = ts.createSourceFile(
    fileLabel,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  const importedLocalNames = new Set();
  const importedNamespaceNames = new Set();
  const registeredPosByPattern = new Map();
  const routeCalls = [];

  const isRouteHelperCall = (node) =>
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    /^register\w*Routes$/.test(node.expression.text) &&
    node.arguments.length >= 1 &&
    ts.isStringLiteralLike(node.arguments[0]);

  const isRegisterNoStoreCall = (node) => {
    if (
      !ts.isCallExpression(node) ||
      node.arguments.length < 2 ||
      !ts.isIdentifier(node.arguments[0]) ||
      node.arguments[0].text !== "app"
    ) {
      return false;
    }
    if (ts.isIdentifier(node.expression)) {
      return importedLocalNames.has(node.expression.text);
    }
    return (
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      importedNamespaceNames.has(node.expression.expression.text) &&
      node.expression.name.text === "registerNoStorePaths"
    );
  };

  const walk = (node) => {
    if (!node) return;
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "../no-store.js" &&
      !node.importClause?.isTypeOnly &&
      node.importClause?.namedBindings
    ) {
      const { namedBindings } = node.importClause;
      if (ts.isNamedImports(namedBindings)) {
        for (const spec of namedBindings.elements) {
          if (spec.isTypeOnly) continue;
          const importedName = spec.propertyName?.text ?? spec.name.text;
          if (importedName === "registerNoStorePaths") {
            importedLocalNames.add(spec.name.text);
          }
        }
      } else if (ts.isNamespaceImport(namedBindings)) {
        importedNamespaceNames.add(namedBindings.name.text);
      }
    } else if (isRegisterNoStoreCall(node)) {
      const pathsArg = unwrapTsExpression(node.arguments[1]);
      if (ts.isArrayLiteralExpression(pathsArg)) {
        const pos = node.getStart(sf);
        for (const elem of pathsArg.elements) {
          if (ts.isStringLiteralLike(elem)) {
            const prev = registeredPosByPattern.get(elem.text);
            if (prev === undefined || pos < prev) {
              registeredPosByPattern.set(elem.text, pos);
            }
          }
        }
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "app" &&
      ["get", "post", "put", "delete", "patch", "all"].includes(
        node.expression.name.text,
      ) &&
      node.arguments.length >= 2 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      routeCalls.push({
        routePath: node.arguments[0].text,
        pos: node.getStart(sf),
      });
    } else if (isRouteHelperCall(node)) {
      routeCalls.push({
        routePath: node.arguments[0].text,
        pos: node.getStart(sf),
      });
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);

  const importsRegisterHelper =
    importedLocalNames.size > 0 || importedNamespaceNames.size > 0;
  if (!importsRegisterHelper) {
    issues.push(
      `${fileLabel} must import registerNoStorePaths from "../no-store.js".`,
    );
  }

  const findCoveringRegistrationPos = (pattern) => {
    const exactPos = registeredPosByPattern.get(pattern);
    if (exactPos !== undefined) return exactPos;
    if (pattern.endsWith("/*")) return -1;
    let earliest = -1;
    for (const [registered, pos] of registeredPosByPattern.entries()) {
      if (!registered.endsWith("/*")) continue;
      const base = registered.slice(0, -2);
      if (pattern.startsWith(`${base}/`) && (earliest < 0 || pos < earliest)) {
        earliest = pos;
      }
    }
    return earliest;
  };

  for (const pattern of requiredPatterns) {
    const regPos = findCoveringRegistrationPos(pattern);
    if (regPos < 0) {
      issues.push(
        `${fileLabel} must register ${pattern} via registerNoStorePaths(app, [...]).`,
      );
      continue;
    }
    const isWildcard = pattern.endsWith("/*");
    const basePath = isWildcard ? pattern.slice(0, -2) : pattern;
    const matchingRoutes = routeCalls.filter((r) =>
      isWildcard
        ? r.routePath === basePath || r.routePath.startsWith(`${basePath}/`)
        : r.routePath === basePath,
    );
    const earliestRoutePos =
      matchingRoutes.length > 0
        ? Math.min(...matchingRoutes.map((r) => r.pos))
        : Number.POSITIVE_INFINITY;
    if (regPos > earliestRoutePos) {
      issues.push(
        `${fileLabel} must call registerNoStorePaths for ${pattern} before matching routes.`,
      );
    }
  }

  return issues;
}

{
  // Self-test fixtures for checkSharedNoStoreRegistration.
  const sharedNoStoreFixtures = [
    {
      name: "valid shared registration before routes and prefix helpers",
      source: [
        'import { registerNoStorePaths } from "../no-store.js";',
        'registerNoStorePaths(app, ["/api/webhooks", "/api/webhooks/*"]);',
        'registerWebhookRoutes("/api/webhooks");',
        'app.get("/api/webhooks/extra", () => {});',
      ].join("\n"),
      requiredPatterns: ["/api/webhooks", "/api/webhooks/*"],
      expectValid: true,
    },
    {
      name: "invalid missing wildcard pattern",
      source: [
        'import { registerNoStorePaths } from "../no-store.js";',
        'registerNoStorePaths(app, ["/api/webhooks"]);',
        'registerWebhookRoutes("/api/webhooks");',
      ].join("\n"),
      requiredPatterns: ["/api/webhooks", "/api/webhooks/*"],
      expectValid: false,
    },
    {
      name: "invalid missing ../no-store.js import",
      source: [
        'registerNoStorePaths(app, ["/api/settings/search", "/api/settings/search/*"]);',
        'app.get("/api/settings/search", () => {});',
      ].join("\n"),
      requiredPatterns: ["/api/settings/search", "/api/settings/search/*"],
      expectValid: false,
    },
    {
      name: "invalid route registered before registerNoStorePaths",
      source: [
        'import { registerNoStorePaths } from "../no-store.js";',
        'app.get("/api/settings/search", () => {});',
        'registerNoStorePaths(app, ["/api/settings/search", "/api/settings/search/*"]);',
      ].join("\n"),
      requiredPatterns: ["/api/settings/search", "/api/settings/search/*"],
      expectValid: false,
    },
    {
      name: "invalid route helper registered before registerNoStorePaths",
      source: [
        'import { registerNoStorePaths } from "../no-store.js";',
        'registerWebhookRoutes("/api/webhooks");',
        'registerNoStorePaths(app, ["/api/webhooks", "/api/webhooks/*"]);',
      ].join("\n"),
      requiredPatterns: ["/api/webhooks", "/api/webhooks/*"],
      expectValid: false,
    },
    {
      name: "valid aliased named import",
      source: [
        'import { registerNoStorePaths as applyNoStore } from "../no-store.js";',
        'applyNoStore(app, ["/api/settings/search", "/api/settings/search/*"]);',
        'app.get("/api/settings/search", () => {});',
      ].join("\n"),
      requiredPatterns: ["/api/settings/search", "/api/settings/search/*"],
      expectValid: true,
    },
    {
      name: "valid namespace import",
      source: [
        'import * as noStore from "../no-store.js";',
        'noStore.registerNoStorePaths(app, ["/api/settings/search", "/api/settings/search/*"]);',
        'app.get("/api/settings/search", () => {});',
      ].join("\n"),
      requiredPatterns: ["/api/settings/search", "/api/settings/search/*"],
      expectValid: true,
    },
    {
      name: "valid as const array literal",
      source: [
        'import { registerNoStorePaths } from "../no-store.js";',
        'registerNoStorePaths(app, ["/api/settings/search", "/api/settings/search/*"] as const);',
        'app.get("/api/settings/search", () => {});',
      ].join("\n"),
      requiredPatterns: ["/api/settings/search", "/api/settings/search/*"],
      expectValid: true,
    },
    {
      name: "invalid aliased import calling unimported name",
      source: [
        'import { registerNoStorePaths as applyNoStore } from "../no-store.js";',
        'registerNoStorePaths(app, ["/api/settings/search", "/api/settings/search/*"]);',
        'app.get("/api/settings/search", () => {});',
      ].join("\n"),
      requiredPatterns: ["/api/settings/search", "/api/settings/search/*"],
      expectValid: false,
    },
    {
      name: "invalid type-only import bypass",
      source: [
        'import type { registerNoStorePaths } from "../no-store.js";',
        'registerNoStorePaths(app, ["/api/settings/search", "/api/settings/search/*"]);',
        'app.get("/api/settings/search", () => {});',
      ].join("\n"),
      requiredPatterns: ["/api/settings/search", "/api/settings/search/*"],
      expectValid: false,
    },
  ];
  for (const fixture of sharedNoStoreFixtures) {
    const fixtureIssues = checkSharedNoStoreRegistration(fixture.source, {
      fileLabel: "fixture.ts",
      requiredPatterns: fixture.requiredPatterns,
    });
    if (fixture.expectValid && fixtureIssues.length !== 0) {
      violations.push(
        `[content-and-feed-security] Self-test fixture "${fixture.name}" expected 0 issue(s) but found ${fixtureIssues.length}: ${JSON.stringify(fixtureIssues)}.`,
      );
    } else if (!fixture.expectValid && fixtureIssues.length === 0) {
      violations.push(
        `[content-and-feed-security] Self-test fixture "${fixture.name}" expected violation(s) but found 0.`,
      );
    }
  }

  // 1. content-headers.ts and download route wiring.
  const contentHeadersPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/http/content-headers.ts",
  );
  if (!existsSync(contentHeadersPath)) {
    violations.push(
      "[content-and-feed-security] Missing packages/control-plane/src/http/content-headers.ts.",
    );
  } else {
    const headersSource = stripSourceComments(
      readFileSync(contentHeadersPath, "utf8"),
    );
    for (const token of [
      "export const ACTIVE_CONTENT_MIME_TYPES",
      "export function isActiveContentDownload",
      "export function buildSafeDownloadHeaders",
      '"text/html"',
      '"application/xhtml+xml"',
      '"image/svg+xml"',
      '"application/xml"',
      '"text/xml"',
      '".html"',
      '".htm"',
      '".xhtml"',
      '".svg"',
      '".xml"',
      '"nosniff"',
      '"sandbox; default-src \'none\'"',
      '"no-store"',
    ]) {
      if (!headersSource.includes(token)) {
        violations.push(
          `[content-and-feed-security] content-headers.ts must include ${token}.`,
        );
      }
    }
  }

  for (const [fileRel, routeLabel, routeSigRe] of [
    [
      "packages/control-plane/src/http/routes/workspace-routes.ts",
      "GET /api/artifacts/:artifactId/content",
      /app\.get\(\s*["']\/api\/artifacts\/:artifactId\/content["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
    ],
    [
      "packages/control-plane/src/http/routes/sandbox-file-routes.ts",
      "GET /api/sandbox/files/raw",
      /app\.get\(\s*["']\/api\/sandbox\/files\/raw["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
    ],
  ]) {
    const routePath = path.join(REPO_ROOT, fileRel);
    if (!existsSync(routePath)) {
      violations.push(`[content-and-feed-security] Missing ${fileRel}.`);
      continue;
    }
    const routeSource = stripSourceComments(readFileSync(routePath, "utf8"));
    if (
      !/import\s*\{[^}]*\bbuildSafeDownloadHeaders\b[^}]*\}\s*from\s*["']\.\.\/content-headers\.js["']/.test(
        routeSource,
      )
    ) {
      violations.push(
        `[content-and-feed-security] ${fileRel} must import buildSafeDownloadHeaders from "../content-headers.js".`,
      );
    }
    const handlerBody = extractMethodBody(routeSource, routeSigRe);
    if (!handlerBody || !handlerBody.includes("buildSafeDownloadHeaders(")) {
      violations.push(
        `[content-and-feed-security] ${routeLabel} in ${fileRel} must build response headers via buildSafeDownloadHeaders().`,
      );
    }
  }

  // 2. Feed URL defense-in-depth across shared, control-plane, and web.
  const sharedFeedPath = path.join(REPO_ROOT, "packages/shared/src/feed.ts");
  if (!existsSync(sharedFeedPath)) {
    violations.push(
      "[content-and-feed-security] Missing packages/shared/src/feed.ts.",
    );
  } else {
    const sharedFeedSource = stripSourceComments(
      readFileSync(sharedFeedPath, "utf8"),
    );
    for (const token of [
      "export function normalizeSafeFeedUrl",
      "export function isSafeFeedHttpUrl",
      '"http:"',
      '"https:"',
      "feedPostCreateRequestSchema",
      "url: feedPostUrlSchema",
    ]) {
      if (!sharedFeedSource.includes(token)) {
        violations.push(
          `[content-and-feed-security] packages/shared/src/feed.ts must include ${token}.`,
        );
      }
    }
  }

  const feedServicePath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/feed/service.ts",
  );
  if (!existsSync(feedServicePath)) {
    violations.push(
      "[content-and-feed-security] Missing packages/control-plane/src/feed/service.ts.",
    );
  } else {
    const feedServiceSource = stripSourceComments(
      readFileSync(feedServicePath, "utf8"),
    );
    if (
      !/import\s*\{[^}]*\bnormalizeSafeFeedUrl\b[^}]*\}\s*from\s*["']@muse\/shared["']/.test(
        feedServiceSource,
      )
    ) {
      violations.push(
        '[content-and-feed-security] packages/control-plane/src/feed/service.ts must import normalizeSafeFeedUrl from "@muse/shared".',
      );
    }
    const createBody = extractMethodBody(
      feedServiceSource,
      /create\s*\(\s*input:\s*FeedPostInput\s*\)\s*(?::\s*FeedPostDto)?\s*\{/,
    );
    const normalizeIdx = createBody
      ? createBody.indexOf("normalizeSafeFeedUrl(")
      : -1;
    const insertIdx = createBody
      ? createBody.search(/this\.db\s*\.\s*insert\b/)
      : -1;
    if (
      !createBody ||
      normalizeIdx < 0 ||
      insertIdx < 0 ||
      normalizeIdx > insertIdx ||
      !/new\s+AppError\(\s*400\s*,\s*["']VALIDATION_ERROR["']/.test(createBody)
    ) {
      violations.push(
        '[content-and-feed-security] FeedService.create() must validate URLs via normalizeSafeFeedUrl() and throw AppError(400, "VALIDATION_ERROR", ...) before inserting.',
      );
    }
  }

  const feedPostMetaPath = path.join(
    REPO_ROOT,
    "packages/web/src/components/common/feed-post-meta.tsx",
  );
  if (!existsSync(feedPostMetaPath)) {
    violations.push(
      "[content-and-feed-security] Missing packages/web/src/components/common/feed-post-meta.tsx.",
    );
  } else {
    const feedMetaSource = stripSourceComments(
      readFileSync(feedPostMetaPath, "utf8"),
    );
    if (
      !/import\s*\{[^}]*\b(?:normalizeSafeFeedUrl|isSafeFeedHttpUrl)\b[^}]*\}\s*from\s*["']@muse\/shared["']/.test(
        feedMetaSource,
      ) ||
      !feedMetaSource.includes("export function safeFeedHttpUrl")
    ) {
      violations.push(
        '[content-and-feed-security] feed-post-meta.tsx must reuse normalizeSafeFeedUrl/isSafeFeedHttpUrl from "@muse/shared" while exporting safeFeedHttpUrl().',
      );
    }
  }

  // 3. no-store.ts helper + AST registration checks across all 6 route files.
  function checkNoStoreMiddlewareHelper(source, fileLabel = "no-store.ts") {
    const issues = [];
    const nsSf = ts.createSourceFile(
      fileLabel,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
    const exportedFns = new Map();
    for (const stmt of nsSf.statements) {
      if (
        ts.isFunctionDeclaration(stmt) &&
        stmt.name &&
        stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      ) {
        exportedFns.set(stmt.name.text, stmt);
      }
    }
    const middlewareFn = exportedFns.get("createNoStoreMiddleware");
    const registerFn = exportedFns.get("registerNoStorePaths");
    if (!middlewareFn || !registerFn) {
      issues.push(
        `${fileLabel} must export createNoStoreMiddleware() and registerNoStorePaths().`,
      );
      return issues;
    }

    const isNoStoreHeaderCall = (node) =>
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "header" &&
      node.arguments.length >= 2 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      node.arguments[0].text.toLowerCase() === "cache-control" &&
      ts.isStringLiteralLike(node.arguments[1]) &&
      /\bno-store\b/i.test(node.arguments[1].text);

    const isAwaitNext = (node) =>
      ts.isAwaitExpression(node) &&
      ts.isCallExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "next";

    const containsNode = (root, predicate) => {
      if (!root) return false;
      let found = false;
      const walkSubtree = (node) => {
        if (!node || found) return;
        if (predicate(node)) {
          found = true;
          return;
        }
        ts.forEachChild(node, walkSubtree);
      };
      walkSubtree(root);
      return found;
    };

    const headerPositions = [];
    const nextPositions = [];
    let hasTryFinallyNoStore = false;
    const inspectMiddleware = (node) => {
      if (!node) return;
      if (isNoStoreHeaderCall(node)) {
        headerPositions.push(node.getStart(nsSf));
      }
      if (isAwaitNext(node)) {
        nextPositions.push(node.getStart(nsSf));
      }
      if (
        ts.isTryStatement(node) &&
        node.finallyBlock &&
        containsNode(node.tryBlock, isAwaitNext) &&
        containsNode(node.finallyBlock, isNoStoreHeaderCall)
      ) {
        hasTryFinallyNoStore = true;
      }
      ts.forEachChild(node, inspectMiddleware);
    };
    inspectMiddleware(middlewareFn.body);
    const firstNext = nextPositions.length > 0 ? Math.min(...nextPositions) : -1;
    if (firstNext < 0 || !headerPositions.some((pos) => pos < firstNext)) {
      issues.push(
        `${fileLabel}: createNoStoreMiddleware() must set Cache-Control: no-store before await next().`,
      );
    }
    if (!hasTryFinallyNoStore) {
      issues.push(
        `${fileLabel}: createNoStoreMiddleware() must wrap await next() in try { ... } finally { ... } and set Cache-Control: no-store in finally.`,
      );
    }

    const callsCreateMiddleware = containsNode(
      registerFn.body,
      (node) =>
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "createNoStoreMiddleware",
    );
    const callsAppUse = containsNode(
      registerFn.body,
      (node) =>
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === "app" &&
        node.expression.name.text === "use",
    );
    if (!callsCreateMiddleware || !callsAppUse) {
      issues.push(
        `${fileLabel}: registerNoStorePaths() must call createNoStoreMiddleware() and register it with app.use(...).`,
      );
    }

    return issues;
  }

  const noStoreMiddlewareFixtures = [
    {
      name: "valid pre-next + try/finally post-next",
      source: [
        "export function createNoStoreMiddleware() {",
        "  return async (c, next) => {",
        '    c.header("Cache-Control", "no-store");',
        "    try {",
        "      await next();",
        "    } finally {",
        '      c.header("Cache-Control", "no-store");',
        "    }",
        "  };",
        "}",
        "export function registerNoStorePaths(app, paths) {",
        "  const middleware = createNoStoreMiddleware();",
        "  for (const routePath of paths) app.use(routePath, middleware);",
        "}",
      ].join("\n"),
      expectValid: true,
    },
    {
      name: "invalid missing try/finally around await next()",
      source: [
        "export function createNoStoreMiddleware() {",
        "  return async (c, next) => {",
        '    c.header("Cache-Control", "no-store");',
        "    await next();",
        '    c.header("Cache-Control", "no-store");',
        "  };",
        "}",
        "export function registerNoStorePaths(app, paths) {",
        "  const middleware = createNoStoreMiddleware();",
        "  for (const routePath of paths) app.use(routePath, middleware);",
        "}",
      ].join("\n"),
      expectValid: false,
    },
    {
      name: "invalid post-next header inside try instead of finally",
      source: [
        "export function createNoStoreMiddleware() {",
        "  return async (c, next) => {",
        '    c.header("Cache-Control", "no-store");',
        "    try {",
        "      await next();",
        '      c.header("Cache-Control", "no-store");',
        "    } finally {",
        "    }",
        "  };",
        "}",
        "export function registerNoStorePaths(app, paths) {",
        "  const middleware = createNoStoreMiddleware();",
        "  for (const routePath of paths) app.use(routePath, middleware);",
        "}",
      ].join("\n"),
      expectValid: false,
    },
    {
      name: "invalid missing pre-next header",
      source: [
        "export function createNoStoreMiddleware() {",
        "  return async (c, next) => {",
        "    try {",
        "      await next();",
        "    } finally {",
        '      c.header("Cache-Control", "no-store");',
        "    }",
        "  };",
        "}",
        "export function registerNoStorePaths(app, paths) {",
        "  const middleware = createNoStoreMiddleware();",
        "  for (const routePath of paths) app.use(routePath, middleware);",
        "}",
      ].join("\n"),
      expectValid: false,
    },
  ];
  for (const fixture of noStoreMiddlewareFixtures) {
    const fixtureIssues = checkNoStoreMiddlewareHelper(
      fixture.source,
      "fixture-no-store.ts",
    );
    if (fixture.expectValid && fixtureIssues.length !== 0) {
      violations.push(
        `[content-and-feed-security] Middleware self-test fixture "${fixture.name}" expected 0 issue(s) but found ${fixtureIssues.length}: ${JSON.stringify(fixtureIssues)}.`,
      );
    } else if (!fixture.expectValid && fixtureIssues.length === 0) {
      violations.push(
        `[content-and-feed-security] Middleware self-test fixture "${fixture.name}" expected violation(s) but found 0.`,
      );
    }
  }

  const noStoreHelperPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/http/no-store.ts",
  );
  if (!existsSync(noStoreHelperPath)) {
    violations.push(
      "[content-and-feed-security] Missing packages/control-plane/src/http/no-store.ts.",
    );
  } else {
    for (const issue of checkNoStoreMiddlewareHelper(
      readFileSync(noStoreHelperPath, "utf8"),
      "packages/control-plane/src/http/no-store.ts",
    )) {
      violations.push(`[content-and-feed-security] ${issue}`);
    }
  }

  for (const [fileRel, requiredPatterns] of [
    [
      "packages/control-plane/src/http/routes/auth-routes.ts",
      ["/api/auth/*"],
    ],
    [
      "packages/control-plane/src/http/routes/llm-settings-routes.ts",
      ["/api/settings/models", "/api/settings/models/*"],
    ],
    [
      "packages/control-plane/src/http/routes/owner-settings-routes.ts",
      ["/api/settings/search", "/api/settings/search/*"],
    ],
    [
      "packages/control-plane/src/http/routes/mcp-connector-routes.ts",
      ["/api/connectors/mcp", "/api/connectors/mcp/*"],
    ],
    [
      "packages/control-plane/src/http/routes/google-connector-routes.ts",
      [
        "/api/connectors",
        "/api/connectors/google",
        "/api/connectors/google/*",
        "/api/connectors/gmail/*",
        "/api/connectors/calendar/*",
      ],
    ],
    [
      "packages/control-plane/src/http/routes/notification-settings-routes.ts",
      [
        "/api/notifications/subscriptions",
        "/api/notifications/subscriptions/*",
        "/api/notifications/logs",
        "/api/notifications/webhooks",
        "/api/notifications/webhooks/*",
        "/api/webhooks",
        "/api/webhooks/*",
      ],
    ],
  ]) {
    const absPath = path.join(REPO_ROOT, fileRel);
    if (!existsSync(absPath)) {
      violations.push(`[content-and-feed-security] Missing ${fileRel}.`);
      continue;
    }
    for (const issue of checkSharedNoStoreRegistration(
      readFileSync(absPath, "utf8"),
      { fileLabel: path.basename(fileRel), requiredPatterns },
    )) {
      violations.push(`[content-and-feed-security] ${issue}`);
    }
  }
}

// 4a-ter-duodecies. Passkey & Notification single-translation cleanup,
// useNotifications concurrency/sequence guards, and shadcn/ui Skeleton/Spinner
// loading hygiene (principle-encode-lessons-in-structure).
{
  const usePasskeysHygienePath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-passkeys.ts",
  );
  if (!existsSync(usePasskeysHygienePath)) {
    violations.push(
      "[notifications-passkey-hygiene] Missing packages/web/src/hooks/use-passkeys.ts.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(usePasskeysHygienePath, "utf8"),
    );
    if (!/function\s+passkeyErrorMessage\s*\(\s*[^,)]+,\s*t\b/.test(source)) {
      violations.push(
        "[notifications-passkey-hygiene] passkeyErrorMessage() in use-passkeys.ts must accept t as its second parameter so DOMException and fallback errors translate once.",
      );
    }
    const helperBody = extractMethodBody(
      source,
      /function\s+passkeyErrorMessage\s*\(\s*[^,)]+,\s*t[^)]*\)\s*(?::\s*string)?\s*\{/,
    );
    for (const token of [
      "SecurityError",
      "NotAllowedError",
      "AbortError",
      "InvalidStateError",
      't("Something went wrong")',
      "return t(",
    ]) {
      if (!helperBody || !helperBody.includes(token)) {
        violations.push(
          `[notifications-passkey-hygiene] passkeyErrorMessage() in use-passkeys.ts must include ${token}.`,
        );
      }
    }
    if (/\bpasskeyErrorMessage\(\s*[^,)]+\s*\)/.test(source)) {
      violations.push(
        "[notifications-passkey-hygiene] Every call to passkeyErrorMessage() in use-passkeys.ts must pass t as the second argument.",
      );
    }
    if (!/\bpasskeyErrorMessage\(\s*error\s*,\s*t\s*\)/.test(source)) {
      violations.push(
        "[notifications-passkey-hygiene] use-passkeys.ts must call passkeyErrorMessage(error, t).",
      );
    }
  }

  const passkeyPanelHygienePath = path.join(
    REPO_ROOT,
    "packages/web/src/components/views/passkey-settings-panel.tsx",
  );
  if (!existsSync(passkeyPanelHygienePath)) {
    violations.push(
      "[notifications-passkey-hygiene] Missing packages/web/src/components/views/passkey-settings-panel.tsx.",
    );
  } else {
    const rawSource = readFileSync(passkeyPanelHygienePath, "utf8");
    const source = stripSourceComments(rawSource);
    if (!source.includes("{notice.text}")) {
      violations.push(
        "[notifications-passkey-hygiene] passkey-settings-panel.tsx must render {notice.text} directly.",
      );
    }
    if (/\bt\(\s*notice(?:\?)?\.text\s*\)/.test(source)) {
      violations.push(
        "[notifications-passkey-hygiene] passkey-settings-panel.tsx must not double-translate notice.text with t(notice.text).",
      );
    }
    if (
      !/import\s*\{[^}]*\bPasskeyRow\b[^}]*\}\s*from\s*["']\.\.\/settings\/passkey-row["']/.test(
        source,
      ) ||
      !source.includes("<PasskeyRow")
    ) {
      violations.push(
        "[notifications-passkey-hygiene] passkey-settings-panel.tsx must import and render <PasskeyRow /> from ../settings/passkey-row.",
      );
    }
  }

  const passkeyRowHygienePath = path.join(
    REPO_ROOT,
    "packages/web/src/components/settings/passkey-row.tsx",
  );
  if (!existsSync(passkeyRowHygienePath)) {
    violations.push(
      "[notifications-passkey-hygiene] Missing packages/web/src/components/settings/passkey-row.tsx.",
    );
  } else {
    const rawSource = readFileSync(passkeyRowHygienePath, "utf8");
    const sf = ts.createSourceFile(
      "passkey-row.tsx",
      rawSource,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    let foundRenameSaveBtn = false;
    let renameSaveHasBusy = false;
    let renameSaveHasSpinner = false;
    const subtreeHasSpinner = (node) => {
      if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(sf) === "Spinner"
      ) {
        return true;
      }
      let matched = false;
      ts.forEachChild(node, (child) => {
        if (!matched && subtreeHasSpinner(child)) matched = true;
      });
      return matched;
    };
    const visitPasskeyButtons = (node) => {
      if (ts.isJsxElement(node)) {
        const opening = node.openingElement;
        if (opening.tagName.getText(sf) === "Button") {
          let isRenameSave = false;
          let hasBusy = false;
          for (const attr of opening.attributes.properties) {
            if (!ts.isJsxAttribute(attr)) continue;
            const attrName = attr.name.getText(sf);
            const attrInit = attr.initializer?.getText(sf) ?? "";
            if (
              attrName === "data-testid" &&
              (attrInit === '"passkey-rename-save"' ||
                attrInit === "'passkey-rename-save'")
            ) {
              isRenameSave = true;
            }
            if (attrName === "aria-busy" && /renaming/.test(attrInit)) {
              hasBusy = true;
            }
          }
          if (isRenameSave) {
            foundRenameSaveBtn = true;
            renameSaveHasBusy = hasBusy;
            renameSaveHasSpinner = subtreeHasSpinner(node);
          }
        }
      }
      ts.forEachChild(node, visitPasskeyButtons);
    };
    visitPasskeyButtons(sf);
    if (!foundRenameSaveBtn || !renameSaveHasBusy || !renameSaveHasSpinner) {
      violations.push(
        "[notifications-passkey-hygiene] passkey-rename-save <Button> in passkey-row.tsx must set aria-busy={renaming} and render <Spinner /> while renaming.",
      );
    }
  }

  const useNotificationsHygienePath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-notifications.ts",
  );
  if (!existsSync(useNotificationsHygienePath)) {
    violations.push(
      "[notifications-passkey-hygiene] Missing packages/web/src/hooks/use-notifications.ts.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(useNotificationsHygienePath, "utf8"),
    );
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef",
      "settingsSeqRef",
      "logsSeqRef",
      "++loadSeqRef.current",
      "++settingsSeqRef.current",
      "++logsSeqRef.current",
      "loadSeqRef.current += 1",
      "settingsSeqRef.current += 1",
      "logsSeqRef.current += 1",
    ]) {
      if (!source.includes(token)) {
        violations.push(
          `[notifications-passkey-hygiene] use-notifications.ts must include ${token}.`,
        );
      }
    }
    const loadBody = extractMethodBody(
      source,
      /const\s+load\s*=\s*useCallback\(\s*async\s*\(\)\s*=>\s*\{/,
    );
    for (const guard of [
      "=== settingsSeqRef.current",
      "=== logsSeqRef.current",
      "=== loadSeqRef.current",
    ]) {
      if (!loadBody || !loadBody.includes(guard)) {
        violations.push(
          `[notifications-passkey-hygiene] load() in use-notifications.ts must guard state commits with ${guard}.`,
        );
      }
    }
    for (const [fnLabel, fnRe] of [
      [
        "updateSettings",
        /const\s+updateSettings\s*=\s*useCallback\(\s*async[\s\S]*?runBusy\(\s*["']settings["']\s*,\s*async\s*\(\)\s*=>\s*\{/,
      ],
      [
        "handleSaveAntiNoise",
        /const\s+handleSaveAntiNoise\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
      ],
    ]) {
      const fnBody = extractMethodBody(source, fnRe);
      if (!fnBody || !fnBody.includes("settingsSeqRef.current += 1")) {
        violations.push(
          `[notifications-passkey-hygiene] ${fnLabel}() in use-notifications.ts must bump settingsSeqRef.current += 1 so slow initial loads cannot overwrite saved settings.`,
        );
      }
    }
    const refreshLogsBody = extractMethodBody(
      source,
      /const\s+refreshLogs\s*=\s*useCallback\(\s*async\s*\(\)\s*=>\s*\{/,
    );
    if (
      !refreshLogsBody ||
      !refreshLogsBody.includes("++logsSeqRef.current") ||
      !refreshLogsBody.includes("=== logsSeqRef.current")
    ) {
      violations.push(
        "[notifications-passkey-hygiene] refreshLogs() in use-notifications.ts must guard log commits with ++logsSeqRef.current and === logsSeqRef.current.",
      );
    }
  }

  const notificationPanelHygienePath = path.join(
    REPO_ROOT,
    "packages/web/src/components/views/notification-settings-panel.tsx",
  );
  if (!existsSync(notificationPanelHygienePath)) {
    violations.push(
      "[notifications-passkey-hygiene] Missing packages/web/src/components/views/notification-settings-panel.tsx.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(notificationPanelHygienePath, "utf8"),
    );
    for (const token of [
      "<Skeleton",
      'data-testid="notifications-loading"',
      'aria-busy="true"',
      "{notice.text}",
    ]) {
      if (!source.includes(token)) {
        violations.push(
          `[notifications-passkey-hygiene] notification-settings-panel.tsx must include ${token}.`,
        );
      }
    }
    if (/\bt\(\s*notice(?:\?)?\.text\s*\)/.test(source)) {
      violations.push(
        "[notifications-passkey-hygiene] notification-settings-panel.tsx must not double-translate notice.text with t(notice.text).",
      );
    }
  }

  const feedWhyDialogHygienePath = path.join(
    REPO_ROOT,
    "packages/web/src/components/common/feed-why-dialog.tsx",
  );
  if (!existsSync(feedWhyDialogHygienePath)) {
    violations.push(
      "[notifications-passkey-hygiene] Missing packages/web/src/components/common/feed-why-dialog.tsx.",
    );
  } else {
    const rawSource = readFileSync(feedWhyDialogHygienePath, "utf8");
    const source = stripSourceComments(rawSource);
    for (const token of [
      "<Skeleton",
      'data-testid="feed-why-loading"',
      'aria-busy="true"',
      'size="sm"',
    ]) {
      if (!source.includes(token)) {
        violations.push(
          `[notifications-passkey-hygiene] feed-why-dialog.tsx must include ${token}.`,
        );
      }
    }
    const sf = ts.createSourceFile(
      "feed-why-dialog.tsx",
      rawSource,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const visitButtons = (node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tagName = node.tagName.getText(sf);
        if (tagName === "Button") {
          for (const attr of node.attributes.properties) {
            if (
              ts.isJsxAttribute(attr) &&
              attr.name.getText(sf) === "className" &&
              attr.initializer &&
              /\bh-9\b/.test(attr.initializer.getText(sf))
            ) {
              violations.push(
                "[notifications-passkey-hygiene] feed-why-dialog.tsx must not override <Button> height with h-9; use size=\"sm\".",
              );
            }
          }
        }
      }
      ts.forEachChild(node, visitButtons);
    };
    visitButtons(sf);
  }
}

// 4a-ter-tredecies. Attachment & Avatar sandbox headers, unauthenticated 401
// and remaining sensitive API Cache-Control: no-store coverage, and
// locale-neutral System Files workspace directory description
// (principle-encode-lessons-in-structure).
{
  const chatRoutesPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/http/routes/chat-routes.ts",
  );
  if (!existsSync(chatRoutesPath)) {
    violations.push(
      "[attachment-avatar-and-api-no-store] Missing packages/control-plane/src/http/routes/chat-routes.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(chatRoutesPath, "utf8"));
    if (
      !/import\s*\{[^}]*\bbuildSafeDownloadHeaders\b[^}]*\}\s*from\s*["']\.\.\/content-headers\.js["']/.test(
        source,
      )
    ) {
      violations.push(
        '[attachment-avatar-and-api-no-store] chat-routes.ts must import buildSafeDownloadHeaders from "../content-headers.js".',
      );
    }
    const rawBody = extractMethodBody(
      source,
      /app\.get\(\s*["']\/api\/attachments\/:attachmentId\/raw["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
    );
    if (
      !rawBody ||
      !rawBody.includes("buildSafeDownloadHeaders(") ||
      !rawBody.includes("inlineSafe") ||
      !/download\s*\|\|\s*!inlineSafe/.test(rawBody)
    ) {
      violations.push(
        "[attachment-avatar-and-api-no-store] GET /api/attachments/:attachmentId/raw in chat-routes.ts must call buildSafeDownloadHeaders() with download: download || !inlineSafe.",
      );
    }
  }

  const assistantRoutesPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/http/routes/assistant-settings-routes.ts",
  );
  if (!existsSync(assistantRoutesPath)) {
    violations.push(
      "[attachment-avatar-and-api-no-store] Missing packages/control-plane/src/http/routes/assistant-settings-routes.ts.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(assistantRoutesPath, "utf8"),
    );
    if (
      !/import\s*\{[^}]*\bbuildSafeDownloadHeaders\b[^}]*\}\s*from\s*["']\.\.\/content-headers\.js["']/.test(
        source,
      )
    ) {
      violations.push(
        '[attachment-avatar-and-api-no-store] assistant-settings-routes.ts must import buildSafeDownloadHeaders from "../content-headers.js".',
      );
    }
    const avatarBody = extractMethodBody(
      source,
      /app\.get\(\s*["']\/api\/assistant\/avatar["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
    );
    const noStoreIdx = avatarBody
      ? avatarBody.search(
          /c\.header\(\s*["']cache-control["']\s*,\s*["'][^"']*\bno-store\b/i,
        )
      : -1;
    const notFoundIdx = avatarBody
      ? avatarBody.indexOf("AVATAR_NOT_FOUND")
      : -1;
    if (
      !avatarBody ||
      !avatarBody.includes("buildSafeDownloadHeaders(") ||
      noStoreIdx < 0 ||
      notFoundIdx < 0 ||
      noStoreIdx > notFoundIdx
    ) {
      violations.push(
        "[attachment-avatar-and-api-no-store] GET /api/assistant/avatar in assistant-settings-routes.ts must set Cache-Control: no-store before 404 AVATAR_NOT_FOUND and build 200 headers via buildSafeDownloadHeaders().",
      );
    }
  }

  const authGuardFilePath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/http/routes/auth-routes.ts",
  );
  if (!existsSync(authGuardFilePath)) {
    violations.push(
      "[attachment-avatar-and-api-no-store] Missing packages/control-plane/src/http/routes/auth-routes.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(authGuardFilePath, "utf8"));
    const guardBody = extractMethodBody(
      source,
      /export\s+function\s+registerAuthGuard\s*\([^)]*\)\s*(?::\s*void)?\s*\{/,
    );
    const noStoreIdx = guardBody
      ? guardBody.search(
          /c\.header\(\s*["']cache-control["']\s*,\s*["'][^"']*\bno-store\b/i,
        )
      : -1;
    const unauthIdx = guardBody ? guardBody.indexOf("UNAUTHENTICATED") : -1;
    if (
      !guardBody ||
      noStoreIdx < 0 ||
      unauthIdx < 0 ||
      noStoreIdx > unauthIdx
    ) {
      violations.push(
        '[attachment-avatar-and-api-no-store] registerAuthGuard() in auth-routes.ts must call c.header("Cache-Control", "no-store") before returning 401 UNAUTHENTICATED.',
      );
    }
  }

  for (const [fileRel, requiredPatterns] of [
    [
      "packages/control-plane/src/http/routes/sentinel-security-routes.ts",
      [
        "/api/sentinel/standin-tokens",
        "/api/sentinel/standin-tokens/*",
        "/api/credentials",
        "/api/credentials/*",
      ],
    ],
    [
      "packages/control-plane/src/http/routes/sentinel-routes.ts",
      [
        "/api/approvals",
        "/api/approvals/*",
        "/api/sentinel/policies",
        "/api/sentinel/policies/*",
      ],
    ],
    [
      "packages/control-plane/src/http/routes/sentinel-audit-routes.ts",
      [
        "/api/sentinel/audit",
        "/api/sentinel/audit/*",
        "/api/sentinel/simulate",
      ],
    ],
    [
      "packages/control-plane/src/http/routes/workspace-routes.ts",
      ["/api/memories", "/api/memories/*"],
    ],
    [
      "packages/control-plane/src/http/routes/passkey-routes.ts",
      ["/api/auth/passkeys", "/api/auth/passkeys/*"],
    ],
    [
      "packages/control-plane/src/http/routes/chat-routes.ts",
      ["/api/attachments/*"],
    ],
    [
      "packages/control-plane/src/http/routes/assistant-settings-routes.ts",
      ["/api/assistant/avatar"],
    ],
  ]) {
    const absPath = path.join(REPO_ROOT, fileRel);
    if (!existsSync(absPath)) {
      violations.push(`[attachment-avatar-and-api-no-store] Missing ${fileRel}.`);
      continue;
    }
    for (const issue of checkSharedNoStoreRegistration(
      readFileSync(absPath, "utf8"),
      { fileLabel: path.basename(fileRel), requiredPatterns },
    )) {
      violations.push(`[attachment-avatar-and-api-no-store] ${issue}`);
    }
  }

  const cpSystemFilesWorkspacePath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/system-files/system-files-workspace.ts",
  );
  if (!existsSync(cpSystemFilesWorkspacePath)) {
    violations.push(
      "[attachment-avatar-and-api-no-store] Missing packages/control-plane/src/system-files/system-files-workspace.ts.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(cpSystemFilesWorkspacePath, "utf8"),
    );
    if (
      source.includes("Sandbox 工作区目录") ||
      !source.includes('"Sandbox workspace directory"')
    ) {
      violations.push(
        '[attachment-avatar-and-api-no-store] system-files-workspace.ts must emit locale-neutral "Sandbox workspace directory" with zero hardcoded "Sandbox 工作区目录".',
      );
    }
  }

  const webSystemFileRowPath = path.join(
    REPO_ROOT,
    "packages/web/src/components/common/system-file-row.tsx",
  );
  if (!existsSync(webSystemFileRowPath)) {
    violations.push(
      "[attachment-avatar-and-api-no-store] Missing packages/web/src/components/common/system-file-row.tsx.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(webSystemFileRowPath, "utf8"),
    );
    if (
      source.includes("Sandbox 工作区目录") ||
      !source.includes('data-testid="system-file-description"') ||
      !/\bt\(\s*(?:WORKSPACE_DIRECTORY_DESCRIPTION|entry\.description)\s*\)/.test(
        source,
      )
    ) {
      violations.push(
        '[attachment-avatar-and-api-no-store] system-file-row.tsx must omit hardcoded "Sandbox 工作区目录", render data-testid="system-file-description", and localize descriptions via t().',
      );
    }
  }
}

// 4a-ter-quattuordecies. Transactional write-before-delete Assistant avatar
// updates and remaining sensitive API Cache-Control: no-store coverage
// (principle-encode-lessons-in-structure).
{
  const wildcardSubsumptionFixtures = [
    {
      name: "valid wildcard registration covers child path before routes",
      source: [
        'import { registerNoStorePaths } from "../no-store.js";',
        'registerNoStorePaths(app, ["/api/settings/assistant", "/api/assistant/*"]);',
        'app.get("/api/assistant/avatar", () => {});',
      ].join("\n"),
      requiredPatterns: ["/api/assistant/avatar"],
      expectValid: true,
    },
    {
      name: "invalid wildcard registration after child route",
      source: [
        'import { registerNoStorePaths } from "../no-store.js";',
        'app.get("/api/assistant/avatar", () => {});',
        'registerNoStorePaths(app, ["/api/assistant/*"]);',
      ].join("\n"),
      requiredPatterns: ["/api/assistant/avatar"],
      expectValid: false,
    },
    {
      name: "invalid child registration does not cover wildcard requirement",
      source: [
        'import { registerNoStorePaths } from "../no-store.js";',
        'registerNoStorePaths(app, ["/api/assistant/avatar"]);',
        'app.get("/api/assistant/avatar", () => {});',
      ].join("\n"),
      requiredPatterns: ["/api/assistant/*"],
      expectValid: false,
    },
  ];
  for (const fixture of wildcardSubsumptionFixtures) {
    const fixtureIssues = checkSharedNoStoreRegistration(fixture.source, {
      fileLabel: "fixture.ts",
      requiredPatterns: fixture.requiredPatterns,
    });
    if (fixture.expectValid && fixtureIssues.length !== 0) {
      violations.push(
        `[avatar-atomicity-and-remaining-no-store] Self-test fixture "${fixture.name}" expected 0 issue(s) but found ${fixtureIssues.length}: ${JSON.stringify(fixtureIssues)}.`,
      );
    } else if (!fixture.expectValid && fixtureIssues.length === 0) {
      violations.push(
        `[avatar-atomicity-and-remaining-no-store] Self-test fixture "${fixture.name}" expected violation(s) but found 0.`,
      );
    }
  }

  const avatarHelperPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/assistant/assistant-avatar.ts",
  );
  if (!existsSync(avatarHelperPath)) {
    violations.push(
      "[avatar-atomicity-and-remaining-no-store] Missing packages/control-plane/src/assistant/assistant-avatar.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(avatarHelperPath, "utf8"));
    if (!/export\s+function\s+removeAvatarFile\s*\(/.test(source)) {
      violations.push(
        "[avatar-atomicity-and-remaining-no-store] assistant-avatar.ts must export removeAvatarFile().",
      );
    }
    const prepareBody = extractMethodBody(
      source,
      /export\s+function\s+prepareAssistantAvatarUpdate\s*\([\s\S]*?\)\s*:\s*PreparedAssistantAvatarUpdate\s*\{/,
    );
    const writeIdx = prepareBody ? prepareBody.indexOf("writeFileSync(") : -1;
    const removeCalls = prepareBody
      ? [...prepareBody.matchAll(/removeAvatarFile\s*\(([^)]*)\)/g)]
      : [];
    const hasInvalidRemove = removeCalls.some((match) => {
      const idx = match.index ?? -1;
      const args = match[1] ?? "";
      return (
        writeIdx < 0 ||
        idx < writeIdx ||
        args.includes("current.avatarFile") ||
        !/\bfileName\b/.test(args)
      );
    });
    if (
      !prepareBody ||
      !prepareBody.includes("decodeAvatarDataUrl(") ||
      writeIdx < 0 ||
      hasInvalidRemove ||
      prepareBody.includes("rmSync(")
    ) {
      violations.push(
        "[avatar-atomicity-and-remaining-no-store] prepareAssistantAvatarUpdate() must decode and write the replacement file without deleting the previous avatar file (only cleaning up newly created fileName on write failure).",
      );
    }
    const applyBody = extractMethodBody(
      source,
      /export\s+function\s+applyTransactionalAvatarUpdate(?:<[^>]+>)?\s*\([\s\S]*?\)\s*:\s*T\s*\{/,
    );
    const prepareIdx = applyBody
      ? applyBody.indexOf("prepareAssistantAvatarUpdate(")
      : -1;
    const tryIdx = applyBody ? applyBody.indexOf("try {") : -1;
    const commitIdx = applyBody ? applyBody.indexOf("commit(") : -1;
    const catchIdx = applyBody ? applyBody.search(/\}\s*catch\b/) : -1;
    const throwIdx =
      applyBody && catchIdx >= 0 ? applyBody.indexOf("throw error;", catchIdx) : -1;
    const catchSection =
      applyBody && catchIdx >= 0 && throwIdx >= 0
        ? applyBody.slice(catchIdx, throwIdx + "throw error;".length)
        : "";
    const postCommitSection =
      applyBody && throwIdx >= 0 ? applyBody.slice(throwIdx + "throw error;".length) : "";
    if (
      !applyBody ||
      prepareIdx < 0 ||
      tryIdx < 0 ||
      commitIdx < 0 ||
      catchIdx < 0 ||
      throwIdx < 0 ||
      !(prepareIdx < tryIdx && tryIdx < commitIdx && commitIdx < catchIdx) ||
      !catchSection.includes("prepared.createdFile") ||
      !catchSection.includes("removeAvatarFile(") ||
      !postCommitSection.includes("prepared.obsoleteFile") ||
      !postCommitSection.includes("prepared.obsoleteFile !== prepared.fields.avatarFile") ||
      !postCommitSection.includes("removeAvatarFile(")
    ) {
      violations.push(
        "[avatar-atomicity-and-remaining-no-store] applyTransactionalAvatarUpdate() must prepare before commit, roll back createdFile on commit error, rethrow, and remove obsoleteFile (guarded !== avatarFile) only after commit succeeds.",
      );
    }
  }

  const assistantServicePath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/assistant/service.ts",
  );
  if (!existsSync(assistantServicePath)) {
    violations.push(
      "[avatar-atomicity-and-remaining-no-store] Missing packages/control-plane/src/assistant/service.ts.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(assistantServicePath, "utf8"),
    );
    if (
      !/import\s*\{[^}]*\bapplyTransactionalAvatarUpdate\b[^}]*\}\s*from\s*["']\.\/assistant-avatar\.js["']/.test(
        source,
      )
    ) {
      violations.push(
        '[avatar-atomicity-and-remaining-no-store] assistant/service.ts must import applyTransactionalAvatarUpdate from "./assistant-avatar.js".',
      );
    }
    const updateProfileBody = extractMethodBody(
      source,
      /updateProfile\s*\([\s\S]*?\)\s*:\s*AssistantProfileDto\s*\{/,
    );
    const txIdx = updateProfileBody
      ? updateProfileBody.indexOf("applyTransactionalAvatarUpdate(")
      : -1;
    const dbUpdateIdx = updateProfileBody
      ? updateProfileBody.indexOf("this.db")
      : -1;
    if (
      !updateProfileBody ||
      txIdx < 0 ||
      dbUpdateIdx < 0 ||
      txIdx > dbUpdateIdx ||
      updateProfileBody.includes("resolveAssistantAvatarUpdate(")
    ) {
      violations.push(
        "[avatar-atomicity-and-remaining-no-store] AssistantService.updateProfile() must execute its SQLite update inside applyTransactionalAvatarUpdate() and omit resolveAssistantAvatarUpdate().",
      );
    }
  }

  for (const [fileRel, requiredPatterns] of [
    ["packages/control-plane/src/http/routes/data-controls-routes.ts", ["/api/data/*"]],
    [
      "packages/control-plane/src/http/routes/usage-routes.ts",
      ["/api/usage/*", "/api/runs/:runId/budget/relax"],
    ],
    ["packages/control-plane/src/http/routes/system-routes.ts", ["/api/system/*"]],
    [
      "packages/control-plane/src/http/routes/assistant-settings-routes.ts",
      ["/api/settings/assistant", "/api/assistant/*"],
    ],
    [
      "packages/control-plane/src/http/routes/owner-settings-routes.ts",
      [
        "/api/settings/search",
        "/api/settings/search/*",
        "/api/settings/owner",
        "/api/heartbeat/settings",
      ],
    ],
    [
      "packages/control-plane/src/http/routes/sandbox-file-routes.ts",
      ["/api/sandbox/*", "/api/system-files", "/api/system-files/*"],
    ],
    [
      "packages/control-plane/src/http/routes/sandbox-routes.ts",
      ["/api/sandbox/*", "/api/browser/*"],
    ],
  ]) {
    const absPath = path.join(REPO_ROOT, fileRel);
    if (!existsSync(absPath)) {
      violations.push(
        `[avatar-atomicity-and-remaining-no-store] Missing ${fileRel}.`,
      );
      continue;
    }
    for (const issue of checkSharedNoStoreRegistration(
      readFileSync(absPath, "utf8"),
      { fileLabel: path.basename(fileRel), requiredPatterns },
    )) {
      violations.push(`[avatar-atomicity-and-remaining-no-store] ${issue}`);
    }
  }

  const sandboxRoutesPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/http/routes/sandbox-routes.ts",
  );
  if (!existsSync(sandboxRoutesPath)) {
    violations.push(
      "[avatar-atomicity-and-remaining-no-store] Missing packages/control-plane/src/http/routes/sandbox-routes.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(sandboxRoutesPath, "utf8"));
    if (
      !/import\s*\{[^}]*\bbuildSafeDownloadHeaders\b[^}]*\}\s*from\s*["']\.\.\/content-headers\.js["']/.test(
        source,
      ) ||
      !/import\s*\{[^}]*\bsanitizeHttpHeaderValue\b[^}]*\}\s*from\s*["']\.\.\/content-headers\.js["']/.test(
        source,
      )
    ) {
      violations.push(
        '[avatar-atomicity-and-remaining-no-store] sandbox-routes.ts must import buildSafeDownloadHeaders and sanitizeHttpHeaderValue from "../content-headers.js".',
      );
    }
    const registerFileRoutesIdx = source.indexOf("registerSandboxFileRoutes(");
    const healthRouteIdx = source.indexOf('app.get("/api/sandbox/health"');
    const resetRouteIdx = source.indexOf('app.post("/api/sandbox/reset"');
    if (
      registerFileRoutesIdx < 0 ||
      healthRouteIdx < 0 ||
      resetRouteIdx < 0 ||
      registerFileRoutesIdx > healthRouteIdx ||
      registerFileRoutesIdx > resetRouteIdx
    ) {
      violations.push(
        "[avatar-atomicity-and-remaining-no-store] sandbox-routes.ts must invoke registerSandboxFileRoutes() before GET /api/sandbox/health and POST /api/sandbox/reset.",
      );
    }
    const thumbBody = extractMethodBody(
      source,
      /app\.get\(\s*["']\/api\/browser\/thumbnail["']\s*,\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/,
    );
    if (
      !thumbBody ||
      !thumbBody.includes("buildSafeDownloadHeaders(") ||
      !/"x-browser-url"\s*:\s*sanitizeHttpHeaderValue\(\s*thumbnail\.url\s*\)/.test(
        thumbBody,
      )
    ) {
      violations.push(
        '[avatar-atomicity-and-remaining-no-store] GET /api/browser/thumbnail in sandbox-routes.ts must route 200 headers through buildSafeDownloadHeaders() while preserving "x-browser-url": sanitizeHttpHeaderValue(thumbnail.url).',
      );
    }
  }
}

// 4a-ter-quindecies. Strict Markdown URL/image sanitization, bilingual System
// Files type labels, and keyboard focus-visible accessibility
// (principle-encode-lessons-in-structure).
{
  const sanitizeUrlPath = path.join(
    REPO_ROOT,
    "packages/web/src/components/ui/markdown/sanitize-url.ts",
  );
  if (!existsSync(sanitizeUrlPath)) {
    violations.push(
      "[markdown-url-and-file-row-hygiene] Missing packages/web/src/components/ui/markdown/sanitize-url.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(sanitizeUrlPath, "utf8"));
    const hasExports =
      /export\s+function\s+sanitizeMarkdownHref\s*\(/.test(source) &&
      /export\s+function\s+sanitizeMarkdownImageSrc\s*\(/.test(source);
    const hasControlCharCheck =
      /\\u0000-\\u001[fF]/.test(source) && /\\u007[fF]/.test(source);
    const hasUrlConstructor = source.includes("new URL(");
    const imageBody = extractMethodBody(
      source,
      /export\s+function\s+sanitizeMarkdownImageSrc\s*\([\s\S]*?\)\s*:\s*string\s*\|\s*null\s*\{/,
    );
    const hrefBody = extractMethodBody(
      source,
      /export\s+function\s+sanitizeMarkdownHref\s*\([\s\S]*?\)\s*:\s*string\s*\|\s*null\s*\{/,
    );
    if (!hasExports) {
      violations.push(
        "[markdown-url-and-file-row-hygiene] sanitize-url.ts must export sanitizeMarkdownHref() and sanitizeMarkdownImageSrc().",
      );
    }
    if (!hasControlCharCheck || !hasUrlConstructor) {
      violations.push(
        "[markdown-url-and-file-row-hygiene] sanitize-url.ts must reject ASCII control characters (\\u0000-\\u001F/\\u007F) and validate via new URL().",
      );
    }
    if (
      !imageBody ||
      !imageBody.includes('"http:"') ||
      !imageBody.includes('"https:"') ||
      !imageBody.includes("hostname") ||
      imageBody.includes('"mailto:"')
    ) {
      violations.push(
        "[markdown-url-and-file-row-hygiene] sanitizeMarkdownImageSrc() must restrict images strictly to http:/https: with non-empty hostname and reject mailto:.",
      );
    }
    if (
      !hrefBody ||
      !hrefBody.includes('"http:"') ||
      !hrefBody.includes('"https:"') ||
      !hrefBody.includes('"mailto:"') ||
      !hrefBody.includes("hostname")
    ) {
      violations.push(
        "[markdown-url-and-file-row-hygiene] sanitizeMarkdownHref() must permit only http:, https: (with non-empty hostname), and mailto:.",
      );
    }
  }

  const inlineMarkdownPath = path.join(
    REPO_ROOT,
    "packages/web/src/components/ui/markdown/inline.tsx",
  );
  if (!existsSync(inlineMarkdownPath)) {
    violations.push(
      "[markdown-url-and-file-row-hygiene] Missing packages/web/src/components/ui/markdown/inline.tsx.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(inlineMarkdownPath, "utf8"),
    );
    const importsHref =
      /import\s*\{[^}]*\bsanitizeMarkdownHref\b[^}]*\}\s*from\s*["']\.\/sanitize-url(?:\.js|\.ts)?["']/.test(
        source,
      );
    const importsImage =
      /import\s*\{[^}]*\bsanitizeMarkdownImageSrc\b[^}]*\}\s*from\s*["']\.\/sanitize-url(?:\.js|\.ts)?["']/.test(
        source,
      );
    if (
      !importsHref ||
      !importsImage ||
      !source.includes("sanitizeMarkdownHref(") ||
      !source.includes("sanitizeMarkdownImageSrc(") ||
      /\bsanitizeUrl\s*\(/.test(source)
    ) {
      violations.push(
        '[markdown-url-and-file-row-hygiene] markdown/inline.tsx must import and call both sanitizeMarkdownHref() and sanitizeMarkdownImageSrc() from "./sanitize-url" without local sanitizeUrl().',
      );
    }
    if (
      !source.includes('data-testid="markdown-unsafe-image"') ||
      !source.includes('data-testid="markdown-unsafe-link"')
    ) {
      violations.push(
        '[markdown-url-and-file-row-hygiene] markdown/inline.tsx must render data-testid="markdown-unsafe-image" and data-testid="markdown-unsafe-link" fallbacks.',
      );
    }
  }

  const systemFileRowPath = path.join(
    REPO_ROOT,
    "packages/web/src/components/common/system-file-row.tsx",
  );
  if (!existsSync(systemFileRowPath)) {
    violations.push(
      "[markdown-url-and-file-row-hygiene] Missing packages/web/src/components/common/system-file-row.tsx.",
    );
  } else {
    const rawSystemFileRow = readFileSync(systemFileRowPath, "utf8");
    const source = stripSourceComments(rawSystemFileRow);
    const sf = ts.createSourceFile(
      "system-file-row.tsx",
      rawSystemFileRow,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const trTags = [];
    const visitTr = (node) => {
      if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(sf) === "tr"
      ) {
        trTags.push(node.getText(sf));
      }
      ts.forEachChild(node, visitTr);
    };
    visitTr(sf);
    const hasFocusableTr = trTags.some(
      (tag) => tag.includes("tabIndex={0}") && tag.includes("focus-visible:"),
    );
    if (
      !/\bt\(\s*fileTypeLabel\s*\(/.test(source) ||
      !source.includes('data-testid="system-file-type"')
    ) {
      violations.push(
        '[markdown-url-and-file-row-hygiene] system-file-row.tsx must pass fileTypeLabel() through t() and render data-testid="system-file-type".',
      );
    }
    if (!hasFocusableTr) {
      violations.push(
        "[markdown-url-and-file-row-hygiene] system-file-row.tsx <tr tabIndex={0}> must include focus-visible: keyboard focus styling.",
      );
    }
    if (
      !/<Folder\b[^>]*\baria-hidden="true"[^>]*\/>/.test(source) ||
      !/<FileText\b[^>]*\baria-hidden="true"[^>]*\/>/.test(source)
    ) {
      violations.push(
        '[markdown-url-and-file-row-hygiene] system-file-row.tsx must mark decorative <Folder /> and <FileText /> icons aria-hidden="true".',
      );
    }
  }
}

// 4a-ter-sedecies. Complete authenticated API Cache-Control: no-store coverage
// across chat and workspace routes (principle-encode-lessons-in-structure).
{
  for (const [fileRel, requiredPatterns] of [
    [
      "packages/control-plane/src/http/routes/chat-routes.ts",
      [
        "/api/threads",
        "/api/threads/*",
        "/api/attachments/*",
        "/api/runs/*",
        "/api/activities",
      ],
    ],
    [
      "packages/control-plane/src/http/routes/workspace-routes.ts",
      [
        "/api/goals",
        "/api/goals/*",
        "/api/feed",
        "/api/feed/*",
        "/api/ideas",
        "/api/ideas/*",
        "/api/artifacts",
        "/api/artifacts/*",
        "/api/memories",
        "/api/memories/*",
        "/api/settings/memory",
        "/api/routines",
        "/api/routines/*",
      ],
    ],
  ]) {
    const absPath = path.join(REPO_ROOT, fileRel);
    if (!existsSync(absPath)) {
      violations.push(`[chat-workspace-no-store] Missing ${fileRel}.`);
      continue;
    }
    for (const issue of checkSharedNoStoreRegistration(
      readFileSync(absPath, "utf8"),
      { fileLabel: path.basename(fileRel), requiredPatterns },
    )) {
      violations.push(`[chat-workspace-no-store] ${issue}`);
    }
  }
}

// 4a-ter-septendecies. DocumentEditor strict Markdown URL/image sanitization,
// useMemory concurrency & localized single-translated errors, and MemoryView
// <Skeleton /> / busy a11y (principle-encode-lessons-in-structure).
{
  const markdownUrlPath = path.join(
    REPO_ROOT,
    "packages/web/src/lib/markdown-url.ts",
  );
  if (!existsSync(markdownUrlPath)) {
    violations.push(
      "[editor-markdown-and-memory-hygiene] Missing packages/web/src/lib/markdown-url.ts.",
    );
  } else {
    const urlSource = stripSourceComments(readFileSync(markdownUrlPath, "utf8"));
    const hasUrlExports =
      /export\s+function\s+sanitizeMarkdownUrl\s*\(/.test(urlSource) &&
      /export\s+function\s+sanitizeMarkdownImageUrl\s*\(/.test(urlSource);
    const hasControlCharCheck =
      /\\u0000-\\u001[fF]/.test(urlSource) &&
      /\\u007[fF]/.test(urlSource) &&
      /\\uE000/i.test(urlSource) &&
      /\\uE001/i.test(urlSource);
    const hasWhitespaceReject = /\/\\s\/\.test\(/.test(urlSource);
    const hasProtoRelReject =
      urlSource.includes('startsWith("//")') &&
      (urlSource.includes('startsWith("/\\\\")') ||
        urlSource.includes("(?![/\\\\])"));
    const hasUrlConstructor = urlSource.includes("new URL(");
    const hasRuntimeImport =
      /\bimport\s+(?!type\b)[\s\S]*?\bfrom\s*["']/.test(urlSource) ||
      /\bimport\s*["']/.test(urlSource) ||
      /\bexport\s+(?!type\b)[\s\S]*?\bfrom\s*["']/.test(urlSource);
    if (!hasUrlExports) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] markdown-url.ts must export sanitizeMarkdownUrl() and sanitizeMarkdownImageUrl().",
      );
    }
    if (
      !hasControlCharCheck ||
      !hasWhitespaceReject ||
      !hasProtoRelReject ||
      !hasUrlConstructor
    ) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] markdown-url.ts must reject ASCII control characters (\\u0000-\\u001F/\\u007F/\\uE000/\\uE001) and internal whitespace, block protocol-relative // and /\\ paths, and validate absolute URLs via new URL().",
      );
    }
    if (hasRuntimeImport) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] markdown-url.ts must remain zero-dependency with no imports.",
      );
    }
  }

  const editorPath = path.join(
    REPO_ROOT,
    "packages/web/src/lib/markdown-editor.ts",
  );
  if (!existsSync(editorPath)) {
    violations.push(
      "[editor-markdown-and-memory-hygiene] Missing packages/web/src/lib/markdown-editor.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(editorPath, "utf8"));
    const hasReexports =
      /\bexport\s*\{[^}]*\bsanitizeMarkdownUrl\b[^}]*\}\s*from\s*["']\.\/markdown-url["']/.test(
        source,
      ) &&
      /\bexport\s*\{[^}]*\bsanitizeMarkdownImageUrl\b[^}]*\}\s*from\s*["']\.\/markdown-url["']/.test(
        source,
      ) &&
      !/\bexport\s+type\s*\{[^}]*\bsanitizeMarkdown(?:Image)?Url\b/.test(
        source,
      ) &&
      !/\btype\s+sanitizeMarkdown(?:Image)?Url\b/.test(source);
    const inlineBody = extractMethodBody(
      source,
      /function\s+renderInline\s*\([^)]*\)\s*:\s*string\s*\{/,
    );
    const hasImageWire =
      inlineBody !== null &&
      /!\\?\[[\s\S]*?sanitizeMarkdownImageUrl\([\s\S]*?escapeHtml\(safe\)/.test(
        inlineBody,
      );
    const hasLinkWire =
      inlineBody !== null &&
      /sanitizeMarkdownUrl\([\s\S]*?escapeHtml\(safe\)/.test(inlineBody);
    if (!hasReexports) {
      violations.push(
        '[editor-markdown-and-memory-hygiene] markdown-editor.ts must re-export sanitizeMarkdownUrl and sanitizeMarkdownImageUrl from "./markdown-url".',
      );
    }
    if (!hasImageWire || !hasLinkWire) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] renderInline() in markdown-editor.ts must wire image syntax through sanitizeMarkdownImageUrl(), link syntax through sanitizeMarkdownUrl(), and escape output via escapeHtml().",
      );
    }
  }

  const useMemoryPath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-memory.ts",
  );
  if (!existsSync(useMemoryPath)) {
    violations.push(
      "[editor-markdown-and-memory-hygiene] Missing packages/web/src/hooks/use-memory.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(useMemoryPath, "utf8"));
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef",
      "busyRef.current = true",
      "busyRef.current = false",
      "translateError(",
    ]) {
      if (!source.includes(token)) {
        violations.push(
          `[editor-markdown-and-memory-hygiene] use-memory.ts must include ${token}.`,
        );
      }
    }
    if (/\berrorMessage\s*\(/.test(source)) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] use-memory.ts must use translateError() instead of raw errorMessage().",
      );
    }
    const loadBody = extractMethodBody(
      source,
      /const\s+load\s*=\s*useCallback\(\s*async\s*\(\s*\)\s*=>\s*\{/,
    );
    if (
      !loadBody ||
      !loadBody.includes("++loadSeqRef.current") ||
      !/(?:!==|===)\s*loadSeqRef\.current/.test(loadBody)
    ) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] load() in use-memory.ts must increment ++loadSeqRef.current and compare against loadSeqRef.current before committing state.",
      );
    }
    if (
      !/import\s*\{[^}]*\buseMemoryImportExport\b[^}]*\}\s*from\s*["']\.\/use-memory-import-export["']/.test(
        source,
      ) ||
      !/\buseMemoryImportExport\s*\(/.test(source)
    ) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] use-memory.ts must import and compose useMemoryImportExport from ./use-memory-import-export.",
      );
    }
  }

  const useMemoryImportExportPath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-memory-import-export.ts",
  );
  if (!existsSync(useMemoryImportExportPath)) {
    violations.push(
      "[editor-markdown-and-memory-hygiene] Missing packages/web/src/hooks/use-memory-import-export.ts.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(useMemoryImportExportPath, "utf8"),
    );
    if (/\berrorMessage\s*\(/.test(source)) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] use-memory-import-export.ts must use formatError (backed by translateError()) instead of raw errorMessage().",
      );
    }
    if (!source.includes("mountedRef.current")) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] use-memory-import-export.ts must guard async updates with mountedRef.current.",
      );
    }
    const importFileBody = extractMethodBody(
      source,
      /const\s+handleImportFile\s*=\s*useCallback\(\s*async\s*\([^)]*\)\s*=>\s*\{/,
    );
    if (
      !importFileBody ||
      !/busyRef\.current\s*=\s*true[\s\S]*?await\s+file\.text\(\)/.test(
        importFileBody,
      ) ||
      !importFileBody.includes("busyRef.current = false")
    ) {
      violations.push(
        "[editor-markdown-and-memory-hygiene] handleImportFile() in use-memory-import-export.ts must acquire busyRef synchronously before awaiting file.text() and release busyRef in finally.",
      );
    }
  }

  const memoryViewPath = path.join(
    REPO_ROOT,
    "packages/web/src/components/views/memory-view.tsx",
  );
  if (!existsSync(memoryViewPath)) {
    violations.push(
      "[editor-markdown-and-memory-hygiene] Missing packages/web/src/components/views/memory-view.tsx.",
    );
  } else {
    const rawMemoryView = readFileSync(memoryViewPath, "utf8");
    const sf = ts.createSourceFile(
      "memory-view.tsx",
      rawMemoryView,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const hasAttrText = (el, name, expected) => {
      for (const prop of el.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || prop.name.getText(sf) !== name) continue;
        if (!prop.initializer) continue;
        const initText = prop.initializer.getText(sf);
        if (initText === expected || initText.includes(expected)) return true;
      }
      return false;
    };
    const subtreeHasTag = (node, tagName) => {
      let found = false;
      const walk = (cur) => {
        if (found) return;
        if (
          (ts.isJsxOpeningElement(cur) || ts.isJsxSelfClosingElement(cur)) &&
          cur.tagName.getText(sf) === tagName
        ) {
          found = true;
          return;
        }
        ts.forEachChild(cur, walk);
      };
      walk(node);
      return found;
    };

    let hasLoadingSkeleton = false;
    let hasExportBusy = false;
    let hasRefreshBusy = false;
    let hasHiddenBrain = false;

    const visitMemoryView = (node) => {
      if (
        ts.isJsxElement(node) &&
        hasAttrText(node.openingElement, "data-testid", '"memory-loading"') &&
        hasAttrText(node.openingElement, "aria-busy", '"true"') &&
        subtreeHasTag(node, "Skeleton")
      ) {
        hasLoadingSkeleton = true;
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        if (
          tag === "Button" &&
          hasAttrText(node, "data-testid", '"memory-export"') &&
          hasAttrText(node, "aria-busy", "{busy}")
        ) {
          hasExportBusy = true;
        }
        if (
          tag === "Button" &&
          hasAttrText(node, "aria-label", "Refresh memories") &&
          hasAttrText(node, "aria-busy", "{busy}")
        ) {
          hasRefreshBusy = true;
        }
        if (tag === "Brain" && hasAttrText(node, "aria-hidden", '"true"')) {
          hasHiddenBrain = true;
        }
      }
      ts.forEachChild(node, visitMemoryView);
    };
    visitMemoryView(sf);

    if (!hasLoadingSkeleton) {
      violations.push(
        '[editor-markdown-and-memory-hygiene] memory-view.tsx must render <Skeleton /> inside a container with data-testid="memory-loading" and aria-busy="true".',
      );
    }
    if (!hasExportBusy || !hasRefreshBusy) {
      violations.push(
        '[editor-markdown-and-memory-hygiene] memory-view.tsx must set aria-busy={busy} on both memory-export and the Refresh memories <Button>.',
      );
    }
    if (!hasHiddenBrain) {
      violations.push(
        '[editor-markdown-and-memory-hygiene] memory-view.tsx must mark the decorative <Brain /> icon aria-hidden="true".',
      );
    }
  }
}

// 4a-ter-duodevicies. Data Controls export Feed URL sanitization and post-reset
// Routine schedule refresh (principle-encode-lessons-in-structure).
{
  const dataControlsBuildersPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/data-controls/export-builders.ts",
  );
  if (!existsSync(dataControlsBuildersPath)) {
    violations.push(
      "[data-controls-export-and-reset] Missing packages/control-plane/src/data-controls/export-builders.ts.",
    );
  } else {
    const builderSource = stripSourceComments(
      readFileSync(dataControlsBuildersPath, "utf8"),
    );
    const hasSafeFeedUrlImport =
      /\bimport\s*\{[^}]*\bnormalizeSafeFeedUrl\b[^}]*\}\s*from\s*["']@muse\/shared["']/.test(
        builderSource,
      ) &&
      !/\bimport\s+type\s*\{[^}]*\bnormalizeSafeFeedUrl\b[^}]*\}\s*from\s*["']@muse\/shared["']/.test(
        builderSource,
      ) &&
      !/\btype\s+normalizeSafeFeedUrl\b/.test(builderSource);
    if (!hasSafeFeedUrlImport) {
      violations.push(
        '[data-controls-export-and-reset] packages/control-plane/src/data-controls/export-builders.ts must import normalizeSafeFeedUrl from "@muse/shared".',
      );
    }

    const exportFeedBody = extractMethodBody(
      builderSource,
      /export\s+function\s+exportFeed\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    if (
      !exportFeedBody ||
      !/\burl\s*:\s*normalizeSafeFeedUrl\(\s*row\.url\s*\)/.test(
        exportFeedBody,
      )
    ) {
      violations.push(
        "[data-controls-export-and-reset] exportFeed() in packages/control-plane/src/data-controls/export-builders.ts must sanitize row.url via normalizeSafeFeedUrl(row.url).",
      );
    }
  }

  const dataControlsServicePath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/data-controls/service.ts",
  );
  if (!existsSync(dataControlsServicePath)) {
    violations.push(
      "[data-controls-export-and-reset] Missing packages/control-plane/src/data-controls/service.ts.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(dataControlsServicePath, "utf8"),
    );
    const hasExportFeedImport =
      /\bimport\s*\{[^}]*\bexportFeed\b[^}]*\}\s*from\s*["']\.\/export-builders\.js["']/.test(
        source,
      ) &&
      !/\bimport\s+type\s*\{[^}]*\bexportFeed\b[^}]*\}\s*from\s*["']\.\/export-builders\.js["']/.test(
        source,
      ) &&
      !/\btype\s+exportFeed\b/.test(source);
    if (!hasExportFeedImport) {
      violations.push(
        '[data-controls-export-and-reset] packages/control-plane/src/data-controls/service.ts must import exportFeed from "./export-builders.js".',
      );
    }

    const buildExportBody = extractMethodBody(
      source,
      /async\s+buildExport\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    if (
      !buildExportBody ||
      !/\bfeed\s*:\s*exportFeed\(\s*this\.db\s*\)/.test(buildExportBody)
    ) {
      violations.push(
        "[data-controls-export-and-reset] DataControlsService.buildExport() in packages/control-plane/src/data-controls/service.ts must compose feed: exportFeed(this.db).",
      );
    }

    const resetAllBody = extractMethodBody(
      source,
      /async\s+resetAll\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    const txRe = /this\.db\.transaction\s*\(\s*\([^)]*\)\s*=>\s*\{/;
    const txMatch = resetAllBody ? txRe.exec(resetAllBody) : null;
    const txBody = txMatch ? extractMethodBody(resetAllBody, txRe) : "";
    const txEnd =
      txMatch && txBody
        ? txMatch.index + txMatch[0].length - 1 + txBody.length
        : -1;
    const afterTx = txEnd >= 0 ? resetAllBody.slice(txEnd) : "";
    const deletesRoutinesInTx = /\.delete\(\s*routines\s*\)/.test(txBody);
    const reschedulesInsideTx = /\bthis\.routines\.rescheduleAll\s*\(/.test(
      txBody,
    );
    const reschedulesAfterTx =
      /\bthis\.routines\.rescheduleAll\s*\(\s*\)/.test(afterTx);

    if (
      !resetAllBody ||
      !txBody ||
      !deletesRoutinesInTx ||
      reschedulesInsideTx ||
      !reschedulesAfterTx
    ) {
      violations.push(
        "[data-controls-export-and-reset] DataControlsService.resetAll() in packages/control-plane/src/data-controls/service.ts must invoke this.routines.rescheduleAll() after deleting routines inside this.db.transaction(...).",
      );
    }
  }
}

// 4a-ter-undevicies. htmlToMarkdown inert DOMParser & sanitization,
// DocumentEditableSurface onPaste XSS defense, and useNotificationWebhooks
// localized mutation errors (principle-encode-lessons-in-structure).
{
  const htmlToMdPath = path.join(
    REPO_ROOT,
    "packages/web/src/lib/html-to-markdown.ts",
  );
  if (!existsSync(htmlToMdPath)) {
    violations.push(
      "[html-to-markdown-and-paste-security] Missing packages/web/src/lib/html-to-markdown.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(htmlToMdPath, "utf8"));
    const usesDomParser =
      /\bnew\s+DOMParser\s*\(\s*\)/.test(source) &&
      /\.parseFromString\([\s\S]*?["']text\/html["']\)/.test(source);
    if (!usesDomParser) {
      violations.push(
        '[html-to-markdown-and-paste-security] html-to-markdown.ts must parse HTML inertly via new DOMParser().parseFromString(..., "text/html").',
      );
    }
    if (
      /document\.createElement\(\s*["']div["']\s*\)/.test(source) ||
      /\bcontainer\.innerHTML\s*=/.test(source)
    ) {
      violations.push(
        "[html-to-markdown-and-paste-security] html-to-markdown.ts must not attach untrusted HTML to a live document.createElement('div') container via innerHTML.",
      );
    }
    const droppedTagsMatch = source.match(
      /const\s+DROPPED_TAGS\s*=\s*new\s+Set\(\s*\[([\s\S]*?)\]\s*\)/,
    );
    const requiredDroppedTags = [
      "script",
      "style",
      "noscript",
      "iframe",
      "object",
      "embed",
      "svg",
      "template",
    ];
    const droppedSetBody = droppedTagsMatch?.[1] ?? "";
    const missingDropped = requiredDroppedTags.filter(
      (tag) => !new RegExp(`["']${tag}["']`).test(droppedSetBody),
    );
    const inlineBody = extractMethodBody(
      source,
      /function\s+inlineMarkdown\s*\([^)]*\)\s*:\s*string\s*\{/,
    );
    const blockBody = extractMethodBody(
      source,
      /function\s+blockMarkdown\s*\([^)]*\)\s*:\s*string\s*\{/,
    );
    if (
      missingDropped.length > 0 ||
      !inlineBody?.includes("DROPPED_TAGS.has(") ||
      !blockBody?.includes("DROPPED_TAGS.has(")
    ) {
      violations.push(
        `[html-to-markdown-and-paste-security] html-to-markdown.ts must drop ${requiredDroppedTags.join("/")} elements in both inlineMarkdown and blockMarkdown (missing: ${missingDropped.join(", ") || "guard check"}).`,
      );
    }
    const importsUrlSanitizers =
      /\bimport\s*\{[^}]*\bsanitizeMarkdownImageUrl\b[^}]*\}\s*from\s*["']\.\/markdown-url["']/.test(
        source,
      ) &&
      /\bimport\s*\{[^}]*\bsanitizeMarkdownUrl\b[^}]*\}\s*from\s*["']\.\/markdown-url["']/.test(
        source,
      ) &&
      !/\bimport\s+type\s*\{[^}]*\bsanitizeMarkdown(?:Image)?Url\b/.test(
        source,
      ) &&
      !/\btype\s+sanitizeMarkdown(?:Image)?Url\b/.test(source);
    if (
      !importsUrlSanitizers ||
      !inlineBody?.includes("sanitizeMarkdownImageUrl(") ||
      !inlineBody?.includes("sanitizeMarkdownUrl(")
    ) {
      violations.push(
        '[html-to-markdown-and-paste-security] html-to-markdown.ts must import and invoke sanitizeMarkdownImageUrl() and sanitizeMarkdownUrl() from "./markdown-url" inside inlineMarkdown().',
      );
    }
  }

  const surfacePath = path.join(
    REPO_ROOT,
    "packages/web/src/components/common/document-editable-surface.tsx",
  );
  if (!existsSync(surfacePath)) {
    violations.push(
      "[html-to-markdown-and-paste-security] Missing packages/web/src/components/common/document-editable-surface.tsx.",
    );
  } else {
    const source = stripSourceComments(readFileSync(surfacePath, "utf8"));
    const pasteBody = extractMethodBody(
      source,
      /const\s+handlePaste\s*=\s*\([^)]*\)\s*=>\s*\{/,
    );
    const dropBody = extractMethodBody(
      source,
      /const\s+handleDrop\s*=\s*\([^)]*\)\s*=>\s*\{/,
    );
    const transferBody = extractMethodBody(
      source,
      /const\s+insertTransferredData\s*=\s*\([\s\S]*?\)\s*(?::\s*[\w<>| ]+\s*)?=>\s*\{/,
    );
    const combinedSanitizeBody = `${pasteBody ?? ""}\n${transferBody ?? ""}`;
    const importsSanitizers =
      /\bimport\s*\{[^}]*\bhtmlToMarkdown\b[^}]*\}\s*from\s*["']\.\.\/\.\.\/lib\/markdown-editor["']/.test(
        source,
      ) &&
      /\bimport\s*\{[^}]*\bmarkdownToHtml\b[^}]*\}\s*from\s*["']\.\.\/\.\.\/lib\/markdown-editor["']/.test(
        source,
      ) &&
      !/\bimport\s+type\s*\{[^}]*\b(?:htmlToMarkdown|markdownToHtml)\b/.test(
        source,
      );
    if (
      !source.includes("onPaste={handlePaste}") ||
      !source.includes("onDrop={handleDrop}") ||
      !pasteBody ||
      !dropBody ||
      !pasteBody.includes("event.preventDefault()") ||
      !dropBody.includes("event.preventDefault()") ||
      !importsSanitizers ||
      !combinedSanitizeBody.includes("htmlToMarkdown(") ||
      !combinedSanitizeBody.includes("markdownToHtml(")
    ) {
      violations.push(
        "[html-to-markdown-and-paste-security] document-editable-surface.tsx must bind onPaste and onDrop with event.preventDefault() and sanitize transferred HTML through htmlToMarkdown() and markdownToHtml().",
      );
    }
    if (
      /\bdocument\.execCommand\s*\(/.test(source) ||
      /\.innerHTML\s*=/.test(source) ||
      /\binsertAdjacentHTML\b/.test(source)
    ) {
      violations.push(
        "[html-to-markdown-and-paste-security] document-editable-surface.tsx must not use document.execCommand, .innerHTML =, or insertAdjacentHTML.",
      );
    }
  }

  const webhooksHookPath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-notification-webhooks.ts",
  );
  if (!existsSync(webhooksHookPath)) {
    violations.push(
      "[html-to-markdown-and-paste-security] Missing packages/web/src/hooks/use-notification-webhooks.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(webhooksHookPath, "utf8"));
    const importsTranslateError =
      /\bimport\s*\{[^}]*\btranslateError\b[^}]*\}\s*from\s*["']\.\.\/lib\/i18n["']/.test(
        source,
      ) &&
      !/\bimport\s+type\s*\{[^}]*\btranslateError\b/.test(source);
    const runMutationBody = extractMethodBody(
      source,
      /const\s+runMutation\s*=\s*useCallback\(\s*async\s*\((?:[^()]|\([^)]*\))*\)\s*=>\s*\{/,
    );
    if (
      !importsTranslateError ||
      !runMutationBody ||
      !runMutationBody.includes("translateError(errorMessage(") ||
      /\btext\s*:\s*errorMessage\s*\(/.test(source)
    ) {
      violations.push(
        "[html-to-markdown-and-paste-security] use-notification-webhooks.ts must wrap errorMessage() in translateError() inside runMutation().",
      );
    }
  }
}

// 4a-ter-vicies. Sentinel proxy audit sanitization, safe body-limit abort,
// no-store proxy responses, and AttachmentService upload rollback / atomic link
// (principle-encode-lessons-in-structure).
{
  const proxyHeadersPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/sentinel/proxy-headers.ts",
  );
  const proxyAuditHelperPath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/sentinel/proxy-audit-sanitize.ts",
  );
  if (!existsSync(proxyHeadersPath)) {
    violations.push(
      "[proxy-audit-and-attachment-atomicity] Missing packages/control-plane/src/sentinel/proxy-headers.ts.",
    );
  } else {
    const proxyHeadersSource = stripSourceComments(
      readFileSync(proxyHeadersPath, "utf8"),
    );
    const delegatesToAuditHelper =
      /\bexport\s*\{[^}]*\bsanitizeHeadersForAudit\b[^}]*\}\s*from\s*["']\.\/proxy-audit-sanitize\.js["']/.test(
        proxyHeadersSource,
      ) &&
      /\bexport\s*\{[^}]*\bsanitizeUrlForAudit\b[^}]*\}\s*from\s*["']\.\/proxy-audit-sanitize\.js["']/.test(
        proxyHeadersSource,
      ) &&
      /\bexport\s*\{[^}]*\bbuildAuditParams\b[^}]*\}\s*from\s*["']\.\/proxy-audit-sanitize\.js["']/.test(
        proxyHeadersSource,
      );
    const auditSource =
      delegatesToAuditHelper && existsSync(proxyAuditHelperPath)
        ? stripSourceComments(readFileSync(proxyAuditHelperPath, "utf8"))
        : proxyHeadersSource;
    const auditLabel =
      delegatesToAuditHelper && existsSync(proxyAuditHelperPath)
        ? "proxy-audit-sanitize.ts"
        : "proxy-headers.ts";

    const requiredSensitiveHeaders = [
      "authorization",
      "proxy-authorization",
      "cookie",
      "set-cookie",
      "x-api-key",
      "api-key",
      "x-auth-token",
      "x-csrf-token",
      "x-xsrf-token",
      "x-session-token",
      "x-access-token",
      "x-muse-session",
      "x-webhook-secret",
    ];
    const missingHeaders = requiredSensitiveHeaders.filter(
      (name) => !new RegExp(`["']${name}["']`).test(auditSource),
    );
    const hasHeaderPattern =
      /SENSITIVE_HEADER_PATTERN\s*=\s*\/\^\(\?:x-\)\?\(\?:api\|auth\|access\|refresh\|session\|csrf\|xsrf\|secret\|private\|webhook\)/.test(
        auditSource,
      );
    const hasLowerNormalization = /\.toLowerCase\(\)/.test(auditSource);
    const sanitizeHeadersBody = extractMethodBody(
      auditSource,
      /export\s+function\s+sanitizeHeadersForAudit\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    const hasLegacyBypass = /SENSITIVE_HEADERS\.has\(\s*key\s*\)\s*&&\s*!hadToken/.test(
      auditSource,
    );
    if (
      missingHeaders.length > 0 ||
      !hasHeaderPattern ||
      !hasLowerNormalization ||
      hasLegacyBypass ||
      !sanitizeHeadersBody ||
      !(
        sanitizeHeadersBody.includes("[stand-in-token] [redacted]") ||
        auditSource.includes('"[stand-in-token] [redacted]"')
      )
    ) {
      violations.push(
        `[proxy-audit-and-attachment-atomicity] ${auditLabel} must case-insensitively match all required sensitive headers and pattern, avoid the mixed-token bypass, and collapse mixed sensitive headers to "[stand-in-token] [redacted]" (missing: ${missingHeaders.join(", ") || "guard check"}).`,
      );
    }

    const sanitizeUrlBody = extractMethodBody(
      auditSource,
      /export\s+function\s+sanitizeUrlForAudit\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    if (
      !sanitizeUrlBody ||
      !/\bnew\s+URL\s*\(/.test(sanitizeUrlBody) ||
      !/\.username\s*=\s*["']["']/.test(sanitizeUrlBody) ||
      !/\.password\s*=\s*["']["']/.test(sanitizeUrlBody) ||
      !(
        sanitizeUrlBody.includes("encodeURIComponent(") ||
        auditSource.includes("encodeURIComponent(")
      ) ||
      !/catch\s*\{[\s\S]*?return\s+(?:REDACTED_PLACEHOLDER|["']\[redacted\]["'])/.test(
        sanitizeUrlBody,
      ) ||
      /\breturn\s+url\s*;/.test(sanitizeUrlBody)
    ) {
      violations.push(
        "[proxy-audit-and-attachment-atomicity] sanitizeUrlForAudit() must strip URL username/password via new URL(), handle encodeURIComponent() Stand-in Tokens, and fail closed on invalid URLs.",
      );
    }

    const buildAuditBody = extractMethodBody(
      auditSource,
      /export\s+function\s+buildAuditParams\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    const sanitizeBodyFn = extractMethodBody(
      auditSource,
      /export\s+function\s+sanitizeBodyForAudit\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    const bodyTruncatesAfterSanitize = Boolean(
      buildAuditBody &&
        ((buildAuditBody.includes("sanitizeBodyForAudit(") &&
          sanitizeBodyFn &&
          sanitizeBodyFn.includes("replaceStandInSubstrings(") &&
          sanitizeBodyFn.includes("truncateAuditValue(")) ||
          (buildAuditBody.includes("replaceStandInSubstrings(") &&
            buildAuditBody.indexOf("replaceStandInSubstrings(") <
              buildAuditBody.indexOf(".slice(0, 512)"))),
    );
    if (
      !buildAuditBody ||
      !buildAuditBody.includes("sanitizeUrlForAudit(") ||
      !buildAuditBody.includes("sanitizeHeadersForAudit(") ||
      !bodyTruncatesAfterSanitize
    ) {
      violations.push(
        "[proxy-audit-and-attachment-atomicity] buildAuditParams() must sanitize url via sanitizeUrlForAudit(), headers via sanitizeHeadersForAudit(), and replace Stand-in Tokens in body before 512-char truncation.",
      );
    }

    const proxyWireHelperPath = path.join(
      REPO_ROOT,
      "packages/control-plane/src/sentinel/proxy-http-wire.ts",
    );
    const delegatesToWireHelper =
      /\bexport\s*\{[^}]*\breadRequestBody\b[^}]*\}\s*from\s*["']\.\/proxy-http-wire\.js["']/.test(
        proxyHeadersSource,
      ) &&
      /\bexport\s*\{[^}]*\bsendJsonResponse\b[^}]*\}\s*from\s*["']\.\/proxy-http-wire\.js["']/.test(
        proxyHeadersSource,
      ) &&
      /\bexport\s*\{[^}]*\bsendRawSocketResponse\b[^}]*\}\s*from\s*["']\.\/proxy-http-wire\.js["']/.test(
        proxyHeadersSource,
      );
    const wireSource =
      delegatesToWireHelper && existsSync(proxyWireHelperPath)
        ? stripSourceComments(readFileSync(proxyWireHelperPath, "utf8"))
        : proxyHeadersSource;
    const wireLabel =
      delegatesToWireHelper && existsSync(proxyWireHelperPath)
        ? "proxy-http-wire.ts"
        : "proxy-headers.ts";

    const readBodyFn = extractMethodBody(
      wireSource,
      /export\s+function\s+readRequestBody\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    if (
      !readBodyFn ||
      !/\.off\(\s*["']data["']/.test(readBodyFn) ||
      !/\.off\(\s*["']end["']/.test(readBodyFn) ||
      !/\.off\(\s*["']error["']/.test(readBodyFn) ||
      !/chunks\.length\s*=\s*0/.test(readBodyFn) ||
      !/\.resume\(\)/.test(readBodyFn)
    ) {
      violations.push(
        `[proxy-audit-and-attachment-atomicity] readRequestBody() in ${wireLabel} must detach data/end/error listeners, clear buffered chunks (chunks.length = 0), and call resume() on limit overshoot.`,
      );
    }

    const sendJsonFn = extractMethodBody(
      wireSource,
      /export\s+function\s+sendJsonResponse\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    if (
      !sendJsonFn ||
      !/setHeader\(\s*["']cache-control["']\s*,\s*["']no-store["']\s*\)/i.test(
        sendJsonFn,
      )
    ) {
      violations.push(
        `[proxy-audit-and-attachment-atomicity] sendJsonResponse() in ${wireLabel} must set Cache-Control: no-store.`,
      );
    }

    const sendRawFn = extractMethodBody(
      wireSource,
      /export\s+function\s+sendRawSocketResponse\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    if (!sendRawFn || !/Cache-Control:\s*no-store/i.test(sendRawFn)) {
      violations.push(
        `[proxy-audit-and-attachment-atomicity] sendRawSocketResponse() in ${wireLabel} must emit Cache-Control: no-store.`,
      );
    }
  }

  const attachmentServicePath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/chat/attachment-service.ts",
  );
  if (!existsSync(attachmentServicePath)) {
    violations.push(
      "[proxy-audit-and-attachment-atomicity] Missing packages/control-plane/src/chat/attachment-service.ts.",
    );
  } else {
    const source = stripSourceComments(
      readFileSync(attachmentServicePath, "utf8"),
    );
    const importsAndIsNull =
      /\bimport\s*\{[^}]*\band\b[^}]*\}\s*from\s*["']drizzle-orm["']/.test(
        source,
      ) &&
      /\bimport\s*\{[^}]*\bisNull\b[^}]*\}\s*from\s*["']drizzle-orm["']/.test(
        source,
      );
    const uploadBody = extractMethodBody(
      source,
      /async\s+upload\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    const uploadTryBody = uploadBody
      ? extractMethodBody(uploadBody, /\btry\s*\{/)
      : "";
    const uploadCatchBody = uploadBody
      ? extractMethodBody(uploadBody, /\bcatch\s*\([^)]*\)\s*\{/)
      : "";
    if (
      !uploadBody ||
      !uploadTryBody ||
      !uploadTryBody.includes("this.db") ||
      !uploadTryBody.includes(".insert(attachments)") ||
      !uploadCatchBody ||
      !uploadCatchBody.includes("this.sandbox.deleteFile") ||
      !uploadCatchBody.includes("workspacePath") ||
      !/\bthrow\s+error\b/.test(uploadCatchBody)
    ) {
      violations.push(
        "[proxy-audit-and-attachment-atomicity] AttachmentService.upload() must wrap DB insertion in try/catch, clean up workspacePath via this.sandbox.deleteFile on failure, and rethrow the original error.",
      );
    }

    const linkBody = extractMethodBody(
      source,
      /linkToMessage\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    if (
      !importsAndIsNull ||
      !linkBody ||
      !/new\s+Set\(\s*attachmentIds\s*\)/.test(linkBody) ||
      !/\.where\(\s*and\([\s\S]*inArray\(\s*attachments\.id\s*,[\s\S]*isNull\(\s*attachments\.messageId\s*\)/.test(
        linkBody,
      )
    ) {
      violations.push(
        "[proxy-audit-and-attachment-atomicity] AttachmentService.linkToMessage() must deduplicate attachmentIds via new Set(attachmentIds) and guard the update with and(inArray(attachments.id, ...), isNull(attachments.messageId)).",
      );
    }
  }
}

// 4a-ter-unvicies. useUsage concurrency/unmount guards, UsageBudgetCard
// Skeleton/EmptyState/visible-notice UX, and FeedService atomic settings &
// GLOSSARY Routine copy (principle-encode-lessons-in-structure).
{
  const useUsagePath = path.join(
    REPO_ROOT,
    "packages/web/src/hooks/use-usage.ts",
  );
  if (!existsSync(useUsagePath)) {
    violations.push(
      "[usage-hook-and-budget-card-hygiene] Missing packages/web/src/hooks/use-usage.ts.",
    );
  } else {
    const source = stripSourceComments(readFileSync(useUsagePath, "utf8"));
    for (const token of [
      "mountedRef.current = true",
      "mountedRef.current = false",
      "loadSeqRef.current += 1",
      "busyRef.current = true",
      "busyRef.current = false",
      "translateError(",
    ]) {
      if (!source.includes(token)) {
        violations.push(
          `[usage-hook-and-budget-card-hygiene] use-usage.ts must include ${token}.`,
        );
      }
    }

    const loadBody = extractMethodBody(
      source,
      /const\s+load\s*=\s*useCallback\(\s*async\s*\(\s*\)(?:\s*:\s*[^=]+)?\s*=>\s*\{/,
    );
    if (
      !loadBody ||
      !loadBody.includes("++loadSeqRef.current") ||
      !loadBody.includes("mountedRef.current") ||
      !/(?:!==|===)\s*loadSeqRef\.current/.test(loadBody) ||
      !/\breturn\s+true\b/.test(loadBody) ||
      !/\breturn\s+false\b/.test(loadBody)
    ) {
      violations.push(
        "[usage-hook-and-budget-card-hygiene] load() in use-usage.ts must increment ++loadSeqRef.current, guard state updates with mountedRef.current and loadSeqRef.current, and return Promise<boolean>.",
      );
    }

    const saveBody = extractMethodBody(
      source,
      /const\s+handleSaveBudgets\s*=\s*useCallback\(\s*async\s*\([^)]*\)(?:\s*:\s*[^=]+)?\s*=>\s*\{/,
    );
    const hasBusyEntryGuard = Boolean(
      saveBody && /if\s*\(\s*!draft\s*\|\|\s*busyRef\.current\s*\)\s*return/.test(saveBody),
    );
    const busyBeforeAwait = Boolean(
      saveBody &&
        saveBody.includes("busyRef.current = true") &&
        saveBody.includes("await api.updateUsageBudgets(") &&
        saveBody.indexOf("busyRef.current = true") <
          saveBody.indexOf("await api.updateUsageBudgets("),
    );
    const finallyBody = saveBody ? extractMethodBody(saveBody, /\bfinally\s*\{/) : "";
    const guardedSuccessNotice = Boolean(
      saveBody &&
        /const\s+(\w+)\s*=\s*await\s+load\(\)/.test(saveBody) &&
        (() => {
          const match = /const\s+(\w+)\s*=\s*await\s+load\(\)/.exec(saveBody);
          if (!match) return false;
          const varName = match[1];
          return new RegExp(
            `if\\s*\\(\\s*(?:${varName}\\s*&&\\s*mountedRef\\.current|mountedRef\\.current\\s*&&\\s*${varName})\\s*\\)\\s*\\{[\\s\\S]*?Budget thresholds saved\\.`,
          ).test(saveBody);
        })(),
    );
    if (
      !saveBody ||
      !hasBusyEntryGuard ||
      !busyBeforeAwait ||
      !finallyBody.includes("busyRef.current = false") ||
      !guardedSuccessNotice
    ) {
      violations.push(
        '[usage-hook-and-budget-card-hygiene] handleSaveBudgets() in use-usage.ts must guard synchronously with busyRef, lock before await api.updateUsageBudgets(), release busyRef in finally, and emit "Budget thresholds saved." only when reload succeeds while mounted.',
      );
    }
  }

  const usageBudgetCardPath = path.join(
    REPO_ROOT,
    "packages/web/src/components/settings/usage-budget-card.tsx",
  );
  if (!existsSync(usageBudgetCardPath)) {
    violations.push(
      "[usage-hook-and-budget-card-hygiene] Missing packages/web/src/components/settings/usage-budget-card.tsx.",
    );
  } else {
    const rawCard = readFileSync(usageBudgetCardPath, "utf8");
    const sf = ts.createSourceFile(
      "usage-budget-card.tsx",
      rawCard,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const hasAttrText = (el, name, expected) => {
      for (const prop of el.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || prop.name.getText(sf) !== name) continue;
        if (!prop.initializer) continue;
        const initText = prop.initializer.getText(sf);
        if (initText === expected || initText.includes(expected)) return true;
      }
      return false;
    };
    const subtreeHasTag = (node, tagName) => {
      let found = false;
      const walk = (cur) => {
        if (found) return;
        if (
          (ts.isJsxOpeningElement(cur) || ts.isJsxSelfClosingElement(cur)) &&
          cur.tagName.getText(sf) === tagName
        ) {
          found = true;
          return;
        }
        ts.forEachChild(cur, walk);
      };
      walk(node);
      return found;
    };
    const conditionMentionsLoadingOrOverview = (expr) => {
      let mentions = false;
      const walk = (cur) => {
        if (mentions) return;
        if (ts.isIdentifier(cur) && (cur.text === "loading" || cur.text === "overview")) {
          mentions = true;
          return;
        }
        ts.forEachChild(cur, walk);
      };
      walk(expr);
      return mentions;
    };

    let hasLoadingSkeleton = false;
    let hasUnavailableEmptyState = false;
    let hasOuterUsageNotice = false;

    const visitCard = (node) => {
      if (
        ts.isJsxElement(node) &&
        hasAttrText(node.openingElement, "data-testid", '"usage-budget-loading"') &&
        hasAttrText(node.openingElement, "role", '"status"') &&
        hasAttrText(node.openingElement, "aria-busy", '"true"') &&
        subtreeHasTag(node, "Skeleton")
      ) {
        hasLoadingSkeleton = true;
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        if (
          tag === "EmptyState" &&
          hasAttrText(node, "testId", '"usage-budget-unavailable"')
        ) {
          hasUnavailableEmptyState = true;
        }
        if (
          tag === "AlertBanner" &&
          hasAttrText(node, "testId", '"usage-notice"')
        ) {
          let blockedByLoadingOrOverview = false;
          let cur = node.parent;
          while (cur) {
            if (ts.isConditionalExpression(cur)) {
              if (conditionMentionsLoadingOrOverview(cur.condition)) {
                blockedByLoadingOrOverview = true;
                break;
              }
            } else if (
              ts.isBinaryExpression(cur) &&
              cur.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
            ) {
              if (conditionMentionsLoadingOrOverview(cur.left)) {
                blockedByLoadingOrOverview = true;
                break;
              }
            }
            cur = cur.parent;
          }
          if (!blockedByLoadingOrOverview) {
            hasOuterUsageNotice = true;
          }
        }
      }
      ts.forEachChild(node, visitCard);
    };
    visitCard(sf);

    if (!hasLoadingSkeleton) {
      violations.push(
        '[usage-hook-and-budget-card-hygiene] usage-budget-card.tsx must render <Skeleton /> inside a container with data-testid="usage-budget-loading", role="status", and aria-busy="true".',
      );
    }
    if (!hasUnavailableEmptyState) {
      violations.push(
        '[usage-hook-and-budget-card-hygiene] usage-budget-card.tsx must render <EmptyState testId="usage-budget-unavailable" ... /> when !loading && !overview.',
      );
    }
    if (!hasOuterUsageNotice) {
      violations.push(
        '[usage-hook-and-budget-card-hygiene] usage-budget-card.tsx must render <AlertBanner testId="usage-notice"> outside the loading/overview guard so load-failure notices stay visible.',
      );
    }
  }

  const feedServicePath = path.join(
    REPO_ROOT,
    "packages/control-plane/src/feed/service.ts",
  );
  if (!existsSync(feedServicePath)) {
    violations.push(
      "[usage-hook-and-budget-card-hygiene] Missing packages/control-plane/src/feed/service.ts.",
    );
  } else {
    const feedServiceSource = stripSourceComments(
      readFileSync(feedServicePath, "utf8"),
    );
    const updateSettingsBody = extractMethodBody(
      feedServiceSource,
      /updateSettings\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{/,
    );
    if (
      !updateSettingsBody ||
      !updateSettingsBody.includes(".insert(feedSettings)") ||
      !updateSettingsBody.includes(".onConflictDoUpdate(") ||
      /\bexisting\b/.test(updateSettingsBody) ||
      /\.select\s*\(/.test(updateSettingsBody)
    ) {
      violations.push(
        "[usage-hook-and-budget-card-hygiene] FeedService.updateSettings() must use atomic .insert(feedSettings)...onConflictDoUpdate() without select-then-branch logic.",
      );
    }

    const feedDir = path.join(REPO_ROOT, "packages/control-plane/src/feed");
    const feedFiles = walkFiles(feedDir, (p) => p.endsWith(".ts")).sort();
    let hasCanonicalRoutineCopy = false;
    for (const file of feedFiles) {
      const content = stripSourceComments(readFileSync(file, "utf8"));
      if (content.includes("例程")) {
        violations.push(
          `[usage-hook-and-budget-card-hygiene] ${rel(file)} must not use forbidden term "例程"; use GLOSSARY.md canonical "常规任务".`,
        );
      }
      if (content.includes("常规任务")) {
        hasCanonicalRoutineCopy = true;
      }
    }
    if (!hasCanonicalRoutineCopy) {
      violations.push(
        '[usage-hook-and-budget-card-hygiene] packages/control-plane/src/feed must emit canonical GLOSSARY.md term "常规任务" in Routine provenance copy.',
      );
    }
  }
}

// 4a-ter-unvicies-bis. Message context menu and /status card hygiene:
// Radix dropdown + IconButton + rounded-[20px], allowStatusCard gating default
// false, lib-level URL sanitizer import with zero component imports, and
// dual-endpoint DOM selection containment (principle-encode-lessons-in-structure).
function escapeGuardRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseGuardSource(source, fileName) {
  const scriptKind = fileName.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS;
  return ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );
}

function collectRuntimeImportBindings(sf, moduleSpecifier) {
  const bindings = [];
  for (const stmt of sf.statements) {
    if (
      !ts.isImportDeclaration(stmt) ||
      !ts.isStringLiteral(stmt.moduleSpecifier) ||
      stmt.moduleSpecifier.text !== moduleSpecifier
    ) {
      continue;
    }
    const clause = stmt.importClause;
    if (!clause || clause.isTypeOnly) continue;
    if (clause.name) {
      bindings.push({ imported: "default", local: clause.name.text });
    }
    const named = clause.namedBindings;
    if (named && ts.isNamespaceImport(named)) {
      bindings.push({ imported: "*", local: named.name.text });
    } else if (named && ts.isNamedImports(named)) {
      for (const element of named.elements) {
        if (element.isTypeOnly) continue;
        bindings.push({
          imported: element.propertyName
            ? element.propertyName.text
            : element.name.text,
          local: element.name.text,
        });
      }
    }
  }
  return bindings;
}

function collectGuardModuleSpecifiers(sf) {
  const specs = [];
  for (const stmt of sf.statements) {
    if (
      (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      specs.push(stmt.moduleSpecifier.text);
    }
  }
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specs.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return specs;
}

function scanMessageContextMenuHygiene(source) {
  const issues = [];
  const clean = stripSourceComments(source);
  const sf = parseGuardSource(source, "message-context-menu.tsx");

  const dropdownBindings = collectRuntimeImportBindings(
    sf,
    "@radix-ui/react-dropdown-menu",
  );
  if (dropdownBindings.length === 0) {
    issues.push(
      'must import runtime primitives from "@radix-ui/react-dropdown-menu"',
    );
  } else {
    const usesDropdownPrimitive = dropdownBindings.some(({ local }) =>
      new RegExp(
        `(?:\\b${escapeGuardRegex(local)}\\s*\\.|<${escapeGuardRegex(local)}\\b)`,
      ).test(clean),
    );
    if (!usesDropdownPrimitive) {
      issues.push(
        "must compose @radix-ui/react-dropdown-menu primitives",
      );
    }
  }

  const iconBindings = collectRuntimeImportBindings(
    sf,
    "../ui/icon-button",
  ).filter((binding) => binding.imported === "IconButton");
  const composesIconButton =
    iconBindings.length > 0 &&
    iconBindings.some(({ local }) =>
      new RegExp(`<${escapeGuardRegex(local)}\\b`).test(clean),
    );
  if (!composesIconButton) {
    issues.push('must compose IconButton from "../ui/icon-button"');
  }

  if (
    !clean.includes("rounded-[20px]") ||
    /\brounded-20\b/.test(clean)
  ) {
    issues.push(
      "must use valid rounded-[20px] class instead of undefined rounded-20",
    );
  }

  return issues;
}

function conditionPositivelyGatesAllowStatusCard(expr) {
  const node = expr;
  if (ts.isParenthesizedExpression(node)) {
    return conditionPositivelyGatesAllowStatusCard(node.expression);
  }
  if (ts.isIdentifier(node)) {
    return node.text === "allowStatusCard";
  }
  if (ts.isPrefixUnaryExpression(node)) {
    return false;
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) {
      return (
        conditionPositivelyGatesAllowStatusCard(node.left) ||
        conditionPositivelyGatesAllowStatusCard(node.right)
      );
    }
    if (operator === ts.SyntaxKind.BarBarToken) {
      return (
        conditionPositivelyGatesAllowStatusCard(node.left) &&
        conditionPositivelyGatesAllowStatusCard(node.right)
      );
    }
  }
  return false;
}

function scanRichCardsStatusGating(source) {
  const issues = [];
  const sf = parseGuardSource(source, "rich-cards.tsx");
  let targetFn = null;
  const findTargetFn = (node) => {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name?.text === "RichMessageContent"
    ) {
      targetFn = node;
    }
    ts.forEachChild(node, findTargetFn);
  };
  findTargetFn(sf);
  if (!targetFn) {
    return ["must define RichMessageContent()"];
  }

  let defaultsAllowStatusCardFalse = false;
  for (const param of targetFn.parameters ?? []) {
    if (ts.isIdentifier(param.name) && param.name.text === "allowStatusCard") {
      defaultsAllowStatusCardFalse = Boolean(
        param.initializer &&
          param.initializer.kind === ts.SyntaxKind.FalseKeyword,
      );
    } else if (ts.isObjectBindingPattern(param.name)) {
      for (const element of param.name.elements) {
        if (
          !ts.isIdentifier(element.name) ||
          element.name.text !== "allowStatusCard"
        ) {
          continue;
        }
        defaultsAllowStatusCardFalse = Boolean(
          element.initializer &&
            element.initializer.kind === ts.SyntaxKind.FalseKeyword,
        );
      }
    }
  }
  if (!defaultsAllowStatusCardFalse) {
    issues.push(
      "must default allowStatusCard = false in RichMessageContent()",
    );
  }

  let sawStatusCall = false;
  let hasUngatedStatusCall = false;
  const visit = (node, inAllowStatusCardGuard) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "parseSlashStatusMessage"
    ) {
      sawStatusCall = true;
      if (!inAllowStatusCardGuard) hasUngatedStatusCall = true;
    }
    if (ts.isIfStatement(node)) {
      visit(node.expression, inAllowStatusCardGuard);
      const thenGuarded =
        inAllowStatusCardGuard ||
        conditionPositivelyGatesAllowStatusCard(node.expression);
      visit(node.thenStatement, thenGuarded);
      if (node.elseStatement) {
        visit(node.elseStatement, inAllowStatusCardGuard);
      }
      return;
    }
    ts.forEachChild(node, (child) => visit(child, inAllowStatusCardGuard));
  };
  if (targetFn.body) visit(targetFn.body, false);
  if (!sawStatusCall || hasUngatedStatusCall) {
    issues.push("must gate parseSlashStatusMessage() behind allowStatusCard");
  }

  return issues;
}

function scanMessageSourcesHygiene(source) {
  const issues = [];
  const clean = stripSourceComments(source);
  const sf = parseGuardSource(source, "message-sources.ts");
  const sanitizerBindings = collectRuntimeImportBindings(
    sf,
    "./markdown-url",
  ).filter(
    (binding) =>
      binding.imported === "sanitizeMarkdownUrl" ||
      binding.imported === "sanitizeMarkdownImageUrl",
  );
  const invokesSanitizer = sanitizerBindings.some(({ local }) =>
    new RegExp(`\\b${escapeGuardRegex(local)}\\s*\\(`).test(clean),
  );
  if (sanitizerBindings.length === 0 || !invokesSanitizer) {
    issues.push(
      'must import and invoke URL sanitization from "./markdown-url"',
    );
  }
  const forbiddenComponentImports = collectGuardModuleSpecifiers(sf).filter(
    (spec) => spec === "../components" || spec.startsWith("../components/"),
  );
  if (forbiddenComponentImports.length > 0) {
    issues.push('must never import from "../components/"');
  }
  return issues;
}

function scanDomSelectionHygiene(source) {
  const clean = stripSourceComments(source);
  const readsBothEndpoints =
    /\.anchorNode\b/.test(clean) && /\.focusNode\b/.test(clean);
  const checksAnchor = /container\.contains\(\s*anchor\s*\)/.test(clean);
  const checksFocus = /container\.contains\(\s*focus\s*\)/.test(clean);
  const positiveConjunction =
    /container\.contains\(\s*anchor\s*\)\s*&&\s*container\.contains\(\s*focus\s*\)/.test(
      clean,
    ) ||
    /container\.contains\(\s*focus\s*\)\s*&&\s*container\.contains\(\s*anchor\s*\)/.test(
      clean,
    );
  const negatedDisjunction =
    /!container\.contains\(\s*anchor\s*\)\s*\|\|\s*!container\.contains\(\s*focus\s*\)/.test(
      clean,
    ) ||
    /!container\.contains\(\s*focus\s*\)\s*\|\|\s*!container\.contains\(\s*anchor\s*\)/.test(
      clean,
    );
  if (
    !readsBothEndpoints ||
    !checksAnchor ||
    !checksFocus ||
    !(positiveConjunction || negatedDisjunction)
  ) {
    return [
      "must check both anchor and focus containment inside container (container.contains(anchor) && container.contains(focus))",
    ];
  }
  return [];
}

function scanMessageContextAndStatusHygiene(sources) {
  return [
    ...scanMessageContextMenuHygiene(sources.messageContextMenu ?? "").map(
      (reason) => `message-context-menu.tsx ${reason}`,
    ),
    ...scanRichCardsStatusGating(sources.richCards ?? "").map(
      (reason) => `rich-cards.tsx ${reason}`,
    ),
    ...scanMessageSourcesHygiene(sources.messageSources ?? "").map(
      (reason) => `message-sources.ts ${reason}`,
    ),
    ...scanDomSelectionHygiene(sources.domSelection ?? "").map(
      (reason) => `dom-selection.ts ${reason}`,
    ),
  ];
}

{
  const validMessageContextMenu = `import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { IconButton } from "../ui/icon-button";
export function MessageContextMenu() {
  return (
    <DropdownMenu.Root open>
      <DropdownMenu.Content className="rounded-[20px]">
        <IconButton icon={Plus} label="More" />
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}
`;
  const validRichCards = `export function RichMessageContent({ content, allowStatusCard = false }: { content: string; allowStatusCard?: boolean }) {
  if (allowStatusCard) {
    const statusCard = parseSlashStatusMessage(content);
    if (statusCard) return <SlashStatusCard status={statusCard} />;
  }
  return null;
}
`;
  const validMessageSources = `import { sanitizeMarkdownUrl } from "./markdown-url";
export function normalize(raw: string) {
  return sanitizeMarkdownUrl(raw);
}
`;
  const validDomSelection = `export function selectedTextWithin(container: HTMLElement | null): string {
  if (!container) return "";
  const selection = window.getSelection();
  if (!selection) return "";
  const anchor = selection.anchorNode;
  const focus = selection.focusNode;
  if (!anchor || !focus || !container.contains(anchor) || !container.contains(focus)) {
    return "";
  }
  return selection.toString().trim();
}
`;
  const validSources = {
    messageContextMenu: validMessageContextMenu,
    richCards: validRichCards,
    messageSources: validMessageSources,
    domSelection: validDomSelection,
  };
  const fixtures = [
    {
      name: "accepts compliant message context menu, status card, source sanitizer, and selection guards",
      sources: validSources,
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "catches missing Radix dropdown import",
      sources: {
        ...validSources,
        messageContextMenu: validMessageContextMenu.replace(
          'import * as DropdownMenu from "@radix-ui/react-dropdown-menu";',
          "",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["@radix-ui/react-dropdown-menu"],
    },
    {
      name: "catches type-only Radix dropdown import",
      sources: {
        ...validSources,
        messageContextMenu: validMessageContextMenu.replace(
          'import * as DropdownMenu from "@radix-ui/react-dropdown-menu";',
          'import type * as DropdownMenu from "@radix-ui/react-dropdown-menu";',
        ),
      },
      expectCount: 1,
      expectSubstrings: ["@radix-ui/react-dropdown-menu"],
    },
    {
      name: "catches missing IconButton composition",
      sources: {
        ...validSources,
        messageContextMenu: validMessageContextMenu.replace(
          'import { IconButton } from "../ui/icon-button";',
          "",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["IconButton"],
    },
    {
      name: "catches undefined rounded-20 class",
      sources: {
        ...validSources,
        messageContextMenu: validMessageContextMenu.replace(
          'className="rounded-[20px]"',
          'className="rounded-20"',
        ),
      },
      expectCount: 1,
      expectSubstrings: ["rounded-[20px]"],
    },
    {
      name: "catches RichMessageContent allowStatusCard default not false",
      sources: {
        ...validSources,
        richCards: validRichCards.replace(
          "allowStatusCard = false",
          "allowStatusCard",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["allowStatusCard = false"],
    },
    {
      name: "catches ungated parseSlashStatusMessage call",
      sources: {
        ...validSources,
        richCards: `export function RichMessageContent({ content, allowStatusCard = false }: { content: string; allowStatusCard?: boolean }) {
  const statusCard = parseSlashStatusMessage(content);
  return statusCard ? <SlashStatusCard status={statusCard} /> : null;
}
`,
      },
      expectCount: 1,
      expectSubstrings: ["gate parseSlashStatusMessage()"],
    },
    {
      name: "catches inverted allowStatusCard guard",
      sources: {
        ...validSources,
        richCards: `export function RichMessageContent({ content, allowStatusCard = false }: { content: string; allowStatusCard?: boolean }) {
  if (!allowStatusCard) {
    const statusCard = parseSlashStatusMessage(content);
    if (statusCard) return <SlashStatusCard status={statusCard} />;
  }
  return null;
}
`,
      },
      expectCount: 1,
      expectSubstrings: ["gate parseSlashStatusMessage()"],
    },
    {
      name: "catches missing markdown-url sanitizer import",
      sources: {
        ...validSources,
        messageSources: `export function normalize(raw: string) {
  return sanitizeMarkdownUrl(raw);
}
`,
      },
      expectCount: 1,
      expectSubstrings: ["./markdown-url"],
    },
    {
      name: "catches type-only markdown-url sanitizer import",
      sources: {
        ...validSources,
        messageSources: `import type { sanitizeMarkdownUrl } from "./markdown-url";
export function normalize(raw: string) {
  return sanitizeMarkdownUrl(raw);
}
`,
      },
      expectCount: 1,
      expectSubstrings: ["./markdown-url"],
    },
    {
      name: "catches message-sources importing from components",
      sources: {
        ...validSources,
        messageSources: `${validMessageSources}import { Unsafe } from "../components/ui/unsafe";
export const leaked = Unsafe;
`,
      },
      expectCount: 1,
      expectSubstrings: ["../components/"],
    },
    {
      name: "catches dom-selection checking only anchor containment",
      sources: {
        ...validSources,
        domSelection: validDomSelection.replace(
          "!container.contains(anchor) || !container.contains(focus)",
          "!container.contains(anchor)",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["container.contains(anchor) && container.contains(focus)"],
    },
    {
      name: "catches dom-selection joining containment checks with positive OR",
      sources: {
        ...validSources,
        domSelection: validDomSelection.replace(
          "if (!anchor || !focus || !container.contains(anchor) || !container.contains(focus)) {",
          "if (!anchor || !focus || (container.contains(anchor) || container.contains(focus))) {",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["container.contains(anchor) && container.contains(focus)"],
    },
  ];
  for (const fixture of fixtures) {
    const found = scanMessageContextAndStatusHygiene(fixture.sources);
    const missingSub = fixture.expectSubstrings.find(
      (sub) => !found.some((issue) => issue.includes(sub)),
    );
    if (found.length !== fixture.expectCount || missingSub) {
      violations.push(
        `[message-context-and-status-hygiene] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) (missing=${missingSub ?? "none"}) but found ${found.length}: ${JSON.stringify(found)}.`,
      );
    }
  }

  const guardTargets = [
    [
      "messageContextMenu",
      "packages/web/src/components/common/message-context-menu.tsx",
    ],
    ["richCards", "packages/web/src/components/rich-cards.tsx"],
    ["messageSources", "packages/web/src/lib/message-sources.ts"],
    ["domSelection", "packages/web/src/lib/dom-selection.ts"],
  ];
  const liveSources = {};
  for (const [key, fileRel] of guardTargets) {
    const full = path.join(REPO_ROOT, fileRel);
    if (!existsSync(full)) {
      violations.push(
        `[message-context-and-status-hygiene] Missing ${fileRel}.`,
      );
      continue;
    }
    liveSources[key] = readFileSync(full, "utf8");
  }
  for (const issue of scanMessageContextAndStatusHygiene(liveSources)) {
    violations.push(`[message-context-and-status-hygiene] ${issue}`);
  }
}

// 4a-quater-bis. Shared SQL tokenizer single source: SqlToken/tokenizeSql live
// only in db/sql-guard-helpers.ts, and space-db*/muse-db* consume that helper
// instead of forking lexers (principle-encode-lessons-in-structure).
function scanSqlGuardSingleTokenizer(sources) {
  const issues = [];
  const helperRel = "packages/control-plane/src/db/sql-guard-helpers.ts";
  const helperSource = sources[helperRel];
  if (typeof helperSource !== "string") {
    issues.push(`missing ${helperRel}`);
  } else {
    const sf = parseGuardSource(helperSource, "sql-guard-helpers.ts");
    const hasExportModifier = (node) =>
      Boolean(
        node.modifiers?.some(
          (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
        ),
      );
    let definesSqlToken = false;
    let definesTokenizeSql = false;
    for (const stmt of sf.statements) {
      if (
        (ts.isTypeAliasDeclaration(stmt) ||
          ts.isInterfaceDeclaration(stmt)) &&
        stmt.name.text === "SqlToken" &&
        hasExportModifier(stmt)
      ) {
        definesSqlToken = true;
      }
      if (
        ts.isFunctionDeclaration(stmt) &&
        stmt.name?.text === "tokenizeSql" &&
        hasExportModifier(stmt)
      ) {
        definesTokenizeSql = true;
      }
    }
    if (!definesSqlToken) {
      issues.push(
        `${helperRel} must export the shared SqlToken type definition`,
      );
    }
    if (!definesTokenizeSql) {
      issues.push(`${helperRel} must export tokenizeSql()`);
    }
  }

  for (const [fileRel, source] of Object.entries(sources)) {
    if (
      fileRel === helperRel ||
      !fileRel.startsWith("packages/control-plane/src/") ||
      !/\.(ts|tsx)$/.test(fileRel) ||
      /\.d\.ts$/.test(fileRel) ||
      /\.(?:test|spec)\.(ts|tsx)$/.test(fileRel) ||
      fileRel.includes("/test/")
    ) {
      continue;
    }
    const sf = parseGuardSource(source, fileRel);
    let redefinesSqlToken = false;
    let redefinesTokenizer = false;
    const visit = (node) => {
      if (
        (ts.isTypeAliasDeclaration(node) ||
          ts.isInterfaceDeclaration(node)) &&
        node.name.text === "SqlToken"
      ) {
        redefinesSqlToken = true;
      }
      if (
        (ts.isFunctionDeclaration(node) && node.name?.text === "tokenizeSql") ||
        (ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === "tokenizeSql")
      ) {
        redefinesTokenizer = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    if (redefinesSqlToken) {
      issues.push(
        `${fileRel} redefines SqlToken instead of importing it from "../db/sql-guard-helpers.js"`,
      );
    }
    if (redefinesTokenizer) {
      issues.push(
        `${fileRel} redefines tokenizeSql instead of importing it from "../db/sql-guard-helpers.js"`,
      );
    }
  }

  const sqlGuardHelperSpecifier = "../db/sql-guard-helpers.js";
  for (const entryRel of [
    "packages/control-plane/src/artifacts/space-db.ts",
    "packages/control-plane/src/agent/muse-db-tool.ts",
  ]) {
    const entrySource = sources[entryRel];
    if (typeof entrySource !== "string") {
      issues.push(`missing ${entryRel}`);
      continue;
    }
    const clean = stripSourceComments(entrySource);
    const sf = parseGuardSource(entrySource, entryRel);
    const tokenizerBindings = collectRuntimeImportBindings(
      sf,
      sqlGuardHelperSpecifier,
    ).filter((binding) => binding.imported === "tokenizeSql");
    if (tokenizerBindings.length === 0) {
      issues.push(
        `${entryRel} must import runtime tokenizeSql from "${sqlGuardHelperSpecifier}"`,
      );
      continue;
    }
    const invokesTokenizer = tokenizerBindings.some(({ local }) =>
      new RegExp(`\\b${escapeGuardRegex(local)}\\s*\\(`).test(clean),
    );
    if (!invokesTokenizer) {
      issues.push(
        `${entryRel} must invoke shared tokenizeSql from "${sqlGuardHelperSpecifier}"`,
      );
    }
  }

  const domains = [
    [
      "space-db",
      /^packages\/control-plane\/src\/artifacts\/space-db[^/]*\.tsx?$/,
    ],
    [
      "muse-db",
      /^packages\/control-plane\/src\/agent\/muse-db[^/]*\.tsx?$/,
    ],
  ];
  for (const [label, pattern] of domains) {
    const domainFiles = Object.keys(sources).filter(
      (fileRel) =>
        pattern.test(fileRel) &&
        !/\.(?:test|spec)\.(ts|tsx)$/.test(fileRel),
    );
    if (domainFiles.length === 0) {
      issues.push(`missing ${label} domain files`);
      continue;
    }
    const domainImportsHelper = domainFiles.some((fileRel) => {
      const sf = parseGuardSource(sources[fileRel], fileRel);
      return collectGuardModuleSpecifiers(sf).includes(
        sqlGuardHelperSpecifier,
      );
    });
    if (!domainImportsHelper) {
      issues.push(
        `${label} domain must import from "${sqlGuardHelperSpecifier}"`,
      );
    }
  }

  return issues;
}

{
  const sqlGuardHelperRel =
    "packages/control-plane/src/db/sql-guard-helpers.ts";
  const spaceDbEntryRel =
    "packages/control-plane/src/artifacts/space-db.ts";
  const museDbEntryRel =
    "packages/control-plane/src/agent/muse-db-tool.ts";

  const validSqlGuardHelper = `export type SqlToken =
  | { kind: "word"; value: string }
  | { kind: "punct"; value: string };
export function tokenizeSql(sql: string): SqlToken[] {
  return [{ kind: "word", value: sql }];
}
`;
  const validSpaceDb = `import { splitSqlStatements, tokenizeSql } from "../db/sql-guard-helpers.js";
export function validateSpaceSql(raw: string) {
  const tokens = tokenizeSql(raw);
  return splitSqlStatements(tokens);
}
`;
  const validSpaceGuard = `import type { SqlToken } from "../db/sql-guard-helpers.js";
export function firstToken(tokens: readonly SqlToken[]) {
  return tokens[0];
}
`;
  const validMuseTool = `import { tokenizeSql } from "../db/sql-guard-helpers.js";
export function scanMuseSql(sql: string) {
  return tokenizeSql(sql);
}
`;
  const validMuseGuard = `import { tokenizeSql, type SqlToken } from "../db/sql-guard-helpers.js";
export function validateMuseSql(sql: string): SqlToken[] {
  return tokenizeSql(sql);
}
`;
  const validSources = {
    [sqlGuardHelperRel]: validSqlGuardHelper,
    [spaceDbEntryRel]: validSpaceDb,
    "packages/control-plane/src/artifacts/space-db-sql-guard.ts":
      validSpaceGuard,
    [museDbEntryRel]: validMuseTool,
    "packages/control-plane/src/agent/muse-db-guard.ts": validMuseGuard,
    "packages/control-plane/src/artifacts/unrelated.ts":
      '// Do not define type SqlToken here.\nexport const note = "type SqlToken is shared";\n',
  };

  const sqlGuardFixtures = [
    {
      name: "accepts a single shared SqlToken/tokenizeSql helper consumed by both domains",
      sources: validSources,
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "catches missing sql-guard-helpers.ts",
      sources: Object.fromEntries(
        Object.entries(validSources).filter(
          ([fileRel]) => fileRel !== sqlGuardHelperRel,
        ),
      ),
      expectCount: 1,
      expectSubstrings: [sqlGuardHelperRel],
    },
    {
      name: "catches helper missing exported SqlToken type",
      sources: {
        ...validSources,
        [sqlGuardHelperRel]: validSqlGuardHelper.replace(
          "export type SqlToken",
          "type SqlToken",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["must export the shared SqlToken type"],
    },
    {
      name: "catches helper missing exported tokenizeSql",
      sources: {
        ...validSources,
        [sqlGuardHelperRel]: validSqlGuardHelper.replace(
          "export function tokenizeSql",
          "function tokenizeSql",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["must export tokenizeSql()"],
    },
    {
      name: "catches duplicate SqlToken definition in another control-plane module",
      sources: {
        ...validSources,
        "packages/control-plane/src/artifacts/other.ts":
          "export type SqlToken = { kind: string };\n",
      },
      expectCount: 1,
      expectSubstrings: ["other.ts redefines SqlToken"],
    },
    {
      name: "catches local interface SqlToken in space-db domain",
      sources: {
        ...validSources,
        "packages/control-plane/src/artifacts/space-db-sql-guard.ts": `import type { SqlToken } from "../db/sql-guard-helpers.js";
interface SqlToken { kind: string }
export function firstToken(tokens: readonly SqlToken[]) {
  return tokens[0];
}
`,
      },
      expectCount: 1,
      expectSubstrings: ["space-db-sql-guard.ts redefines SqlToken"],
    },
    {
      name: "catches local type SqlToken in muse-db domain",
      sources: {
        ...validSources,
        [museDbEntryRel]: `${validMuseTool}type SqlToken = { kind: string };\n`,
      },
      expectCount: 1,
      expectSubstrings: ["muse-db-tool.ts redefines SqlToken"],
    },
    {
      name: "catches duplicate tokenizeSql function declaration",
      sources: {
        ...validSources,
        "packages/control-plane/src/db/duplicate-lexer.ts":
          "export function tokenizeSql(sql: string) { return []; }\n",
      },
      expectCount: 1,
      expectSubstrings: ["duplicate-lexer.ts redefines tokenizeSql"],
    },
    {
      name: "catches duplicate tokenizeSql variable lexer",
      sources: {
        ...validSources,
        "packages/control-plane/src/db/duplicate-lexer.ts":
          "const tokenizeSql = (sql: string) => [];\n",
      },
      expectCount: 1,
      expectSubstrings: ["duplicate-lexer.ts redefines tokenizeSql"],
    },
    {
      name: "catches space-db.ts missing tokenizeSql import from sql-guard-helpers",
      sources: {
        ...validSources,
        [spaceDbEntryRel]: validSpaceDb.replace(
          'import { splitSqlStatements, tokenizeSql } from "../db/sql-guard-helpers.js";\n',
          "",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["space-db.ts must import runtime tokenizeSql"],
    },
    {
      name: "catches space-db.ts type-only tokenizeSql import",
      sources: {
        ...validSources,
        [spaceDbEntryRel]: validSpaceDb.replace(
          'import { splitSqlStatements, tokenizeSql } from "../db/sql-guard-helpers.js";',
          'import { splitSqlStatements } from "../db/sql-guard-helpers.js";\nimport type { tokenizeSql } from "../db/sql-guard-helpers.js";',
        ),
      },
      expectCount: 1,
      expectSubstrings: ["space-db.ts must import runtime tokenizeSql"],
    },
    {
      name: "catches space-db.ts importing tokenizeSql without invoking it",
      sources: {
        ...validSources,
        [spaceDbEntryRel]: validSpaceDb.replace(
          "const tokens = tokenizeSql(raw);",
          "const tokens = [];",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["space-db.ts must invoke shared tokenizeSql"],
    },
    {
      name: "catches muse-db-tool.ts missing tokenizeSql import from sql-guard-helpers",
      sources: {
        ...validSources,
        [museDbEntryRel]: validMuseTool.replace(
          'import { tokenizeSql } from "../db/sql-guard-helpers.js";\n',
          "",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["muse-db-tool.ts must import runtime tokenizeSql"],
    },
    {
      name: "catches muse-db-tool.ts type-only tokenizeSql import",
      sources: {
        ...validSources,
        [museDbEntryRel]: validMuseTool.replace(
          'import { tokenizeSql } from "../db/sql-guard-helpers.js";',
          'import type { tokenizeSql } from "../db/sql-guard-helpers.js";',
        ),
      },
      expectCount: 1,
      expectSubstrings: ["muse-db-tool.ts must import runtime tokenizeSql"],
    },
  ];

  for (const fixture of sqlGuardFixtures) {
    const found = scanSqlGuardSingleTokenizer(fixture.sources);
    const missingSub = fixture.expectSubstrings.find(
      (sub) => !found.some((issue) => issue.includes(sub)),
    );
    if (found.length !== fixture.expectCount || missingSub) {
      violations.push(
        `[sql-guard-single-tokenizer] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) (missing=${missingSub ?? "none"}) but found ${found.length}: ${JSON.stringify(found)}.`,
      );
    }
  }

  const liveSources = {};
  const controlPlaneSrcDir = path.join(
    REPO_ROOT,
    "packages/control-plane/src",
  );
  for (const file of walkFiles(controlPlaneSrcDir, (p) =>
    /\.(ts|tsx)$/.test(p),
  )) {
    liveSources[rel(file)] = readFileSync(file, "utf8");
  }
  for (const issue of scanSqlGuardSingleTokenizer(liveSources)) {
    violations.push(`[sql-guard-single-tokenizer] ${issue}`);
  }
}

// 4a-quater-ter. Space state protocol isolation: use-space-state.ts delegates
// state canonicalization/serialization/queueing to lib/space-state-protocol.ts,
// the protocol module stays React/components-free, and
// space-action-bootstrap.ts composes hardened sandbox/RPC fragments without
// regressing --disable-proto=throw or prototype-isolation guards
// (principle-encode-lessons-in-structure).
function scanSpaceStateProtocolIsolation(sources) {
  const issues = [];
  const hookRel = "packages/web/src/hooks/use-space-state.ts";
  const protocolRel = "packages/web/src/lib/space-state-protocol.ts";
  const bootstrapRel =
    "packages/control-plane/src/artifacts/space-action-bootstrap.ts";
  const sandboxRel =
    "packages/control-plane/src/artifacts/space-action-bootstrap-sandbox.ts";
  const rpcRel =
    "packages/control-plane/src/artifacts/space-action-bootstrap-rpc.ts";
  const processRel =
    "packages/control-plane/src/artifacts/space-action-process.ts";

  const requiredProtocolExports = [
    "canonicalizeSpaceState",
    "serializeSpaceState",
    "enqueueSpaceMessage",
  ];
  const requiredHookHelpers = [
    "serializeSpaceState",
    "enqueueSpaceMessage",
    "parseSpaceIframeMessage",
    "planSpaceRealtimeEvent",
  ];
  const hasExportModifier = (node) =>
    Boolean(
      node.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      ),
    );
  const collectTopLevelExports = (sf) => {
    const names = new Set();
    for (const stmt of sf.statements) {
      if (
        ts.isFunctionDeclaration(stmt) &&
        stmt.name &&
        hasExportModifier(stmt)
      ) {
        names.add(stmt.name.text);
      }
      if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) names.add(decl.name.text);
        }
      }
    }
    return names;
  };
  const collectDeclaredNames = (sf) => {
    const names = new Set();
    const visit = (node) => {
      if (ts.isFunctionDeclaration(node) && node.name) {
        names.add(node.name.text);
      }
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
        names.add(node.name.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return names;
  };

  const protocolSource = sources[protocolRel];
  let protocolExports = new Set();
  if (typeof protocolSource !== "string") {
    issues.push(`missing ${protocolRel}`);
  } else {
    const sf = parseGuardSource(protocolSource, "space-state-protocol.ts");
    protocolExports = collectTopLevelExports(sf);
    for (const required of requiredProtocolExports) {
      if (!protocolExports.has(required)) {
        issues.push(`${protocolRel} must export ${required}()`);
      }
    }
    const specifiers = new Set(collectGuardModuleSpecifiers(sf));
    const visitImportTypes = (node) => {
      if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        specifiers.add(node.argument.literal.text);
      }
      ts.forEachChild(node, visitImportTypes);
    };
    visitImportTypes(sf);
    for (const specifier of specifiers) {
      if (/^(?:react|react-dom)(?:\/|$)/.test(specifier)) {
        issues.push(
          `${protocolRel} must stay React-free (found import "${specifier}")`,
        );
      }
      if (/(?:^|\/)components(?:\/|$)/.test(specifier)) {
        issues.push(
          `${protocolRel} must stay a pure lib module with zero components imports (found "${specifier}")`,
        );
      }
    }
  }

  const hookSource = sources[hookRel];
  if (typeof hookSource !== "string") {
    issues.push(`missing ${hookRel}`);
  } else {
    const hookSf = parseGuardSource(hookSource, "use-space-state.ts");
    const hookClean = stripSourceComments(hookSource);
    const bindings = collectRuntimeImportBindings(
      hookSf,
      "../lib/space-state-protocol",
    );
    const importedNames = new Set(bindings.map((binding) => binding.imported));
    const missing = requiredHookHelpers.filter(
      (name) => !importedNames.has(name),
    );
    if (missing.length > 0) {
      issues.push(
        `${hookRel} must import runtime ${missing.join(", ")} from "../lib/space-state-protocol"`,
      );
    }
    for (const name of requiredHookHelpers) {
      const binding = bindings.find((entry) => entry.imported === name);
      if (!binding) continue;
      if (
        !new RegExp(`\\b${escapeGuardRegex(binding.local)}\\s*\\(`).test(
          hookClean,
        )
      ) {
        issues.push(
          `${hookRel} must invoke ${name}() from "../lib/space-state-protocol"`,
        );
      }
    }
    const declaredNames = collectDeclaredNames(hookSf);
    for (const name of protocolExports) {
      if (declaredNames.has(name)) {
        issues.push(
          `${hookRel} must delegate ${name}() to "../lib/space-state-protocol" instead of duplicating it inline`,
        );
      }
    }
    if (/\bJSON\.stringify\s*\(/.test(hookClean)) {
      issues.push(
        `${hookRel} must delegate state serialization to serializeSpaceState() instead of inline JSON.stringify()`,
      );
    }
    if (/Object\.keys\s*\([^)]*\)\.sort\s*\(/.test(hookClean)) {
      issues.push(
        `${hookRel} must delegate state canonicalization to "../lib/space-state-protocol" instead of inline sorted Object.keys()`,
      );
    }
    if (
      /\.push\s*\([^)]*\)[\s\S]{0,120}\.length\s*>\s*\d+[\s\S]{0,120}\.shift\s*\(/.test(
        hookClean,
      ) ||
      /\bMAX_QUEUED_MESSAGES\b/.test(hookClean)
    ) {
      issues.push(
        `${hookRel} must delegate bounded queueing to enqueueSpaceMessage() instead of inline queue trimming`,
      );
    }
  }

  const bootstrapSource = sources[bootstrapRel];
  if (typeof bootstrapSource !== "string") {
    issues.push(`missing ${bootstrapRel}`);
  } else {
    const sf = parseGuardSource(bootstrapSource, "space-action-bootstrap.ts");
    const sandboxBindings = collectRuntimeImportBindings(
      sf,
      "./space-action-bootstrap-sandbox.js",
    ).filter((binding) => binding.imported === "SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT");
    const rpcBindings = collectRuntimeImportBindings(
      sf,
      "./space-action-bootstrap-rpc.js",
    ).filter((binding) => binding.imported === "SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT");
    if (sandboxBindings.length === 0 || rpcBindings.length === 0) {
      const missingFragments = [];
      if (sandboxBindings.length === 0) {
        missingFragments.push(
          "SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT from ./space-action-bootstrap-sandbox.js",
        );
      }
      if (rpcBindings.length === 0) {
        missingFragments.push(
          "SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT from ./space-action-bootstrap-rpc.js",
        );
      }
      issues.push(
        `${bootstrapRel} must import runtime ${missingFragments.join(" and ")}`,
      );
    } else {
      const expectedSandbox = sandboxBindings[0].local;
      const expectedRpc = rpcBindings[0].local;
      let assemblyFound = false;
      for (const stmt of sf.statements) {
        if (!ts.isVariableStatement(stmt) || !hasExportModifier(stmt)) {
          continue;
        }
        for (const decl of stmt.declarationList.declarations) {
          if (
            !ts.isIdentifier(decl.name) ||
            decl.name.text !== "SPACE_ACTION_BOOTSTRAP_SCRIPT"
          ) {
            continue;
          }
          const init = decl.initializer;
          if (init && ts.isTemplateExpression(init)) {
            const names = init.templateSpans.map((span) =>
              ts.isIdentifier(span.expression) ? span.expression.text : null,
            );
            if (
              names.length === 2 &&
              names[0] === expectedSandbox &&
              names[1] === expectedRpc
            ) {
              assemblyFound = true;
            }
          }
        }
      }
      if (!assemblyFound) {
        issues.push(
          `${bootstrapRel} must compose exported SPACE_ACTION_BOOTSTRAP_SCRIPT from the sandbox then RPC fragment template expressions`,
        );
      }
    }
  }

  const sandboxSource = sources[sandboxRel];
  if (typeof sandboxSource !== "string") {
    issues.push(`missing ${sandboxRel}`);
  } else {
    const clean = stripSourceComments(sandboxSource);
    for (const marker of [
      "neutralizeProtoMethods",
      "objectFreeze(Module)",
      "Module.registerHooks",
      "Module._load",
    ]) {
      if (!clean.includes(marker)) {
        issues.push(
          `${sandboxRel} must retain prototype-isolation guard ${marker}`,
        );
      }
    }
  }

  const rpcSource = sources[rpcRel];
  if (typeof rpcSource !== "string") {
    issues.push(`missing ${rpcRel}`);
  } else {
    const clean = stripSourceComments(rpcSource);
    for (const marker of ["sendFrame", "callRpc", "compileAction"]) {
      if (!clean.includes(marker)) {
        issues.push(`${rpcRel} must retain hardened RPC bridge marker ${marker}`);
      }
    }
  }

  const processSource = sources[processRel];
  if (typeof processSource !== "string") {
    issues.push(`missing ${processRel}`);
  } else {
    const clean = stripSourceComments(processSource);
    if (!/["']--disable-proto=throw["']/.test(clean)) {
      issues.push(
        `${processRel} must launch the Space action child with --disable-proto=throw`,
      );
    }
  }

  return issues;
}

{
  const hookRel = "packages/web/src/hooks/use-space-state.ts";
  const protocolRel = "packages/web/src/lib/space-state-protocol.ts";
  const bootstrapRel =
    "packages/control-plane/src/artifacts/space-action-bootstrap.ts";
  const sandboxRel =
    "packages/control-plane/src/artifacts/space-action-bootstrap-sandbox.ts";
  const rpcRel =
    "packages/control-plane/src/artifacts/space-action-bootstrap-rpc.ts";
  const processRel =
    "packages/control-plane/src/artifacts/space-action-process.ts";

  const validProtocol = `export function canonicalizeSpaceState(value: unknown): unknown {
  return value;
}
export function serializeSpaceState(state: Record<string, unknown>): string {
  return JSON.stringify(canonicalizeSpaceState(state));
}
export function enqueueSpaceMessage(queue: unknown[], message: unknown): void {
  queue.push(message);
}
export function parseSpaceIframeMessage() {
  return null;
}
export function planSpaceRealtimeEvent() {
  return null;
}
`;
  const validHook = `import {
  enqueueSpaceMessage,
  parseSpaceIframeMessage,
  planSpaceRealtimeEvent,
  serializeSpaceState,
} from "../lib/space-state-protocol";
export function useSpaceState() {
  serializeSpaceState({});
  enqueueSpaceMessage([], {});
  parseSpaceIframeMessage();
  planSpaceRealtimeEvent();
  return null;
}
`;
  const validBootstrap = `import { SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT } from "./space-action-bootstrap-rpc.js";
import { SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT } from "./space-action-bootstrap-sandbox.js";
export const SPACE_ACTION_BOOTSTRAP_SCRIPT = \`\${SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT}\${SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT}\`;
`;
  const validSandbox = `export const SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT = String.raw\`
neutralizeProtoMethods(proto);
objectFreeze(Module);
Module.registerHooks({});
Module._load = () => {};
\`;
`;
  const validRpc = `export const SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT = String.raw\`
sendFrame();
callRpc();
compileAction();
\`;
`;
  const validProcess = `export const args = ["--permission", "--no-addons", "--disable-proto=throw"];\n`;
  const validSources = {
    [hookRel]: validHook,
    [protocolRel]: validProtocol,
    [bootstrapRel]: validBootstrap,
    [sandboxRel]: validSandbox,
    [rpcRel]: validRpc,
    [processRel]: validProcess,
  };
  const fixtures = [
    {
      name: "accepts delegated Space state protocol and composed hardened bootstrap assembly",
      sources: validSources,
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "catches missing space-state-protocol.ts",
      sources: Object.fromEntries(
        Object.entries(validSources).filter(([key]) => key !== protocolRel),
      ),
      expectCount: 1,
      expectSubstrings: ["missing packages/web/src/lib/space-state-protocol.ts"],
    },
    {
      name: "catches protocol importing React",
      sources: {
        ...validSources,
        [protocolRel]: `${validProtocol}import { useState } from "react";\n`,
      },
      expectCount: 1,
      expectSubstrings: ["must stay React-free"],
    },
    {
      name: "catches protocol importing from components",
      sources: {
        ...validSources,
        [protocolRel]: `${validProtocol}import { Panel } from "../components/ui/panel";\n`,
      },
      expectCount: 1,
      expectSubstrings: ["zero components imports"],
    },
    {
      name: "catches protocol missing serializeSpaceState export",
      sources: {
        ...validSources,
        [protocolRel]: validProtocol.replace(
          "export function serializeSpaceState",
          "function serializeSpaceState",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["must export serializeSpaceState()"],
    },
    {
      name: "catches hook missing runtime serializeSpaceState import",
      sources: {
        ...validSources,
        [hookRel]: validHook.replace("  serializeSpaceState,\n", ""),
      },
      expectCount: 1,
      expectSubstrings: ["must import runtime serializeSpaceState"],
    },
    {
      name: "catches hook type-only protocol import",
      sources: {
        ...validSources,
        [hookRel]: validHook.replace(
          'import {\n  enqueueSpaceMessage,\n  parseSpaceIframeMessage,\n  planSpaceRealtimeEvent,\n  serializeSpaceState,\n} from "../lib/space-state-protocol";',
          'import type {\n  enqueueSpaceMessage,\n  parseSpaceIframeMessage,\n  planSpaceRealtimeEvent,\n  serializeSpaceState,\n} from "../lib/space-state-protocol";',
        ),
      },
      expectCount: 1,
      expectSubstrings: ["must import runtime"],
    },
    {
      name: "catches hook duplicating canonicalizeSpaceState inline",
      sources: {
        ...validSources,
        [hookRel]: `${validHook}function canonicalizeSpaceState(value: unknown) {\n  return value;\n}\n`,
      },
      expectCount: 1,
      expectSubstrings: ["must delegate canonicalizeSpaceState()"],
    },
    {
      name: "catches hook inline JSON.stringify serialization",
      sources: {
        ...validSources,
        [hookRel]: `${validHook}const leaked = JSON.stringify({});\n`,
      },
      expectCount: 1,
      expectSubstrings: ["inline JSON.stringify()"],
    },
    {
      name: "catches hook inline bounded queue trimming",
      sources: {
        ...validSources,
        [hookRel]: validHook.replace(
          "  return null;",
          "  const queue: unknown[] = [];\n  queue.push({});\n  if (queue.length > 32) queue.shift();\n  return null;",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["inline queue trimming"],
    },
    {
      name: "catches bootstrap missing hardened fragment imports",
      sources: {
        ...validSources,
        [bootstrapRel]:
          'export const SPACE_ACTION_BOOTSTRAP_SCRIPT = ";";\n',
      },
      expectCount: 1,
      expectSubstrings: ["must import runtime SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT"],
    },
    {
      name: "catches bootstrap composing RPC before sandbox fragment",
      sources: {
        ...validSources,
        [bootstrapRel]: validBootstrap.replace(
          "${SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT}${SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT}",
          "${SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT}${SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT}",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["must compose exported SPACE_ACTION_BOOTSTRAP_SCRIPT"],
    },
    {
      name: "catches bootstrap string concatenation instead of template assembly",
      sources: {
        ...validSources,
        [bootstrapRel]: validBootstrap.replace(
          "`${SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT}${SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT}`",
          "SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT + SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT",
        ),
      },
      expectCount: 1,
      expectSubstrings: ["must compose exported SPACE_ACTION_BOOTSTRAP_SCRIPT"],
    },
    {
      name: "catches sandbox fragment missing prototype neutralization guard",
      sources: {
        ...validSources,
        [sandboxRel]: validSandbox.replace("neutralizeProtoMethods(proto);\n", ""),
      },
      expectCount: 1,
      expectSubstrings: ["prototype-isolation guard neutralizeProtoMethods"],
    },
    {
      name: "catches RPC fragment missing hardened bridge marker",
      sources: {
        ...validSources,
        [rpcRel]: validRpc.replace("callRpc();\n", ""),
      },
      expectCount: 1,
      expectSubstrings: ["RPC bridge marker callRpc"],
    },
    {
      name: "catches Space action spawn missing --disable-proto=throw",
      sources: {
        ...validSources,
        [processRel]: validProcess.replace(", \"--disable-proto=throw\"", ""),
      },
      expectCount: 1,
      expectSubstrings: ["--disable-proto=throw"],
    },
  ];

  for (const fixture of fixtures) {
    const found = scanSpaceStateProtocolIsolation(fixture.sources);
    const missingSub = fixture.expectSubstrings.find(
      (sub) => !found.some((issue) => issue.includes(sub)),
    );
    if (found.length !== fixture.expectCount || missingSub) {
      violations.push(
        `[space-state-protocol-isolation] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) (missing=${missingSub ?? "none"}) but found ${found.length}: ${JSON.stringify(found)}.`,
      );
    }
  }

  const liveSources = {};
  for (const fileRel of [hookRel, protocolRel, bootstrapRel, sandboxRel, rpcRel, processRel]) {
    const fullPath = path.join(REPO_ROOT, fileRel);
    if (existsSync(fullPath)) {
      liveSources[fileRel] = readFileSync(fullPath, "utf8");
    }
  }
  for (const issue of scanSpaceStateProtocolIsolation(liveSources)) {
    violations.push(`[space-state-protocol-isolation] ${issue}`);
  }
}

// 4a-quater-ter. Web lib modules stay a pure library layer and never import
// runtime values from packages/web/src/components/; type-only imports are
// allowed (principle-encode-lessons-in-structure).
function scanWebLibComponentImports(filesMap) {
  const issues = [];
  const componentsPrefix = "packages/web/src/components";
  const webSrcPrefix = "packages/web/src";
  const isComponentTarget = (resolved) =>
    resolved === componentsPrefix || resolved.startsWith(`${componentsPrefix}/`);
  const resolveSpecifierTarget = (fileRel, specifier) => {
    if (specifier.startsWith(".")) {
      return path.posix.normalize(
        path.posix.join(path.posix.dirname(fileRel), specifier),
      );
    }
    if (specifier.startsWith("@/")) {
      return path.posix.normalize(
        path.posix.join(webSrcPrefix, specifier.slice(2)),
      );
    }
    return null;
  };

  const entries =
    filesMap instanceof Map
      ? filesMap.entries()
      : Object.entries(filesMap ?? {});
  for (const [rawFileRel, source] of entries) {
    const fileRel = rawFileRel.replaceAll(path.sep, "/");
    if (!fileRel.startsWith("packages/web/src/lib/")) continue;
    if (
      /\.(?:test|spec)\.(?:ts|tsx)$/.test(fileRel) ||
      /\.d\.ts$/.test(fileRel)
    ) {
      continue;
    }
    if (typeof source !== "string") continue;
    const sf = parseGuardSource(source, fileRel);
    const checkSpecifier = (specifier, node, kind) => {
      const resolved = resolveSpecifierTarget(fileRel, specifier);
      if (!resolved || !isComponentTarget(resolved)) return;
      const line =
        sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      issues.push(
        `${fileRel}:${line} ${kind} "${specifier}" targets ${resolved}; packages/web/src/lib modules must not import runtime values from packages/web/src/components/ (type-only imports are allowed).`,
      );
    };

    const visit = (node) => {
      if (
        ts.isImportDeclaration(node) &&
        ts.isStringLiteralLike(node.moduleSpecifier)
      ) {
        const clause = node.importClause;
        if (!(clause && clause.isTypeOnly)) {
          checkSpecifier(
            node.moduleSpecifier.text,
            node.moduleSpecifier,
            "runtime import",
          );
        }
      } else if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteralLike(node.moduleSpecifier)
      ) {
        if (!node.isTypeOnly) {
          checkSpecifier(
            node.moduleSpecifier.text,
            node.moduleSpecifier,
            "runtime re-export",
          );
        }
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteralLike(node.arguments[0])
      ) {
        checkSpecifier(
          node.arguments[0].text,
          node.arguments[0],
          "dynamic import",
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return issues;
}

{
  const webLibImportFixtures = [
    {
      name: "allows strictly type-only import and re-export from components",
      files: {
        "packages/web/src/lib/type-bridge.ts": [
          'import type { PanelProps } from "../components/ui/panel";',
          'export type { ButtonTone } from "@/components/ui/button";',
          "export const marker = (props: PanelProps) => props;",
        ].join("\n"),
      },
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "allows local, @muse/shared, comment, and string mentions of components",
      files: {
        "packages/web/src/lib/local-utils.ts": [
          'import { cn } from "./utils";',
          'import { z } from "@muse/shared";',
          '// import { Button } from "../components/ui/button";',
          'const describedPath = "../components/ui/button";',
          "export const ok = cn(z.string(), describedPath);",
        ].join("\n"),
      },
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "rejects named runtime import from components",
      files: {
        "packages/web/src/lib/named.ts":
          'import { Button } from "../components/ui/button";',
      },
      expectCount: 1,
      expectSubstrings: ["runtime import", "../components/ui/button"],
    },
    {
      name: "rejects namespace import from components",
      files: {
        "packages/web/src/lib/namespace.ts":
          'import * as UI from "../components/ui";',
      },
      expectCount: 1,
      expectSubstrings: ["runtime import", "../components/ui"],
    },
    {
      name: "rejects side-effect import from components",
      files: {
        "packages/web/src/lib/side-effect.ts":
          'import "../components/ui/theme.css";',
      },
      expectCount: 1,
      expectSubstrings: ["runtime import", "../components/ui/theme.css"],
    },
    {
      name: "rejects named runtime re-export from components",
      files: {
        "packages/web/src/lib/re-export.ts":
          'export { Card } from "../components/ui/card";',
      },
      expectCount: 1,
      expectSubstrings: ["runtime re-export", "../components/ui/card"],
    },
    {
      name: "rejects export-star re-export from components via alias",
      files: {
        "packages/web/src/lib/export-star.ts":
          'export * from "@/components/ui/index";',
      },
      expectCount: 1,
      expectSubstrings: ["runtime re-export", "@/components/ui/index"],
    },
    {
      name: "rejects dynamic import() from components",
      files: {
        "packages/web/src/lib/dynamic.ts":
          'export const load = () => import("../components/ui/dialog");',
      },
      expectCount: 1,
      expectSubstrings: ["dynamic import", "../components/ui/dialog"],
    },
    {
      name: "rejects @/components alias runtime import",
      files: {
        "packages/web/src/lib/alias.ts":
          'import { Badge } from "@/components/ui/badge";',
      },
      expectCount: 1,
      expectSubstrings: ["runtime import", "@/components/ui/badge"],
    },
    {
      name: "rejects named type-only specifier inside a runtime import declaration",
      files: {
        "packages/web/src/lib/mixed.ts":
          'import { type Button } from "../components/ui/button";',
      },
      expectCount: 1,
      expectSubstrings: ["runtime import", "../components/ui/button"],
    },
  ];
  for (const fixture of webLibImportFixtures) {
    const found = scanWebLibComponentImports(
      new Map(Object.entries(fixture.files)),
    );
    const missingSub = fixture.expectSubstrings.find(
      (substring) => !found.some((issue) => issue.includes(substring)),
    );
    if (found.length !== fixture.expectCount || missingSub) {
      violations.push(
        `[web-lib-never-imports-components] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) (missing=${missingSub ?? "none"}) but found ${found.length}: ${JSON.stringify(found)}.`,
      );
    }
  }
}

{
  const webLibDir = path.join(REPO_ROOT, "packages/web/src/lib");
  const webLibComponentFiles = walkFiles(
    webLibDir,
    (p) =>
      /\.(ts|tsx)$/.test(p) &&
      !/\.(?:test|spec)\.(?:ts|tsx)$/.test(p) &&
      !p.endsWith(".d.ts"),
  ).sort();
  if (webLibComponentFiles.length < 30) {
    violations.push(
      `[web-lib-never-imports-components] Expected at least 30 non-test modules under packages/web/src/lib/, found ${webLibComponentFiles.length}.`,
    );
  } else {
    const webLibComponentSources = new Map(
      webLibComponentFiles.map((absPath) => [
        rel(absPath),
        readFileSync(absPath, "utf8"),
      ]),
    );
    for (const issue of scanWebLibComponentImports(webLibComponentSources)) {
      violations.push(`[web-lib-never-imports-components] ${issue}`);
    }
  }
}

// 4a-quater-bis. Web UI primitives stay presentational and never import runtime
// values from business layers (hooks, lib/api, views, settings); strictly
// type-only imports/exports are allowed (AGENTS.md UI/business isolation +
// principle-encode-lessons-in-structure).
function scanWebUiPrimitiveBusinessCoupling(filesMap) {
  const issues = [];
  const webSrcPrefix = "packages/web/src";
  const isScannedPrimitiveModule = (fileRel) =>
    fileRel.startsWith("packages/web/src/components/ui/") ||
    fileRel === "packages/web/src/components/common/setting-row.tsx" ||
    fileRel === "packages/web/src/components/common/settings-controls.tsx";
  const forbiddenTargets = [
    {
      describe: "packages/web/src/hooks/",
      match: (resolved) =>
        resolved === "packages/web/src/hooks" ||
        resolved.startsWith("packages/web/src/hooks/"),
    },
    {
      describe: "packages/web/src/lib/api",
      match: (resolved) =>
        resolved === "packages/web/src/lib/api" ||
        resolved.startsWith("packages/web/src/lib/api/") ||
        /^packages\/web\/src\/lib\/api\.[cm]?[jt]sx?$/.test(resolved),
    },
    {
      describe: "packages/web/src/components/views/",
      match: (resolved) =>
        resolved === "packages/web/src/components/views" ||
        resolved.startsWith("packages/web/src/components/views/"),
    },
    {
      describe: "packages/web/src/components/settings/",
      match: (resolved) =>
        resolved === "packages/web/src/components/settings" ||
        resolved.startsWith("packages/web/src/components/settings/"),
    },
  ];
  const resolveSpecifierTarget = (fileRel, specifier) => {
    if (specifier.startsWith(".")) {
      return path.posix.normalize(
        path.posix.join(path.posix.dirname(fileRel), specifier),
      );
    }
    if (specifier.startsWith("@/")) {
      return path.posix.normalize(
        path.posix.join(webSrcPrefix, specifier.slice(2)),
      );
    }
    return null;
  };

  const entries =
    filesMap instanceof Map
      ? filesMap.entries()
      : Object.entries(filesMap ?? {});
  for (const [rawFileRel, source] of entries) {
    const fileRel = rawFileRel.replaceAll(path.sep, "/");
    if (!isScannedPrimitiveModule(fileRel)) continue;
    if (
      /\.(?:test|spec)\.(?:ts|tsx)$/.test(fileRel) ||
      /\.d\.ts$/.test(fileRel)
    ) {
      continue;
    }
    if (typeof source !== "string") continue;
    const sf = parseGuardSource(source, fileRel);
    const checkSpecifier = (specifier, node, kind) => {
      const resolved = resolveSpecifierTarget(fileRel, specifier);
      if (!resolved) return;
      const target = forbiddenTargets.find((entry) => entry.match(resolved));
      if (!target) return;
      const line =
        sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      issues.push(
        `${fileRel}:${line} ${kind} "${specifier}" targets ${resolved}; Web UI primitives must stay presentational and must not runtime-import from ${target.describe} (strictly type-only imports/exports are allowed).`,
      );
    };

    const visit = (node) => {
      if (
        ts.isImportDeclaration(node) &&
        ts.isStringLiteralLike(node.moduleSpecifier)
      ) {
        const clause = node.importClause;
        if (!(clause && clause.isTypeOnly)) {
          checkSpecifier(
            node.moduleSpecifier.text,
            node.moduleSpecifier,
            "runtime import",
          );
        }
      } else if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteralLike(node.moduleSpecifier)
      ) {
        if (!node.isTypeOnly) {
          checkSpecifier(
            node.moduleSpecifier.text,
            node.moduleSpecifier,
            "runtime re-export",
          );
        }
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteralLike(node.arguments[0])
      ) {
        checkSpecifier(
          node.arguments[0].text,
          node.arguments[0],
          "dynamic import",
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return issues;
}

{
  const webUiPrimitiveFixtures = [
    {
      name: "allows strictly type-only import type and export type from business layers",
      files: {
        "packages/web/src/components/ui/type-bridge.ts": [
          'import type { UseThing } from "../../hooks/use-thing";',
          'import type { PanelProps } from "../views/panel-view";',
          'export type { SettingsPayload } from "../settings/settings-payload";',
          "export const bridge = (props: PanelProps): UseThing | null => null;",
        ].join("\n"),
      },
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "allows relative sibling, @/lib/utils, comment, and string mentions of business layers",
      files: {
        "packages/web/src/components/ui/clean.tsx": [
          'import type { ReactNode } from "react";',
          'import { cn } from "../../lib/utils";',
          'import { Button } from "./button";',
          '// import { useThing } from "../../hooks/use-thing";',
          '/* export * from "@/components/views/panel-view"; */',
          'const note = "../../hooks/use-thing and @/lib/api";',
          "export const clean = (children: ReactNode) => <Button className={cn(note)}>{children}</Button>;",
        ].join("\n"),
      },
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "rejects named runtime import from hooks",
      files: {
        "packages/web/src/components/ui/leak-hook.ts":
          'import { useThing } from "../../hooks/use-thing";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime import",
        "../../hooks/use-thing",
        "packages/web/src/hooks/",
      ],
    },
    {
      name: "rejects @/hooks alias runtime import",
      files: {
        "packages/web/src/components/ui/leak-alias-hook.ts":
          'import { useThing } from "@/hooks/use-thing";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime import",
        "@/hooks/use-thing",
        "packages/web/src/hooks/use-thing",
      ],
    },
    {
      name: "rejects lib/api runtime import",
      files: {
        "packages/web/src/components/ui/leak-api.ts":
          'import { api } from "../../lib/api";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime import",
        "../../lib/api",
        "packages/web/src/lib/api",
      ],
    },
    {
      name: "rejects view component runtime import",
      files: {
        "packages/web/src/components/ui/leak-view.ts":
          'import { PanelView } from "../views/panel-view";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime import",
        "../views/panel-view",
        "packages/web/src/components/views/",
      ],
    },
    {
      name: "rejects settings component runtime import from setting-row",
      files: {
        "packages/web/src/components/common/setting-row.tsx":
          'import { SettingsPanel } from "../settings/settings-panel";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime import",
        "../settings/settings-panel",
        "packages/web/src/components/settings/",
      ],
    },
    {
      name: "rejects lib/api runtime import from settings-controls",
      files: {
        "packages/web/src/components/common/settings-controls.tsx":
          'import { api } from "../../lib/api";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime import",
        "../../lib/api",
        "packages/web/src/lib/api",
      ],
    },
    {
      name: "rejects namespace runtime import from hooks",
      files: {
        "packages/web/src/components/ui/leak-namespace.ts":
          'import * as hooks from "../../hooks";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime import",
        "../../hooks",
        "packages/web/src/hooks",
      ],
    },
    {
      name: "rejects side-effect runtime import from hooks",
      files: {
        "packages/web/src/components/ui/leak-side-effect.ts":
          'import "../../hooks/register";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime import",
        "../../hooks/register",
        "packages/web/src/hooks/register",
      ],
    },
    {
      name: "rejects runtime re-export from hooks",
      files: {
        "packages/web/src/components/ui/leak-re-export.ts":
          'export { useThing } from "../../hooks/use-thing";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime re-export",
        "../../hooks/use-thing",
        "packages/web/src/hooks/use-thing",
      ],
    },
    {
      name: "rejects dynamic import() from lib/api",
      files: {
        "packages/web/src/components/ui/leak-dynamic.ts":
          'export const load = () => import("../../lib/api");',
      },
      expectCount: 1,
      expectSubstrings: [
        "dynamic import",
        "../../lib/api",
        "packages/web/src/lib/api",
      ],
    },
    {
      name: "rejects mixed type-only specifier inside runtime hook import",
      files: {
        "packages/web/src/components/ui/leak-mixed.ts":
          'import { type UseThing } from "../../hooks/use-thing";',
      },
      expectCount: 1,
      expectSubstrings: [
        "runtime import",
        "../../hooks/use-thing",
        "packages/web/src/hooks/",
      ],
    },
  ];
  for (const fixture of webUiPrimitiveFixtures) {
    const found = scanWebUiPrimitiveBusinessCoupling(
      new Map(Object.entries(fixture.files)),
    );
    const missingSub = fixture.expectSubstrings.find(
      (substring) => !found.some((issue) => issue.includes(substring)),
    );
    if (found.length !== fixture.expectCount || missingSub) {
      violations.push(
        `[web-ui-primitives-no-business-coupling] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) (missing=${missingSub ?? "none"}) but found ${found.length}: ${JSON.stringify(found)}.`,
      );
    }
  }
}

{
  const webUiDir = path.join(REPO_ROOT, "packages/web/src/components/ui");
  const webUiPrimitiveFiles = walkFiles(
    webUiDir,
    (p) =>
      /\.(ts|tsx)$/.test(p) &&
      !/\.(?:test|spec)\.(?:ts|tsx)$/.test(p) &&
      !p.endsWith(".d.ts"),
  ).sort();
  const webUiPrimitiveSources = new Map(
    webUiPrimitiveFiles.map((absPath) => [
      rel(absPath),
      readFileSync(absPath, "utf8"),
    ]),
  );
  for (const primitiveRel of [
    "packages/web/src/components/common/setting-row.tsx",
    "packages/web/src/components/common/settings-controls.tsx",
  ]) {
    const primitivePath = path.join(REPO_ROOT, primitiveRel);
    if (!existsSync(primitivePath)) {
      violations.push(
        `[web-ui-primitives-no-business-coupling] Missing reusable settings primitive ${primitiveRel}.`,
      );
    } else {
      webUiPrimitiveSources.set(primitiveRel, readFileSync(primitivePath, "utf8"));
    }
  }
  if (webUiPrimitiveFiles.length < 30) {
    violations.push(
      `[web-ui-primitives-no-business-coupling] Expected at least 30 non-test modules under packages/web/src/components/ui/, found ${webUiPrimitiveFiles.length}.`,
    );
  } else {
    for (const issue of scanWebUiPrimitiveBusinessCoupling(webUiPrimitiveSources)) {
      violations.push(`[web-ui-primitives-no-business-coupling] ${issue}`);
    }
  }
}

// 4a-quater. shadcn form primitives back connector forms, and escapeHtml stays shared.
const formFieldPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/ui/form-field.tsx",
);
if (!existsSync(formFieldPath)) {
  violations.push(
    "[shadcn-field-group] Missing packages/web/src/components/ui/form-field.tsx.",
  );
} else {
  const formFieldSource = readFileSync(formFieldPath, "utf8");
  if (!/export\s+function\s+FieldGroup\b/.test(formFieldSource)) {
    violations.push(
      "[shadcn-field-group] ui/form-field.tsx must export FieldGroup for shared form layout.",
    );
  }
  if (!/export\s+function\s+FormField\b/.test(formFieldSource)) {
    violations.push(
      "[shadcn-field-group] ui/form-field.tsx must export FormField for labeled form controls.",
    );
  }
}
const connectorsComponentsDir = path.join(
  REPO_ROOT,
  "packages/web/src/components/connectors",
);
for (const file of walkFiles(connectorsComponentsDir, (p) => /\.tsx$/.test(p))) {
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(?:\/\/|\*|\/\*|\{\/\*)/.test(line)) continue;
    if (/<label\b/.test(line)) {
      violations.push(
        `[shadcn-field-group] ${rel(file)}:${i + 1} renders a raw <label> in a connector form; use FieldGroup + FormField from ui/form-field.tsx.`,
      );
    }
  }
}
const webLibFiles = walkFiles(
  path.join(REPO_ROOT, "packages/web/src"),
  (p) => /\.(ts|tsx)$/.test(p) && !/\.test\.(ts|tsx)$/.test(p),
);
const markdownEditorPath = path.join(
  REPO_ROOT,
  "packages/web/src/lib/markdown-editor.ts",
);
if (
  !existsSync(markdownEditorPath) ||
  !/export\s+function\s+escapeHtml\b/.test(
    readFileSync(markdownEditorPath, "utf8"),
  )
) {
  violations.push(
    "[escape-html] packages/web/src/lib/markdown-editor.ts must export the shared escapeHtml helper.",
  );
}
const escapeHtmlDefinitions = webLibFiles
  .filter((file) => /\bfunction\s+escapeHtml\b/.test(readFileSync(file, "utf8")))
  .map((file) => rel(file));
if (
  escapeHtmlDefinitions.length !== 1 ||
  escapeHtmlDefinitions[0] !== "packages/web/src/lib/markdown-editor.ts"
) {
  violations.push(
    `[escape-html] escapeHtml must have exactly one definition at packages/web/src/lib/markdown-editor.ts (found: ${escapeHtmlDefinitions.join(", ") || "none"}).`,
  );
}

// 4a-quinquies. Artifact Markdown previews reuse the shared MarkdownContent
// renderer instead of carrying a duplicate Markdown parser (Ticket 04 /
// principle-encode-lessons-in-structure).
const artifactPreviewPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/artifact-preview.tsx",
);
if (!existsSync(artifactPreviewPath)) {
  violations.push(
    "[artifact-markdown-single-source] Missing packages/web/src/components/artifact-preview.tsx.",
  );
} else {
  const artifactPreviewSource = readFileSync(artifactPreviewPath, "utf8");
  if (
    !/from\s+["'][^"']*markdown-content(?:\.js|\.ts)?["']/.test(
      artifactPreviewSource,
    ) ||
    !/<MarkdownContent\b/.test(artifactPreviewSource)
  ) {
    violations.push(
      "[artifact-markdown-single-source] packages/web/src/components/artifact-preview.tsx must render Markdown artifacts through shared <MarkdownContent> from components/ui/markdown-content.tsx.",
    );
  }
  if (
    /\b(?:function|const)\s+(?:MarkdownPreview|parseInline)\b/.test(
      artifactPreviewSource,
    )
  ) {
    violations.push(
      "[artifact-markdown-single-source] packages/web/src/components/artifact-preview.tsx must not define a duplicate MarkdownPreview or parseInline renderer.",
    );
  }
}

// 4b. Radix Tabs must render matching TabsPrimitive.Content and never duplicate
// Trigger callbacks (Ticket 02 / shadcn composition rules).
for (const file of webFiles) {
  const content = readFileSync(file, "utf8");
  if (!content.includes("@radix-ui/react-tabs")) continue;
  const fileRel = rel(file);
  if (content.includes("TabsPrimitive.Root") && !content.includes("TabsPrimitive.Content")) {
    violations.push(
      `[shadcn-tabs] ${fileRel} renders TabsPrimitive.Root without a matching TabsPrimitive.Content tabpanel.`,
    );
  }
  const triggerRe = /<TabsPrimitive\.Trigger\b/g;
  for (const match of content.matchAll(triggerRe)) {
    const start = match.index ?? 0;
    let index = start + match[0].length;
    let braceDepth = 0;
    let quote = null;
    while (index < content.length) {
      const ch = content[index];
      if (quote) {
        if (ch === "\\") index += 1;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
      } else if (ch === "{") {
        braceDepth += 1;
      } else if (ch === "}") {
        braceDepth -= 1;
      } else if (ch === ">" && braceDepth === 0) {
        break;
      }
      index += 1;
    }
    const openingTag = content.slice(start, index + 1);
    if (/\bonClick\s*=/.test(openingTag)) {
      violations.push(
        `[shadcn-tabs] ${fileRel}:${lineNumberAt(content, start)} TabsPrimitive.Trigger must not attach onClick; rely on TabsPrimitive.Root onValueChange so onTabChange fires once.`,
      );
    }
  }
}

// 4c. ModalDialog must keep explicit Overlay + Description semantics
// (Ticket 02 / shadcn composition rules).
const modalDialogPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/ui/modal-dialog.tsx",
);
if (!existsSync(modalDialogPath)) {
  violations.push("[shadcn-dialog] Missing packages/web/src/components/ui/modal-dialog.tsx.");
} else {
  const modalDialog = readFileSync(modalDialogPath, "utf8");
  if (!modalDialog.includes("DialogPrimitive.Overlay")) {
    violations.push(
      "[shadcn-dialog] packages/web/src/components/ui/modal-dialog.tsx must render DialogPrimitive.Overlay separately from DialogPrimitive.Content.",
    );
  }
  if (!modalDialog.includes("DialogPrimitive.Description")) {
    violations.push(
      "[shadcn-dialog] packages/web/src/components/ui/modal-dialog.tsx must render DialogPrimitive.Description (with sr-only fallback).",
    );
  }
}

// Settings permissions surfaces render inline inside the Settings ModalDialog; mounting a
// nested always-open ModalDialog intercepts pointer events and blocks closing the host modal.
const permissionsUiDir = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/permissions",
);
const permissionsPanelPath = path.join(
  REPO_ROOT,
  "packages/web/src/components/settings/permissions-settings-panel.tsx",
);
const permissionsPolicyEditorPagePath = path.join(
  permissionsUiDir,
  "permissions-policy-editor-page.tsx",
);
if (!existsSync(permissionsPolicyEditorPagePath)) {
  violations.push(
    "[shadcn-dialog] Missing packages/web/src/components/settings/permissions/permissions-policy-editor-page.tsx (inline PermissionsPolicyEditorPage).",
  );
} else if (
  !/export\s+function\s+PermissionsPolicyEditorPage\b/.test(
    readFileSync(permissionsPolicyEditorPagePath, "utf8"),
  )
) {
  violations.push(
    "[shadcn-dialog] permissions-policy-editor-page.tsx must export PermissionsPolicyEditorPage.",
  );
}
const permissionsUiFiles = [
  ...walkFiles(permissionsUiDir, (p) => /\.tsx$/.test(p)),
  ...(existsSync(permissionsPanelPath) ? [permissionsPanelPath] : []),
];
for (const file of permissionsUiFiles) {
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(?:\/\/|\*|\/\*|\{\/\*)/.test(line)) continue;
    if (/\bModalDialog\b/.test(line)) {
      violations.push(
        `[shadcn-dialog] ${rel(file)}:${i + 1} must render inline inside the Settings ModalDialog; remove nested ModalDialog so pointer events reach the host settings surface.`,
      );
    }
  }
}

// 4d. Live verification harness must keep the strict zero console-error gate
// (Ticket 05 / principle-encode-lessons-in-structure).
const verifyMusePath = path.join(REPO_ROOT, "scripts/verify-muse.mjs");
if (!existsSync(verifyMusePath)) {
  violations.push("[verify-console] Missing scripts/verify-muse.mjs.");
} else {
  const verifyMuse = readFileSync(verifyMusePath, "utf8");
  const strictConsoleGate =
    /record\(\s*["']runtime\.no_page_errors["']\s*,\s*pageErrors\.length === 0 && consoleErrors\.length === 0\s*,/m;
  if (!strictConsoleGate.test(verifyMuse)) {
    violations.push(
      "[verify-console] scripts/verify-muse.mjs must assert runtime.no_page_errors with `pageErrors.length === 0 && consoleErrors.length === 0`; never weaken the console error gate.",
    );
  }
  if (!verifyMuse.includes("msg.type() === \"error\"")) {
    violations.push(
      "[verify-console] scripts/verify-muse.mjs must collect browser console errors via page.on(\"console\") before asserting zero consoleErrors.",
    );
  }
}

// 4d-bis. Live verification harness must drive the running Control Plane's own
// SentinelProxy and full sanitized Gmail detail journey end to end.
if (existsSync(verifyMusePath)) {
  const verifyMuse = readFileSync(verifyMusePath, "utf8");
  if (!verifyMuse.includes("MUSE_SENTINEL_PROXY_PORT: String(sentinelPort)")) {
    violations.push(
      "[verify-live-proxy] scripts/verify-muse.mjs must start the Control Plane with its own MUSE_SENTINEL_PROXY_PORT.",
    );
  }
  if (!verifyMuse.includes("HTTP_PROXY: sentinelProxyUrl")) {
    violations.push(
      "[verify-live-proxy] scripts/verify-muse.mjs must point the Sandbox HTTP_PROXY at the running Control Plane SentinelProxy.",
    );
  }
  if (!/delete\s+controlPlaneEnv\[\s*key\s*\]/.test(verifyMuse)) {
    violations.push(
      "[verify-live-proxy] scripts/verify-muse.mjs must strip proxy environment variables from the Control Plane process so RPC and fixture traffic stay direct.",
    );
  }
  if (
    /(?:new\s+SentinelProxy\b|from\s+["'][^"']*sentinel\/proxy(?:\.js)?["'])/.test(
      verifyMuse,
    )
  ) {
    violations.push(
      "[verify-live-proxy] scripts/verify-muse.mjs must not instantiate a standalone SentinelProxy; prove egress through the running Control Plane proxy.",
    );
  }
  for (const token of [
    "feature.per_run_proxy_taint_isolation",
    "sandbox_run_command",
    "headersStripped",
    "tokenLeaked",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-live-proxy] scripts/verify-muse.mjs must assert live proxy isolation evidence (${token}).`,
      );
    }
  }
  for (const token of [
    "**/api/connectors/gmail/messages/*",
    "feature.drawer_email_detail_view",
    "email-detail-body",
    "email-detail-redacted-notice",
    "email-detail-discuss",
    "email-detail-draft-reply",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-email-detail] scripts/verify-muse.mjs must exercise the sanitized Gmail full-body reader (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.prompt_injection_taint_guard",
    "/injected-article",
    "prompt_injection_detected",
    "prompt_injection_egress_requires_approval",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-prompt-injection] scripts/verify-muse.mjs must exercise the indirect prompt injection taint guard (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.prompt_injection_proxy_egress_guard",
    "prompt_injection_egress_requires_approval",
    "verify-pi-proxy-egress",
    "25-prompt-injection-proxy-guard.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-proxy-injection] scripts/verify-muse.mjs must prove prompt-injection-triggered live SentinelProxy egress approval denial (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.document_editor_outline_navigation",
    "document-toggle-outline",
    "document-outline-item",
    "26-document-editor-outline.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-document-outline] scripts/verify-muse.mjs must prove DocumentEditor outline navigation excluding fenced code headings (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.drawer_calendar_agenda_view",
    "**/api/connectors/calendar/events*",
    "drawer-tools-tab-calendar",
    "calendar-detail-description",
    "calendar-detail-discuss",
    "calendar-detail-prepare",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-calendar-agenda] scripts/verify-muse.mjs must exercise the Right Drawer Calendar agenda journey (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.sentinel_security_audit_filter",
    "sentinel-audit-summary",
    "audit-summary-security",
    "audit-filter-source",
    "audit-filter-reason",
    "27-sentinel-security-filter.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-sentinel-filter] scripts/verify-muse.mjs must exercise Sentinel audit posture summary, source=security quick filtering and reasonCode filtering (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.english_locale_zero_cjk_leak",
    "document-word-stats",
    "28-english-locale-parity.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-en-locale] scripts/verify-muse.mjs must exercise real en locale parity with zero leaked CJK template strings and DocumentEditor word stats (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.sentinel_policy_simulator",
    "sentinel-simulator-panel",
    "sentinel-simulate-submit",
    "sentinel-simulate-taint",
    "sentinel-simulate-result",
    "29-sentinel-policy-simulator.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-sentinel-simulator] scripts/verify-muse.mjs must prove the live Sentinel policy dry-run simulator returns Allow/Ask with exact zero audit or approval side effects (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.bilingual_audit_and_relative_time",
    "approval-history-item",
    "audit-filter-reason",
    "30-bilingual-sentinel-english.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-bilingual-audit] scripts/verify-muse.mjs must prove English Sentinel reason filter labels, comma-joined category delimiters and English approval relative times with zero CJK leaks (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.sentinel_audit_replay_and_export",
    "audit-entry-simulate",
    "audit-entry-create-policy",
    "audit-export-json",
    "audit-export-csv",
    "/api/sentinel/audit/export",
    "31-sentinel-audit-replay-export.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-audit-replay-export] scripts/verify-muse.mjs must prove Sentinel audit replay prefill and formula-safe JSON/CSV export with zero audit side effects (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.custom_provider_header_preservation",
    "custom-provider-clear-headers",
    "32-custom-provider-headers-preserved.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-provider-headers] scripts/verify-muse.mjs must prove Custom Provider Vault header preservation on edit and explicit header clearing (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.mcp_vault_secret_preservation",
    "mcp-clear-headers",
    "33-mcp-secret-preservation.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-mcp-secrets] scripts/verify-muse.mjs must prove MCP Connector Vault secret preservation on edit and explicit clearing (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.sentinel_approval_history_filter_and_run_jump",
    "approval-history-filter-denied",
    "approval-history-view-audit",
    "34-sentinel-approval-history-filter.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-approval-history-filter] scripts/verify-muse.mjs must prove Sentinel approval history filtering and Run-audit jump (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.webhook_vault_header_preservation_and_test",
    "webhook-edit",
    "webhook-clear-headers",
    "webhook-test",
    "35-webhook-header-preservation.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-webhook-headers] scripts/verify-muse.mjs must prove Notification Webhook Vault header preservation, live delivery, and explicit clearing (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.vault_standin_token_lifecycle",
    "standin-token-form",
    "standin-token-row",
    "standin-delete",
    "36-vault-standin-token.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-standin-tokens] scripts/verify-muse.mjs must prove Vault Stand-in Token creation, masked listing, and delete cleanup (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.search_vault_key_preservation_and_clear",
    "search-settings-card",
    "search-provider",
    "search-api-key",
    "search-clear-api-key",
    "search-settings-save",
    "37-search-vault-key-preservation.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-search-keys] scripts/verify-muse.mjs must prove Web Search Vault API key save, blank re-save preservation, explicit clear, and duckduckgo restore (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.website_credentials_and_passthrough_lifecycle",
    "website-credential-form",
    "website-credential-edit",
    "website-credential-reveal",
    "website-credential-revealed-password",
    "website-credential-delete",
    "permissions-detail-direct-network",
    "passthrough-domain-input",
    "passthrough-domain-description",
    "passthrough-domain-add",
    "passthrough-domain-toggle",
    "passthrough-domain-delete",
    "38-website-credentials-lifecycle.png",
    "39-passthrough-domain-toggle.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-credentials-passthrough] scripts/verify-muse.mjs must prove Website Credentials encrypted lifecycle and Sentinel Direct Network Passthrough toggle persistence (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.data_controls_export_and_memory_import",
    "settings-nav-data",
    "settings-data-panel",
    "data-privacy-card",
    "data-memory-card",
    "data-export-card",
    "data-reset-card",
    "/api/data/export",
    "no-store",
    "muse-export.json",
    "data-memory-import-open",
    "data-memory-import-form",
    "data-memory-import-text",
    "data-memory-import-submit",
    "/api/memories/import",
    "data-controls-notice",
    "40-data-controls-export-import.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-data-controls] scripts/verify-muse.mjs must prove Data Controls secret-free export headers and live Markdown memory import with cleanup (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.heartbeat_and_owner_timezone_persistence",
    "owner-timezone-card",
    "owner-timezone-select",
    "owner-timezone-save",
    "owner-timezone-notice",
    "/api/settings/owner",
    "heartbeat-settings-card",
    "heartbeat-interval-input",
    "heartbeat-enabled-toggle",
    "heartbeat-save",
    "/api/heartbeat/settings",
    "41-heartbeat-and-timezone-settings.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-heartbeat-timezone] scripts/verify-muse.mjs must prove Owner timezone and Heartbeat settings persistence, pause/resume, and restoration (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.devices_multi_session_revocation",
    "/api/auth/login",
    "/api/auth/me",
    "/api/auth/sessions",
    "no-store",
    "settings-nav-devices",
    "settings-devices-panel",
    "session-row",
    "data-current",
    "session-revoke",
    "sessions-revoke-others",
    "42-devices-multi-session-revoke.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-devices-sessions] scripts/verify-muse.mjs must prove multi-device Owner session listing, Cache-Control no-store, single-session revoke, bulk revoke, and live 401 enforcement (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.browser_permissions_and_cookies",
    "settings-nav-browser",
    "settings-browser-panel",
    "/api/settings/browser-permissions",
    "browser-permission-visit",
    "browser-permission-download",
    "browser-clear-cookies",
    "browser-clear-cookies-confirm",
    "/api/browser/clear-cookies",
    "browser-settings-notice",
    "43-browser-permissions-and-cookies.png",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-browser-permissions] scripts/verify-muse.mjs must prove live Browser permission matrix persistence across reloads, cookie-clear confirmation flow, and clean restoration (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.vault_credentials_and_standin_no_store",
    "/api/credentials",
    "/reveal",
    "/api/sentinel/standin-tokens",
    "no-store",
    "VALIDATION_ERROR",
    "sensitiveVerifySecrets",
    "settings-nav-vault",
    "vault-panel",
    "standin-token-row",
    "standin-delete",
    "44-vault-no-store-and-standin.png",
    "vaultNoStoreAndStandin",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-vault-no-store] scripts/verify-muse.mjs must prove Cache-Control no-store on Vault credentials/reveal and Stand-in Token APIs, whitespace-label VALIDATION_ERROR rejection, masked Stand-in rendering with zero leaks, and clean deletion (${token}).`,
      );
    }
  }
  for (const token of [
    "feature.feed_guidance_and_provenance_live",
    "/api/feed/settings",
    "/api/feed",
    "/like",
    "/provenance",
    "feed-view",
    "feed-guidance-open",
    "feed-prompt-input",
    "feed-prompt-save",
    "feed-card",
    "feed-post-like",
    "feed-post-more",
    "feed-post-menu-why",
    "feed-why-dialog",
    "feed-why-explanation",
    "feed-why-close",
    "45-feed-guidance-and-provenance.png",
    "feedGuidanceAndProvenance",
  ]) {
    if (!verifyMuse.includes(token)) {
      violations.push(
        `[verify-feed-live] scripts/verify-muse.mjs must prove live Feed guidance persistence across reloads, Feed like toggle persistence, provenance dialog rendering, and clean guidance restoration (${token}).`,
      );
    }
  }
  const verifyMuseStripped = stripSourceComments(verifyMuse);
  const check47RecordIdx = verifyMuseStripped.indexOf(
    '"feature.feed_guidance_and_provenance_live"',
  );
  const check48StartIdx =
    check47RecordIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.feedGuidanceAndProvenance)",
          check47RecordIdx,
        );
  const check48MarkerIdx =
    check48StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.artifact_sandbox_and_feed_url_security"',
          check48StartIdx,
        );
  const check48EndIdx =
    check48MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.artifactSandboxAndFeedUrlSecurity)",
          check48MarkerIdx,
        );
  const check48Block =
    check48StartIdx !== -1 && check48MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check48StartIdx,
          check48EndIdx === -1 ? check48MarkerIdx + 200 : check48EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.artifact_sandbox_and_feed_url_security",
    "artifactSandboxAndFeedUrlSecurity",
    "46-feed-and-artifact-security.png",
    "/api/feed",
    "javascript:alert(1)",
    "data:text/html,",
    "VALIDATION_ERROR",
    "https://example.com/muse-v20-check",
    "feed-post-link",
    "/api/sandbox/files/content",
    "/api/sandbox/files/raw",
    "/api/sandbox/files",
    "/api/artifacts",
    "/content",
    "nosniff",
    "sandbox",
    "default-src 'none'",
    "no-store",
    "attachment",
    "finally",
  ]) {
    if (!check48Block.includes(token)) {
      violations.push(
        `[verify-artifact-feed-security] scripts/verify-muse.mjs Check 48 must prove Feed URL scheme rejection, HTTPS feed-post-link rendering, and Sandbox/Artifact safe download headers with cleanup (${token}).`,
      );
    }
  }
  const check48FinallyIdx = check48Block.lastIndexOf("finally");
  const check48FinallyBlock =
    check48FinallyIdx === -1 ? "" : check48Block.slice(check48FinallyIdx);
  for (const cleanupToken of [
    "/api/feed/",
    "/api/sandbox/files",
    "/api/artifacts/",
  ]) {
    if (!check48FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-artifact-feed-security] scripts/verify-muse.mjs Check 48 finally block must clean up temporary resources (${cleanupToken}).`,
      );
    }
  }
  const check49StartIdx = check48EndIdx;
  const check49MarkerIdx =
    check49StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.sensitive_routes_no_store_and_notifications_ui"',
          check49StartIdx,
        );
  const check49EndIdx =
    check49MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.sensitiveNoStoreAndNotificationsUi)",
          check49MarkerIdx,
        );
  const check49Block =
    check49StartIdx !== -1 && check49MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check49StartIdx,
          check49EndIdx === -1 ? check49MarkerIdx + 200 : check49EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.sensitive_routes_no_store_and_notifications_ui",
    "sensitiveNoStoreAndNotificationsUi",
    "47-sensitive-no-store-and-notifications.png",
    "/api/auth/me",
    "/api/settings/models",
    "/api/settings/search",
    "/api/connectors/mcp",
    "/api/connectors/mcp/nonexistent-v20-check",
    "/api/connectors/google",
    "/api/notifications/webhooks",
    "404",
    "400",
    "VALIDATION_ERROR",
    "no-store",
    "settings-nav-notifications",
    "anti-noise-settings-card",
    "anti-noise-dedup",
    "anti-noise-save",
    "anti-noise-notice",
    "/api/notifications/settings",
    "finally",
  ]) {
    if (!check49Block.includes(token)) {
      violations.push(
        `[verify-sensitive-no-store] scripts/verify-muse.mjs Check 49 must prove Cache-Control no-store across sensitive APIs (including 4xx) and live Anti-noise persistence with cleanup (${token}).`,
      );
    }
  }
  const check49FinallyIdx = check49Block.lastIndexOf("finally");
  const check49FinallyBlock =
    check49FinallyIdx === -1 ? "" : check49Block.slice(check49FinallyIdx);
  if (
    !check49FinallyBlock.includes(".put(") ||
    !check49FinallyBlock.includes(".get(") ||
    !check49FinallyBlock.includes("/api/notifications/settings")
  ) {
    violations.push(
      "[verify-sensitive-no-store] scripts/verify-muse.mjs Check 49 finally block must restore via PUT and verify via GET /api/notifications/settings.",
    );
  }
  const check50StartIdx = check49EndIdx;
  const check50MarkerIdx =
    check50StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.attachment_sandbox_and_api_no_store"',
          check50StartIdx,
        );
  const check50EndIdx =
    check50MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.attachmentSandboxAndApiNoStore)",
          check50MarkerIdx,
        );
  const check50Block =
    check50StartIdx !== -1 && check50MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check50StartIdx,
          check50EndIdx === -1 ? check50MarkerIdx + 200 : check50EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.attachment_sandbox_and_api_no_store",
    "attachmentSandboxAndApiNoStore",
    "48-attachment-and-api-no-store.png",
    "/api/threads",
    "/attachments",
    "/api/attachments/",
    "/raw",
    "nosniff",
    "sandbox; default-src 'none'",
    "no-store",
    "attachment",
    "/api/settings/models",
    "/api/connectors/mcp",
    "401",
    "/api/approvals",
    "/api/sentinel/policies",
    "/api/sentinel/audit",
    "/api/memories",
    "finally",
  ]) {
    if (!check50Block.includes(token)) {
      violations.push(
        `[verify-attachment-no-store] scripts/verify-muse.mjs Check 50 must prove active-content attachment sandbox headers, unauthenticated 401 no-store, and authenticated Sentinel/Approvals/Memories no-store with cleanup (${token}).`,
      );
    }
  }
  const check50FinallyIdx = check50Block.lastIndexOf("finally");
  const check50FinallyBlock =
    check50FinallyIdx === -1 ? "" : check50Block.slice(check50FinallyIdx);
  for (const cleanupToken of [
    "/api/threads/",
    "/api/attachments/",
    "/api/sandbox/files",
  ]) {
    if (!check50FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-attachment-no-store] scripts/verify-muse.mjs Check 50 finally block must clean up temporary resources and verify deletion (${cleanupToken}).`,
      );
    }
  }
  const check51StartIdx = check50EndIdx;
  const check51MarkerIdx =
    check51StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.system_files_bilingual_and_single_notice"',
          check51StartIdx,
        );
  const check51EndIdx =
    check51MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.systemFilesBilingualAndSingleNotice)",
          check51MarkerIdx,
        );
  const check51Block =
    check51StartIdx !== -1 && check51MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check51StartIdx,
          check51EndIdx === -1 ? check51MarkerIdx + 200 : check51EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.system_files_bilingual_and_single_notice",
    "systemFilesBilingualAndSingleNotice",
    "49-system-files-bilingual-and-notices.png",
    "/api/sandbox/files/content",
    "/api/system-files",
    "Sandbox workspace directory",
    "沙箱工作区目录",
    "system-file-row",
    "system-file-description",
    "memory-notice",
    "muse.locale",
    "zh-CN",
    "en",
    "finally",
  ]) {
    if (!check51Block.includes(token)) {
      violations.push(
        `[verify-bilingual-system-files] scripts/verify-muse.mjs Check 51 must prove locale-neutral System Files directory copy, bilingual UI rendering, and single-translated notice with cleanup (${token}).`,
      );
    }
  }
  const check51FinallyIdx = check51Block.lastIndexOf("finally");
  const check51FinallyBlock =
    check51FinallyIdx === -1 ? "" : check51Block.slice(check51FinallyIdx);
  for (const cleanupToken of [
    "zh-CN",
    "/api/sandbox/files",
    "rmSync",
    "/api/system-files",
  ]) {
    if (!check51FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-bilingual-system-files] scripts/verify-muse.mjs Check 51 finally block must restore zh-CN, delete the ephemeral Sandbox directory, and re-verify /api/system-files (${cleanupToken}).`,
      );
    }
  }
  const check52StartIdx = check51EndIdx;
  const check52MarkerIdx =
    check52StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.avatar_atomicity_and_remaining_no_store"',
          check52StartIdx,
        );
  const check52EndIdx =
    check52MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.avatarAtomicityAndRemainingNoStore)",
          check52MarkerIdx,
        );
  const check52Block =
    check52StartIdx !== -1 && check52MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check52StartIdx,
          check52EndIdx === -1 ? check52MarkerIdx + 200 : check52EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.avatar_atomicity_and_remaining_no_store",
    "avatarAtomicityAndRemainingNoStore",
    "50-avatar-atomicity-and-remaining-no-store.png",
    "/api/system/overview",
    "/api/system/activity",
    "/api/usage/overview",
    "/api/usage/budgets",
    "/api/usage/records",
    "/api/settings/assistant",
    "/api/assistant/profile",
    "/api/assistant/soul",
    "/api/settings/owner",
    "/api/heartbeat/settings",
    "/api/system-files",
    "/api/browser/state",
    "/api/data/reset",
    "/api/sandbox/files/content",
    "VALIDATION_ERROR",
    "/api/assistant/avatar",
    "data:image/svg+xml;base64,",
    "nosniff",
    "sandbox; default-src 'none'",
    "no-store",
    "assistant-avatar",
    "finally",
  ]) {
    if (!check52Block.includes(token)) {
      violations.push(
        `[verify-avatar-no-store] scripts/verify-muse.mjs Check 52 must prove remaining sensitive API no-store coverage, 4xx no-store probes, invalid avatar preservation, safe headers, and restoration (${token}).`,
      );
    }
  }
  const check52FinallyIdx = check52Block.lastIndexOf("finally");
  const check52FinallyBlock =
    check52FinallyIdx === -1 ? "" : check52Block.slice(check52FinallyIdx);
  for (const cleanupToken of [
    "/api/settings/assistant",
    "avatarPreset",
    "/api/assistant/avatar",
  ]) {
    if (!check52FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-avatar-no-store] scripts/verify-muse.mjs Check 52 finally block must restore the original preset profile and verify /api/assistant/avatar restoration (${cleanupToken}).`,
      );
    }
  }
  const check53StartIdx = check52EndIdx;
  const check53MarkerIdx =
    check53StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.markdown_url_sanitization_and_file_types_bilingual"',
          check53StartIdx,
        );
  const check53EndIdx =
    check53MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.markdownUrlSanitizationAndFileTypesBilingual)",
          check53MarkerIdx,
        );
  const check53Block =
    check53StartIdx !== -1 && check53MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check53StartIdx,
          check53EndIdx === -1 ? check53MarkerIdx + 200 : check53EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.markdown_url_sanitization_and_file_types_bilingual",
    "markdownUrlSanitizationAndFileTypesBilingual",
    "51-markdown-security-and-file-types-bilingual.png",
    "https://example.com/muse-v22-safe",
    "mailto:owner@example.com",
    "javascript:alert(1)",
    "mailto:evil@example.com",
    "artifact-preview-markdown",
    "markdown-link",
    "markdown-unsafe-link",
    "markdown-unsafe-image",
    "system-file-type",
    "SOUL.md",
    "文本",
    "Text",
    "muse.locale",
    "zh-CN",
    "en",
    "finally",
  ]) {
    if (!check53Block.includes(token)) {
      violations.push(
        `[verify-markdown-file-types] scripts/verify-muse.mjs Check 53 must prove live Markdown URL/image sanitization and bilingual System Files type labels with cleanup (${token}).`,
      );
    }
  }
  const check53FinallyIdx = check53Block.lastIndexOf("finally");
  const check53FinallyBlock =
    check53FinallyIdx === -1 ? "" : check53Block.slice(check53FinallyIdx);
  for (const cleanupToken of [
    "zh-CN",
    "/api/artifacts/",
    "/api/sandbox/files",
    "/api/threads/",
  ]) {
    if (!check53FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-markdown-file-types] scripts/verify-muse.mjs Check 53 finally block must restore zh-CN and clean up temporary Artifact, Sandbox file, and Thread (${cleanupToken}).`,
      );
    }
  }
  const check54StartIdx = check53EndIdx;
  const check54MarkerIdx =
    check54StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.chat_workspace_no_store_complete"',
          check54StartIdx,
        );
  const check54EndIdx =
    check54MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.chatWorkspaceNoStoreComplete)",
          check54MarkerIdx,
        );
  const check54Block =
    check54StartIdx !== -1 && check54MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check54StartIdx,
          check54EndIdx === -1 ? check54MarkerIdx + 200 : check54EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.chat_workspace_no_store_complete",
    "chatWorkspaceNoStoreComplete",
    "52-chat-workspace-no-store.png",
    "/api/threads",
    "/api/activities",
    "/api/goals",
    "/api/feed",
    "/api/ideas",
    "/api/artifacts",
    "/api/routines",
    "/api/settings/memory",
    "/api/threads?archived=bogus",
    "VALIDATION_ERROR",
    "/api/runs/verify-v23-nonexistent",
    "/api/artifacts/verify-v23-nonexistent",
    "/api/routines/verify-v23-nonexistent",
    "no-store",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check54Block.includes(token)) {
      violations.push(
        `[verify-chat-workspace-no-store] scripts/verify-muse.mjs Check 54 must prove authenticated Cache-Control: no-store across Chat & Workspace endpoints and 4xx error responses (${token}).`,
      );
    }
  }
  const check55StartIdx = check54EndIdx;
  const check55MarkerIdx =
    check55StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.editor_markdown_security_and_memory_lifecycle"',
          check55StartIdx,
        );
  const check55EndIdx =
    check55MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.editorMarkdownSecurityAndMemoryLifecycle)",
          check55MarkerIdx,
        );
  const check55Block =
    check55StartIdx !== -1 && check55MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check55StartIdx,
          check55EndIdx === -1 ? check55MarkerIdx + 200 : check55EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.editor_markdown_security_and_memory_lifecycle",
    "editorMarkdownSecurityAndMemoryLifecycle",
    "53-editor-markdown-and-memory-lifecycle.png",
    "verify-v23-editor-security.md",
    "document-editor",
    "document-editor-content",
    "https://example.com/muse-v23-ok",
    "/docs",
    "//evil.com/phish",
    "javascript:alert(1)",
    "mailto:evil@example.com",
    "memory-manager-dialog",
    "memory-create-content",
    "memory-create-submit",
    "memory-pin",
    "memory-edit",
    "memory-edit-content",
    "memory-edit-save",
    "memory-delete",
    "memory-notice",
    "记忆已添加。",
    "记忆已置顶到核心档案。",
    "记忆已更新。",
    "该记忆已永久遗忘。",
    "finally",
  ]) {
    if (!check55Block.includes(token)) {
      violations.push(
        `[verify-editor-markdown-memory] scripts/verify-muse.mjs Check 55 must prove DocumentEditor Markdown sanitization and live Memory lifecycle with localized notices (${token}).`,
      );
    }
  }
  const check55FinallyIdx = check55Block.lastIndexOf("finally");
  const check55FinallyBlock =
    check55FinallyIdx === -1 ? "" : check55Block.slice(check55FinallyIdx);
  for (const cleanupToken of [
    "/api/sandbox/files",
    "/api/sandbox/files/content",
    "/api/memories",
    "timeout: 2_000",
    "404",
  ]) {
    if (!check55FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-editor-markdown-memory] scripts/verify-muse.mjs Check 55 finally block must clean up workspace files and test memories with bounded timeouts and 404 verification (${cleanupToken}).`,
      );
    }
  }
  const check56StartIdx = check55EndIdx;
  const check56MarkerIdx =
    check56StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.document_editor_paste_sanitization"',
          check56StartIdx,
        );
  const check56EndIdx =
    check56MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.documentEditorPasteSanitization)",
          check56MarkerIdx,
        );
  const check56Block =
    check56StartIdx !== -1 && check56MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check56StartIdx,
          check56EndIdx === -1 ? check56MarkerIdx + 200 : check56EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.document_editor_paste_sanitization",
    "documentEditorPasteSanitization",
    "54-document-editor-paste-sanitization.png",
    "verify-v24-paste-security.md",
    "document-editor",
    "document-editor-content",
    "ClipboardEvent",
    "text/html",
    "https://example.com/paste-ok",
    "good-paste-link",
    "javascript:alert(1)",
    "bad-paste-link",
    "__musePasteXss",
    "[onerror]",
    "document-save-button",
    "/api/sandbox/files/content",
    "finally",
    "deleteStatus === 204",
    "getAfterStatus === 404",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check56Block.includes(token)) {
      violations.push(
        `[verify-editor-paste-security] scripts/verify-muse.mjs Check 56 must prove live DocumentEditor paste XSS sanitization and persisted Markdown safety (${token}).`,
      );
    }
  }
  const check56FinallyIdx = check56Block.lastIndexOf("finally");
  const check56FinallyBlock =
    check56FinallyIdx === -1 ? "" : check56Block.slice(check56FinallyIdx);
  for (const cleanupToken of [
    "/api/sandbox/files",
    "/api/sandbox/files/content",
    "document-close",
    "timeout: 2_000",
    "timeout: 5_000",
    "404",
  ]) {
    if (!check56FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-editor-paste-security] scripts/verify-muse.mjs Check 56 finally block must close the editor and clean up the temporary workspace file with bounded timeouts and 404 verification (${cleanupToken}).`,
      );
    }
  }
  const check57StartIdx = check56EndIdx;
  const check57MarkerIdx =
    check57StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.data_export_feed_sanitization_and_api_fallback_no_store"',
          check57StartIdx,
        );
  const check57EndIdx =
    check57MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.dataExportFeedSanitizationAndApiFallbackNoStore)",
          check57MarkerIdx,
        );
  const check57Block =
    check57StartIdx !== -1 && check57MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check57StartIdx,
          check57EndIdx === -1 ? check57MarkerIdx + 200 : check57EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.data_export_feed_sanitization_and_api_fallback_no_store",
    "dataExportFeedSanitizationAndApiFallbackNoStore",
    "55-data-export-and-fallback-no-store.png",
    "/api/verify-v24-nonexistent-route",
    "NOT_FOUND",
    "/api/data/export",
    "no-store",
    "attachment",
    "muse-export.json",
    "sensitiveVerifySecrets",
    "javascript:",
    "data:",
    "settings-nav-data",
    "settings-data-panel",
    "data-export-card",
    "data-memory-card",
    "data-reset-card",
    "finally",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check57Block.includes(token)) {
      violations.push(
        `[verify-data-export-and-fallback-no-store] scripts/verify-muse.mjs Check 57 must prove unknown API 404 fallback no-store and secret-free sanitized Data Controls export (${token}).`,
      );
    }
  }
  const check57FinallyIdx = check57Block.lastIndexOf("finally");
  const check57FinallyBlock =
    check57FinallyIdx === -1 ? "" : check57Block.slice(check57FinallyIdx);
  for (const cleanupToken of ["settings-close", "timeout: 2_000"]) {
    if (!check57FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-data-export-and-fallback-no-store] scripts/verify-muse.mjs Check 57 finally block must close Settings with a bounded timeout (${cleanupToken}).`,
      );
    }
  }
  const check58StartIdx = check57EndIdx;
  const check58MarkerIdx =
    check58StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.proxy_audit_redaction_and_attachment_lifecycle"',
          check58StartIdx,
        );
  const check58EndIdx =
    check58MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.proxyAuditRedactionAndAttachmentLifecycle)",
          check58MarkerIdx,
        );
  const check58Block =
    check58StartIdx !== -1 && check58MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check58StartIdx,
          check58EndIdx === -1 ? check58MarkerIdx + 200 : check58EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.proxy_audit_redaction_and_attachment_lifecycle",
    "proxyAuditRedactionAndAttachmentLifecycle",
    "56-proxy-audit-redaction-and-attachments.png",
    "/api/sentinel/standin-tokens",
    "sendHttpViaProxy",
    "REAL_EXTRA_SECRET_V25",
    "REAL_COOKIE_SECRET_V25",
    "REAL_CSRF_V25",
    "REAL_URL_PASS_V25",
    "sensitiveVerifySecrets",
    "STANDIN_TOKEN_BINDING_VIOLATION",
    "/api/sentinel/audit",
    "[stand-in-token]",
    "[redacted]",
    "/api/threads",
    "/attachments",
    "/raw",
    "nosniff",
    "sandbox; default-src 'none'",
    "hasNoStoreHeader",
    "attachment",
    "ATTACHMENTS_ALREADY_LINKED",
    "finally",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check58Block.includes(token)) {
      violations.push(
        `[verify-proxy-redaction-and-attachments] scripts/verify-muse.mjs Check 58 must prove live Sentinel proxy audit redaction and attachment lifecycle (${token}).`,
      );
    }
  }
  const check58FinallyIdx = check58Block.lastIndexOf("finally");
  const check58FinallyBlock =
    check58FinallyIdx === -1 ? "" : check58Block.slice(check58FinallyIdx);
  for (const cleanupToken of [
    "/api/sentinel/standin-tokens/",
    "/api/threads/",
    "/api/attachments/",
    "/api/sandbox/files",
    "settings-close",
    "timeout: 2_000",
    "timeout: 5_000",
    "404",
  ]) {
    if (!check58FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-proxy-redaction-and-attachments] scripts/verify-muse.mjs Check 58 finally block must close Settings and tear down disposable Stand-in Token, thread, attachment, and Sandbox files with bounded timeouts and 404 verification (${cleanupToken}).`,
      );
    }
  }
  const secretMapIdx = verifyMuseStripped.indexOf("const secretLabelToCheckId =");
  const secretMapSlice =
    secretMapIdx === -1
      ? ""
      : verifyMuseStripped.slice(secretMapIdx, secretMapIdx + 1600);
  for (const secretLabel of [
    "proxy_redaction_standin_token",
    "proxy_redaction_extra_secret",
    "proxy_redaction_cookie_secret",
    "proxy_redaction_csrf_secret",
    "proxy_redaction_url_pass_secret",
  ]) {
    if (!secretMapSlice.includes(secretLabel)) {
      violations.push(
        `[verify-proxy-redaction-and-attachments] scripts/verify-muse.mjs secretLabelToCheckId must map ${secretLabel} to Check 58.`,
      );
    }
  }
  const check59StartIdx = check58EndIdx;
  const check59MarkerIdx =
    check59StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.usage_budget_card_and_feed_provenance_live"',
          check59StartIdx,
        );
  const check59EndIdx =
    check59MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.usageBudgetCardAndFeedProvenanceLive)",
          check59MarkerIdx,
        );
  const check59Block =
    check59StartIdx !== -1 && check59MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check59StartIdx,
          check59EndIdx === -1 ? check59MarkerIdx + 200 : check59EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.usage_budget_card_and_feed_provenance_live",
    "usageBudgetCardAndFeedProvenanceLive",
    "57-usage-budget-and-feed-provenance.png",
    "/api/usage/overview",
    "/api/usage/budgets",
    "settings-nav-general",
    "usage-dashboard",
    "usage-budget-today",
    "usage-budget-month",
    "usage-budget-form",
    "budget-daily",
    "budget-save",
    "usage-notice",
    "预算阈值已保存。",
    "Budget thresholds saved.",
    "/api/feed",
    "/provenance",
    "例程",
    "hasNoStoreHeader",
    "finally",
    "settingsCloseOk === true",
    "deleteStatus === 204",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check59Block.includes(token)) {
      violations.push(
        `[verify-usage-budget-and-feed-provenance] scripts/verify-muse.mjs Check 59 must prove live UsageBudgetCard overview/save roundtrip and Feed provenance Glossary copy (${token}).`,
      );
    }
  }
  const check59FinallyIdx = check59Block.lastIndexOf("finally");
  const check59FinallyBlock =
    check59FinallyIdx === -1 ? "" : check59Block.slice(check59FinallyIdx);
  for (const cleanupToken of [
    "settings-close",
    "timeout: 2_000",
    "/api/usage/budgets",
    "/api/feed/",
    "timeout: 5_000",
    "200",
    "204",
  ]) {
    if (!check59FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-usage-budget-and-feed-provenance] scripts/verify-muse.mjs Check 59 finally block must close Settings, restore budgets, and delete the disposable Feed post with bounded timeouts (${cleanupToken}).`,
      );
    }
  }
  const check66EndIdx = verifyMuseStripped.indexOf(
    "JSON.stringify(evidence.milestone4Live)",
  );
  const check67StartIdx = check66EndIdx;
  const check67MarkerIdx =
    check67StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.status_card_and_message_context_menu_live"',
          check67StartIdx,
        );
  const check67EndIdx =
    check67MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.statusCardAndMessageContextMenu)",
          check67MarkerIdx,
        );
  const check67Block =
    check67StartIdx !== -1 && check67MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check67StartIdx,
          check67EndIdx === -1 ? check67MarkerIdx + 200 : check67EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.status_card_and_message_context_menu_live",
    "statusCardAndMessageContextMenu",
    "63-status-card-and-message-context-menu.png",
    "/api/threads",
    "chat-composer",
    "/clear",
    "对话已清除。",
    "slash-status-card",
    "Model",
    "Total input tokens",
    "Session aggregate input tokens",
    "Context used tokens",
    "Context usage",
    "Usage",
    "message-more-menu",
    "borderRadius",
    "20px",
    "message-context-timestamp",
    "message-menu-more-reactions",
    "message-menu-reply",
    "message-menu-copy",
    "message-menu-share",
    "message-menu-sources",
    "message-menu-delete",
    "回复",
    "复制",
    "共享页面",
    "查看来源",
    "删除消息",
    "message-share-dialog",
    "share-copy-markdown",
    "share-download-html",
    "share-copy-link",
    "message-sources-dialog",
    "message-sources-empty",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check67Block.includes(token)) {
      violations.push(
        `[verify-status-and-message-context-menu] scripts/verify-muse.mjs Check 67 must prove live /clear transcript preservation, /status card, and message context menu with Share and Sources dialogs (${token}).`,
      );
    }
  }
  const check67FinallyIdx = check67Block.lastIndexOf("finally");
  const check67FinallyBlock =
    check67FinallyIdx === -1 ? "" : check67Block.slice(check67FinallyIdx);
  for (const cleanupToken of [
    "/api/threads/",
    "timeout: 2_000",
    "timeout: 5_000",
    "404",
    "page.goto(baseUrl",
  ]) {
    if (!check67FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-status-and-message-context-menu] scripts/verify-muse.mjs Check 67 finally block must close dialogs and delete the disposable side Thread with bounded timeouts and 404 verification (${cleanupToken}).`,
      );
    }
  }
  const check68StartIdx = check67EndIdx;
  const check68MarkerIdx =
    check68StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.composer_focus_and_cross_thread_memory_live"',
          check68StartIdx,
        );
  const check68EndIdx =
    check68MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.composerFocusAndSharedMemory)",
          check68MarkerIdx,
        );
  const check68Block =
    check68StartIdx !== -1 && check68MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check68StartIdx,
          check68EndIdx === -1 ? check68MarkerIdx + 200 : check68EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.composer_focus_and_cross_thread_memory_live",
    "composerFocusAndSharedMemory",
    "64-composer-focus-and-shared-memory.png",
    "/api/memories",
    "category: \"rule\"",
    "pinned: false",
    "/api/threads",
    "chat-composer",
    "activeElement",
    "data-testid",
    "/status",
    "/commands",
    "slash-status-card",
    "chatRequests",
    "role === \"system\"",
    "finally",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check68Block.includes(token)) {
      violations.push(
        `[verify-composer-focus-and-shared-memory] scripts/verify-muse.mjs Check 68 must prove composer focus retention after prompt and slash-command submit plus cross-thread Chinese rule memory injection (${token}).`,
      );
    }
  }
  const check68FinallyIdx = check68Block.lastIndexOf("finally");
  const check68FinallyBlock =
    check68FinallyIdx === -1 ? "" : check68Block.slice(check68FinallyIdx);
  for (const cleanupToken of [
    "/api/threads/",
    "/api/memories/",
    "timeout: 5_000",
    "404",
    "page.goto(baseUrl",
  ]) {
    if (!check68FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-composer-focus-and-shared-memory] scripts/verify-muse.mjs Check 68 finally block must delete the disposable side Thread and temporary Chinese rule Memory with bounded timeouts and 404 verification (${cleanupToken}).`,
      );
    }
  }
  const check69StartIdx = check68EndIdx;
  const check69MarkerIdx =
    check69StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.browser_thread_isolation_and_skills_catalog_live"',
          check69StartIdx,
        );
  const check69EndIdx =
    check69MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.browserThreadIsolationAndSkills)",
          check69MarkerIdx,
        );
  const check69Block =
    check69StartIdx !== -1 && check69MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check69StartIdx,
          check69EndIdx === -1 ? check69MarkerIdx + 200 : check69EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.browser_thread_isolation_and_skills_catalog_live",
    "browserThreadIsolationAndSkills",
    "65-browser-thread-isolation-and-skills.png",
    "/api/browser/state?threadId=",
    "no-store",
    "/api/browser/takeover",
    "/api/browser/release",
    "/api/system-files",
    "Available Muse Skills",
    "browser-task-card",
    "browser-panel",
    "chatRequests",
    "finally",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check69Block.includes(token)) {
      violations.push(
        `[verify-browser-isolation-and-skills] scripts/verify-muse.mjs Check 69 must prove per-thread browser isolation, Skills/workspace catalog no-store hygiene, and zero leaked browser cards (${token}).`,
      );
    }
  }
  const check69FinallyIdx = check69Block.lastIndexOf("finally");
  const check69FinallyBlock =
    check69FinallyIdx === -1 ? "" : check69Block.slice(check69FinallyIdx);
  for (const cleanupToken of [
    "/api/threads/",
    "/api/browser/release",
    "timeout: 5_000",
    "404",
    "page.goto(baseUrl",
  ]) {
    if (!check69FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-browser-isolation-and-skills] scripts/verify-muse.mjs Check 69 finally block must release any Takeover and delete the disposable side Thread with bounded timeouts and 404 verification (${cleanupToken}).`,
      );
    }
  }
  const check70StartIdx = check69EndIdx;
  const check70MarkerIdx =
    check70StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.goals_subgoals_progress_and_library_filter_live"',
          check70StartIdx,
        );
  const check70EndIdx =
    check70MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.goalsSubgoalsAndLibraryFilter)",
          check70MarkerIdx,
        );
  const check70Block =
    check70StartIdx !== -1 && check70MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check70StartIdx,
          check70EndIdx === -1 ? check70MarkerIdx + 200 : check70EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.goals_subgoals_progress_and_library_filter_live",
    "goalsSubgoalsAndLibraryFilter",
    "66-goals-subgoals-and-library-filter.png",
    "/api/goals",
    "/subgoals",
    "/progress",
    "no-store",
    "rail-goals",
    "goal-subgoal-progress",
    "library-filter-documents",
    "library-filter-web",
    "finally",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check70Block.includes(token)) {
      violations.push(
        `[verify-goals-subgoals-and-library-filter] scripts/verify-muse.mjs Check 70 must prove live Goals subgoal/progress no-store APIs and UI plus Library filter switching (${token}).`,
      );
    }
  }
  const check70FinallyIdx = check70Block.lastIndexOf("finally");
  const check70FinallyBlock =
    check70FinallyIdx === -1 ? "" : check70Block.slice(check70FinallyIdx);
  for (const cleanupToken of [
    "/api/goals/",
    "timeout: 5_000",
    "204",
    "404",
    "page.goto(baseUrl",
  ]) {
    if (!check70FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-goals-subgoals-and-library-filter] scripts/verify-muse.mjs Check 70 finally block must delete the disposable Goal with bounded timeouts and verify it is gone (${cleanupToken}).`,
      );
    }
  }
  const check71StartIdx = check70EndIdx;
  const check71MarkerIdx =
    check71StartIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          '"feature.settings_subpages_and_library_sort_live"',
          check71StartIdx,
        );
  const check71EndIdx =
    check71MarkerIdx === -1
      ? -1
      : verifyMuseStripped.indexOf(
          "JSON.stringify(evidence.settingsSubpagesAndLibrarySort)",
          check71MarkerIdx,
        );
  const check71Block =
    check71StartIdx !== -1 && check71MarkerIdx !== -1
      ? verifyMuseStripped.slice(
          check71StartIdx,
          check71EndIdx === -1 ? check71MarkerIdx + 200 : check71EndIdx + 100,
        )
      : "";
  for (const token of [
    "feature.settings_subpages_and_library_sort_live",
    "settingsSubpagesAndLibrarySort",
    "67-settings-subpages-and-library-sort.png",
    "rail-menu",
    "rail-menu-settings",
    "settings-nav-general",
    "general-owner-account-jump",
    "general-subpage-back",
    "passkey-settings-panel",
    "usage-summary",
    "general-open-timezone",
    "owner-timezone-card",
    "rail-library",
    "library-view",
    "library-sort",
    "library-sort-menu",
    "library-sort-name-asc",
    "library-view-list",
    "library-view-grid",
    "library-sort-last-opened",
    "library-select-toggle",
    "library-batch-bar",
    "library-batch-bar-count",
    "library-batch-bar-select-all",
    "library-batch-bar-close",
    "finally",
    "pageErrors.length === 0",
    "consoleErrors.length === 0",
  ]) {
    if (!check71Block.includes(token)) {
      violations.push(
        `[verify-settings-subpages-and-library-sort] scripts/verify-muse.mjs Check 71 must prove live Settings -> General drill-down subpages plus Library sort/view/selection toolbar controls (${token}).`,
      );
    }
  }
  const check71FinallyIdx = check71Block.lastIndexOf("finally");
  const check71FinallyBlock =
    check71FinallyIdx === -1 ? "" : check71Block.slice(check71FinallyIdx);
  for (const cleanupToken of [
    "settings-close",
    "timeout: 5_000",
    "page.goto(baseUrl",
    "chat-composer",
  ]) {
    if (!check71FinallyBlock.includes(cleanupToken)) {
      violations.push(
        `[verify-settings-subpages-and-library-sort] scripts/verify-muse.mjs Check 71 finally block must dismiss any open Settings modal and return to Main Chat with bounded timeouts (${cleanupToken}).`,
      );
    }
  }
}

// 4d-ter. Gmail inbox and full-body reads stay sanitized through Sentinel's email filter.
const emailFilterPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/email-filter.ts",
);
if (!existsSync(emailFilterPath)) {
  violations.push(
    "[gmail-sanitize] Missing packages/control-plane/src/sentinel/email-filter.ts.",
  );
} else {
  const emailFilterSource = readFileSync(emailFilterPath, "utf8");
  for (const fn of ["sanitizeGmailSummary", "sanitizeGmailDetail"]) {
    if (!new RegExp(`export\\s+function\\s+${fn}\\b`).test(emailFilterSource)) {
      violations.push(
        `[gmail-sanitize] sentinel/email-filter.ts must export ${fn}().`,
      );
    }
  }
}
const connectorsRoutesPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/connectors-routes.ts",
);
const googleConnectorRoutesPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/google-connector-routes.ts",
);
if (!existsSync(connectorsRoutesPath) || !existsSync(googleConnectorRoutesPath)) {
  violations.push(
    "[gmail-sanitize] Missing packages/control-plane/src/http/routes/connectors-routes.ts or google-connector-routes.ts.",
  );
} else {
  const connectorsFacade = stripSourceComments(
    readFileSync(connectorsRoutesPath, "utf8"),
  );
  for (const call of [
    "registerGoogleConnectorRoutes(",
    "registerMcpConnectorRoutes(",
  ]) {
    if (!connectorsFacade.includes(call)) {
      violations.push(
        `[gmail-sanitize] connectors-routes.ts must wire ${call}) so connector sub-routers remain mounted.`,
      );
    }
  }
  const googleConnectorRoutes = readFileSync(googleConnectorRoutesPath, "utf8");
  for (const route of [
    "/api/connectors/gmail/inbox",
    "/api/connectors/gmail/messages/:messageId",
  ]) {
    if (!googleConnectorRoutes.includes(route)) {
      violations.push(
        `[gmail-sanitize] google-connector-routes.ts must define ${route}.`,
      );
    }
  }
  const detailStart = googleConnectorRoutes.indexOf(
    '"/api/connectors/gmail/messages/:messageId"',
  );
  const detailEnd =
    detailStart === -1
      ? -1
      : googleConnectorRoutes.indexOf("app.", detailStart + 1);
  const gmailDetailBlock =
    detailStart !== -1
      ? googleConnectorRoutes.slice(
          detailStart,
          detailEnd === -1 ? undefined : detailEnd,
        )
      : "";
  if (
    !gmailDetailBlock.includes("redacted") ||
    !gmailDetailBlock.includes("redactionNotice")
  ) {
    violations.push(
      "[gmail-sanitize] Gmail message detail route handler must expose redacted and redactionNotice fields.",
    );
  }
}
const controlPlaneSrcFiles = walkFiles(
  path.join(REPO_ROOT, "packages/control-plane/src"),
  (p) => /\.ts$/.test(p) && !/\.test\.ts$/.test(p),
);
const controlPlaneSource = controlPlaneSrcFiles
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");
for (const call of ["sanitizeGmailSummary(", "sanitizeGmailDetail("]) {
  if (!controlPlaneSource.includes(call)) {
    violations.push(
      `[gmail-sanitize] packages/control-plane/src must call ${call}) on Gmail reads so OTP codes and reset links cannot leak.`,
    );
  }
}

// 4d-ter-bis. Google Calendar agenda reads exist and sanitize invite text
// through Sentinel's calendar filter so OTP codes and reset links cannot leak
// (Ticket 02 / principle-encode-lessons-in-structure).
const calendarAgendaRoutesPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/connectors-routes.ts",
);
const calendarGoogleRoutesPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/google-connector-routes.ts",
);
if (!existsSync(calendarAgendaRoutesPath) || !existsSync(calendarGoogleRoutesPath)) {
  violations.push(
    "[calendar-agenda] Missing packages/control-plane/src/http/routes/connectors-routes.ts or google-connector-routes.ts.",
  );
} else {
  const calendarFacade = stripSourceComments(
    readFileSync(calendarAgendaRoutesPath, "utf8"),
  );
  if (!calendarFacade.includes("registerGoogleConnectorRoutes(")) {
    violations.push(
      "[calendar-agenda] connectors-routes.ts must invoke registerGoogleConnectorRoutes() so calendar routes remain mounted.",
    );
  }
  const calendarGoogleSource = readFileSync(calendarGoogleRoutesPath, "utf8");
  const calendarStart = calendarGoogleSource.indexOf(
    '"/api/connectors/calendar/events"',
  );
  const calendarEnd =
    calendarStart === -1
      ? -1
      : calendarGoogleSource.indexOf("app.", calendarStart + 1);
  const calendarRouteBlock =
    calendarStart !== -1
      ? calendarGoogleSource.slice(
          calendarStart,
          calendarEnd === -1 ? undefined : calendarEnd,
        )
      : "";
  if (calendarStart === -1) {
    violations.push(
      "[calendar-agenda] google-connector-routes.ts must define GET /api/connectors/calendar/events.",
    );
  }
  if (!calendarRouteBlock.includes("sanitizeCalendarEvent(")) {
    violations.push(
      "[calendar-agenda] google-connector-routes.ts calendar agenda route must invoke sanitizeCalendarEvent().",
    );
  }
}
const calendarServicePath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/connectors/service.ts",
);
if (
  !existsSync(calendarServicePath) ||
  !readFileSync(calendarServicePath, "utf8").includes("sanitizeCalendarEvent(")
) {
  violations.push(
    "[calendar-agenda] connectors/service.ts listCalendarEvents() must invoke sanitizeCalendarEvent() so both HTTP routes and Agent tools redact calendar secrets.",
  );
}
const calendarFilterPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/email-filter.ts",
);
if (
  !existsSync(calendarFilterPath) ||
  !/export\s+function\s+sanitizeCalendarEvent\b/.test(
    readFileSync(calendarFilterPath, "utf8"),
  )
) {
  violations.push(
    "[calendar-agenda] sentinel/email-filter.ts must export sanitizeCalendarEvent() so calendar invite secrets are redacted.",
  );
}

// 4d-quater. Untrusted external tool outputs pass through the deterministic
// prompt-injection guard and Run taint escalation (Ticket 01 /
// principle-encode-lessons-in-structure).
const promptInjectionPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/prompt-injection.ts",
);
if (!existsSync(promptInjectionPath)) {
  violations.push(
    "[sentinel-prompt-injection] Missing packages/control-plane/src/sentinel/prompt-injection.ts.",
  );
} else {
  const promptInjectionSource = readFileSync(promptInjectionPath, "utf8");
  for (const fn of [
    "detectPromptInjection",
    "isUntrustedOutputTool",
    "wrapUntrustedToolOutput",
  ]) {
    if (!new RegExp(`export\\s+function\\s+${fn}\\b`).test(promptInjectionSource)) {
      violations.push(
        `[sentinel-prompt-injection] sentinel/prompt-injection.ts must export ${fn}().`,
      );
    }
  }
  const wrapBody = extractMethodBody(
    stripSourceComments(promptInjectionSource),
    /export\s+function\s+wrapUntrustedToolOutput\s*\([^)]*\)\s*(?::[^{]+)?\{/,
  );
  if (!wrapBody) {
    violations.push(
      "[sentinel-prompt-injection] Could not parse wrapUntrustedToolOutput() body in sentinel/prompt-injection.ts.",
    );
  } else {
    const hasBoundaryEscape =
      /\.replace\(\s*\/(?:\\\/|[^/\n])*untrusted_tool_output\\b(?:\\\/|[^/\n])*\/[a-z]*\s*,[\s\S]*?&lt;/.test(
        wrapBody,
      );
    if (!hasBoundaryEscape) {
      violations.push(
        "[sentinel-prompt-injection] wrapUntrustedToolOutput() must escape <untrusted_tool_output> boundary tags to &lt;.",
      );
    }
    const inputContentReturns = wrapBody.match(/\breturn\s+input\.content\b/g) ?? [];
    if (
      !/if\s*\(\s*!input\.detection\.detected\s*\)\s*return\s+input\.content\s*;/.test(
        wrapBody,
      ) ||
      inputContentReturns.length !== 1
    ) {
      violations.push(
        "[sentinel-prompt-injection] wrapUntrustedToolOutput() must return input.content only when !input.detection.detected (no secondary early-return bypass).",
      );
    }
    if (/\binput\.content\.(?:startsWith|endsWith)\s*\(/.test(wrapBody)) {
      violations.push(
        "[sentinel-prompt-injection] wrapUntrustedToolOutput() must never short-circuit on input.content.startsWith()/endsWith() because untrusted content can spoof wrapper prefix/suffix tags.",
      );
    }
  }
}
const promptInjectionSharedPath = path.join(
  REPO_ROOT,
  "packages/shared/src/sentinel-reasons.ts",
);
if (!existsSync(promptInjectionSharedPath)) {
  violations.push(
    "[sentinel-prompt-injection] Missing packages/shared/src/sentinel-reasons.ts.",
  );
} else {
  const sharedSentinelSource = readFileSync(promptInjectionSharedPath, "utf8");
  const codesStart = sharedSentinelSource.indexOf(
    "export const SENTINEL_REASON_CODES",
  );
  const codesEnd =
    codesStart === -1
      ? -1
      : sharedSentinelSource.indexOf("] as const", codesStart);
  const codesBlock =
    codesStart !== -1 && codesEnd !== -1
      ? sharedSentinelSource.slice(codesStart, codesEnd)
      : "";
  if (!codesBlock.includes('"prompt_injection_detected"')) {
    violations.push(
      '[sentinel-prompt-injection] SENTINEL_REASON_CODES must include "prompt_injection_detected".',
    );
  }
  const templatesStart = sharedSentinelSource.indexOf(
    "export const SENTINEL_REASON_TEMPLATES",
  );
  const templatesEnd =
    templatesStart === -1
      ? -1
      : sharedSentinelSource.indexOf("};", templatesStart);
  const templatesBlock =
    templatesStart !== -1 && templatesEnd !== -1
      ? sharedSentinelSource.slice(templatesStart, templatesEnd)
      : "";
  if (!templatesBlock.includes("prompt_injection_detected:")) {
    violations.push(
      "[sentinel-prompt-injection] SENTINEL_REASON_TEMPLATES must define prompt_injection_detected.",
    );
  }
}
const promptInjectionTaintPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/taint.ts",
);
if (!existsSync(promptInjectionTaintPath)) {
  violations.push(
    "[sentinel-prompt-injection] Missing packages/control-plane/src/sentinel/taint.ts.",
  );
} else {
  const taintSource = readFileSync(promptInjectionTaintPath, "utf8");
  const taintStart = taintSource.indexOf("export const RUN_TAINT_SOURCES");
  const taintEnd =
    taintStart === -1 ? -1 : taintSource.indexOf("] as const", taintStart);
  const taintBlock =
    taintStart !== -1 && taintEnd !== -1
      ? taintSource.slice(taintStart, taintEnd)
      : "";
  if (!taintBlock.includes('"prompt_injection_detected"')) {
    violations.push(
      '[sentinel-prompt-injection] RUN_TAINT_SOURCES must include "prompt_injection_detected".',
    );
  }
}
const promptInjectionToolExecutionPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/chat/tool-execution.ts",
);
if (!existsSync(promptInjectionToolExecutionPath)) {
  violations.push(
    "[sentinel-prompt-injection] Missing packages/control-plane/src/chat/tool-execution.ts.",
  );
} else {
  const toolExecutionSource = readFileSync(
    promptInjectionToolExecutionPath,
    "utf8",
  );
  for (const call of [
    "isUntrustedOutputTool(",
    "detectPromptInjection(",
    "wrapUntrustedToolOutput(",
    "prompt_injection_detected",
    "this.audit.append(",
  ]) {
    if (!toolExecutionSource.includes(call)) {
      violations.push(
        `[sentinel-prompt-injection] packages/control-plane/src/chat/tool-execution.ts must wire ${call} for untrusted tool scanning, taint escalation, and security audit logging.`,
      );
    }
  }
  const guardUntrustedBody = extractMethodBody(
    stripSourceComments(toolExecutionSource),
    /\bprivate\s+guardUntrustedContent\s*\([^)]*\)\s*(?::\s*(?:\{[^}]*\}|[^{]+)\s*)?\{/,
  );
  if (
    !guardUntrustedBody ||
    !toolExecutionSource.includes("preScannedDetection") ||
    !/this\.recordPromptInjection\s*\(\s*input\s*,\s*preScannedDetection\s*\)/.test(
      guardUntrustedBody,
    )
  ) {
    violations.push(
      "[sentinel-prompt-injection] tool-execution.ts guardUntrustedContent() must accept preScannedDetection and record taint/audit via this.recordPromptInjection(input, preScannedDetection) for pre-fenced takeover sync payloads.",
    );
  }
}
const takeoverBrowserHelpersPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/chat/takeover-browser-helpers.ts",
);
if (!existsSync(takeoverBrowserHelpersPath)) {
  violations.push(
    "[sentinel-prompt-injection] Missing packages/control-plane/src/chat/takeover-browser-helpers.ts.",
  );
} else {
  const takeoverHelpersSource = stripSourceComments(
    readFileSync(takeoverBrowserHelpersPath, "utf8"),
  );
  const buildSyncBody = extractMethodBody(
    takeoverHelpersSource,
    /export\s+function\s+buildTakeoverSyncPayload\s*\([^)]*\)\s*(?::[^{]+)?\{/,
  );
  if (
    !buildSyncBody ||
    !buildSyncBody.includes("detectPromptInjection(") ||
    !buildSyncBody.includes("wrapUntrustedToolOutput(") ||
    !buildSyncBody.includes("injectionDetection")
  ) {
    violations.push(
      "[sentinel-prompt-injection] takeover-browser-helpers.ts buildTakeoverSyncPayload() must scan with detectPromptInjection(), fence with wrapUntrustedToolOutput(), and return injectionDetection.",
    );
  }
}
const takeoverBrowserOpsPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/chat/takeover-browser-ops.ts",
);
if (!existsSync(takeoverBrowserOpsPath)) {
  violations.push(
    "[sentinel-prompt-injection] Missing packages/control-plane/src/chat/takeover-browser-ops.ts.",
  );
} else {
  const takeoverOpsSource = stripSourceComments(
    readFileSync(takeoverBrowserOpsPath, "utf8"),
  );
  if (
    !/import\s*\{[^}]*\bbuildTakeoverSyncPayload\b[^}]*\}\s*from\s*["']\.\/takeover-browser-helpers\.js["']/.test(
      takeoverOpsSource,
    ) ||
    !/export\s*\{[^}]*\bbuildTakeoverSyncPayload\b[^}]*\}\s*from\s*["']\.\/takeover-browser-helpers\.js["']/.test(
      takeoverOpsSource,
    ) ||
    !/storePendingSync\([^,]+,\s*buildTakeoverSyncPayload\(/.test(
      takeoverOpsSource,
    )
  ) {
    violations.push(
      "[sentinel-prompt-injection] takeover-browser-ops.ts must import/re-export buildTakeoverSyncPayload from ./takeover-browser-helpers.js and pass buildTakeoverSyncPayload() into storePendingSync().",
    );
  }
}
const takeoverControllerPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/chat/takeover-controller.ts",
);
if (!existsSync(takeoverControllerPath)) {
  violations.push(
    "[sentinel-prompt-injection] Missing packages/control-plane/src/chat/takeover-controller.ts.",
  );
} else {
  const takeoverControllerSource = stripSourceComments(
    readFileSync(takeoverControllerPath, "utf8"),
  );
  if (
    !/injectionDetection\s*:\s*sync\.injectionDetection\b/.test(
      takeoverControllerSource,
    )
  ) {
    violations.push(
      "[sentinel-prompt-injection] takeover-controller.ts must forward injectionDetection: sync.injectionDetection into insertToolResultMessage() so takeover sync taint/audit runs once.",
    );
  }
}
const orchestratorSourceForPi = readFileSync(
  path.join(REPO_ROOT, "packages/control-plane/src/chat/orchestrator.ts"),
  "utf8",
);
if (!/\baudit\s*:\s*this\.sentinel\.audit\b/.test(orchestratorSourceForPi)) {
  violations.push(
    "[sentinel-prompt-injection] packages/control-plane/src/chat/orchestrator.ts must wire audit: this.sentinel.audit into ToolExecutionService.",
  );
}

// 4d-quinquies. Sentinel audit filtering and posture summary stay validated at the
// HTTP seam and SQL-aggregated instead of loading every row into JavaScript
// (Ticket 01 / principle-encode-lessons-in-structure).
const sharedAuditSentinelPath = path.join(
  REPO_ROOT,
  "packages/shared/src/sentinel.ts",
);
const sentinelAuditServicePath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/audit-service.ts",
);
const sentinelRoutesPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/sentinel-routes.ts",
);
const sentinelAuditRoutesPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/sentinel-audit-routes.ts",
);
const sentinelSecurityRoutesPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/http/routes/sentinel-security-routes.ts",
);
if (!existsSync(sharedAuditSentinelPath)) {
  violations.push("[sentinel-audit-filter] Missing packages/shared/src/sentinel.ts.");
} else {
  const sharedAuditSentinelSource = readFileSync(
    sharedAuditSentinelPath,
    "utf8",
  );
  if (!/export\s+const\s+AUDIT_SOURCES\b/.test(sharedAuditSentinelSource)) {
    violations.push(
      "[sentinel-audit-filter] packages/shared/src/sentinel.ts must export AUDIT_SOURCES for validated audit source filtering.",
    );
  }
  if (!/export\s+interface\s+AuditLogSummaryDto\b/.test(sharedAuditSentinelSource)) {
    violations.push(
      "[sentinel-audit-filter] packages/shared/src/sentinel.ts must export AuditLogSummaryDto for audit posture counts.",
    );
  }
}
if (!existsSync(sentinelAuditServicePath)) {
  violations.push(
    "[sentinel-audit-filter] Missing packages/control-plane/src/sentinel/audit-service.ts.",
  );
} else {
  const auditServiceSource = stripSourceComments(
    readFileSync(sentinelAuditServicePath, "utf8"),
  );
  for (const token of [
    "query.source",
    "query.reasonCode",
    "eq(sentinelAuditLogs.source",
    "eq(sentinelAuditLogs.reasonCode",
    "count(*)",
    "sum(case when",
    "promptInjection",
  ]) {
    if (!auditServiceSource.includes(token)) {
      violations.push(
        `[sentinel-audit-filter] sentinel/audit-service.ts must keep audit filtering and SQL posture aggregation (${token}).`,
      );
    }
  }
  if (/\.all\(\)\s*\.length/.test(auditServiceSource)) {
    violations.push(
      "[sentinel-audit-filter] sentinel/audit-service.ts must compute audit totals with SQL count(*) aggregation instead of loading rows via .all().length.",
    );
  }
}
if (
  !existsSync(sentinelRoutesPath) ||
  !existsSync(sentinelAuditRoutesPath) ||
  !existsSync(sentinelSecurityRoutesPath)
) {
  violations.push(
    "[sentinel-audit-filter] Missing packages/control-plane/src/http/routes/sentinel-routes.ts, sentinel-audit-routes.ts, or sentinel-security-routes.ts.",
  );
} else {
  const sentinelRoutesSource = stripSourceComments(
    readFileSync(sentinelRoutesPath, "utf8"),
  );
  for (const call of [
    "registerSentinelAuditRoutes(",
    "registerSentinelSecurityRoutes(",
  ]) {
    if (!sentinelRoutesSource.includes(call)) {
      violations.push(
        `[sentinel-audit-filter] sentinel-routes.ts must wire ${call}) so Sentinel sub-routers remain mounted.`,
      );
    }
  }
  const sentinelAuditRoutesSource = stripSourceComments(
    readFileSync(sentinelAuditRoutesPath, "utf8"),
  );
  for (const token of [
    "AUDIT_SOURCES",
    "SENTINEL_REASON_CODES",
    "VALIDATION_ERROR",
  ]) {
    if (!sentinelAuditRoutesSource.includes(token)) {
      violations.push(
        `[sentinel-audit-filter] sentinel-audit-routes.ts must validate audit filters (${token}).`,
      );
    }
  }
  if (
    !/query\(\s*["']source["']\s*\)/.test(sentinelAuditRoutesSource) ||
    !/query\(\s*["']reasonCode["']\s*\)/.test(sentinelAuditRoutesSource)
  ) {
    violations.push(
      "[sentinel-audit-filter] GET /api/sentinel/audit must read source and reasonCode query parameters.",
    );
  }
}

// 4d-quinquies-bis. Sentinel audit export stays validated, bounded, and
// formula-safe at the HTTP seam and helper module
// (Ticket 01 / principle-encode-lessons-in-structure).
const sentinelAuditExportPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/audit-export.ts",
);
if (!existsSync(sentinelAuditExportPath)) {
  violations.push(
    "[sentinel-audit-export] Missing packages/control-plane/src/sentinel/audit-export.ts.",
  );
} else {
  const auditExportSource = stripSourceComments(
    readFileSync(sentinelAuditExportPath, "utf8"),
  );
  if (!/export\s+const\s+AUDIT_EXPORT_FORMATS\b/.test(auditExportSource)) {
    violations.push(
      "[sentinel-audit-export] sentinel/audit-export.ts must export AUDIT_EXPORT_FORMATS for json/csv export validation.",
    );
  }
  for (const fn of [
    "sanitizeCsvCell",
    "serializeAuditExportCsv",
    "serializeAuditExportJson",
  ]) {
    if (!new RegExp(`export\\s+function\\s+${fn}\\b`).test(auditExportSource)) {
      violations.push(
        `[sentinel-audit-export] sentinel/audit-export.ts must export ${fn}().`,
      );
    }
  }
  const formulaRegexMatch = auditExportSource.match(
    /CSV_FORMULA_TRIGGER\s*=\s*(\/[^;\n]+\/)/,
  );
  const formulaPattern = formulaRegexMatch?.[1] ?? "";
  if (
    !formulaPattern.includes("\\s") ||
    !formulaPattern.includes("\\t") ||
    !formulaPattern.includes("\\r") ||
    !formulaPattern.includes("\\n") ||
    !formulaPattern.includes("=+\\-@") ||
    !auditExportSource.includes("CSV_FORMULA_TRIGGER.test(raw)") ||
    !auditExportSource.includes("'${raw}")
  ) {
    violations.push(
      "[sentinel-audit-export] sanitizeCsvCell() must neutralize OWASP CSV formula prefixes (=, +, -, @, leading whitespace/control chars, tab, CR, LF) with a leading apostrophe before RFC 4180 quoting.",
    );
  }
}
if (!existsSync(sentinelRoutesPath) || !existsSync(sentinelAuditRoutesPath)) {
  violations.push(
    "[sentinel-audit-export] Missing packages/control-plane/src/http/routes/sentinel-routes.ts or sentinel-audit-routes.ts.",
  );
} else {
  const sentinelFacadeForExport = stripSourceComments(
    readFileSync(sentinelRoutesPath, "utf8"),
  );
  if (!sentinelFacadeForExport.includes("registerSentinelAuditRoutes(")) {
    violations.push(
      "[sentinel-audit-export] sentinel-routes.ts must invoke registerSentinelAuditRoutes() so audit export remains mounted.",
    );
  }
  const exportRoutesSource = stripSourceComments(
    readFileSync(sentinelAuditRoutesPath, "utf8"),
  );
  for (const token of [
    "/api/sentinel/audit/export",
    "AUDIT_EXPORT_FORMATS",
    "VALIDATION_ERROR",
    "serializeAuditExportCsv",
    "serializeAuditExportJson",
  ]) {
    if (!exportRoutesSource.includes(token)) {
      violations.push(
        `[sentinel-audit-export] sentinel-audit-routes.ts must expose validated audit export (${token}).`,
      );
    }
  }
  if (
    !/content-disposition/i.test(exportRoutesSource) ||
    !/no-store/.test(exportRoutesSource)
  ) {
    violations.push(
      "[sentinel-audit-export] GET /api/sentinel/audit/export must set Content-Disposition: attachment and Cache-Control: no-store.",
    );
  }
}
if (!existsSync(sentinelAuditServicePath)) {
  violations.push(
    "[sentinel-audit-export] Missing packages/control-plane/src/sentinel/audit-service.ts.",
  );
} else {
  const auditExportServiceSource = stripSourceComments(
    readFileSync(sentinelAuditServicePath, "utf8"),
  );
  const exportEntriesBody = extractMethodBody(
    auditExportServiceSource,
    /\bexportEntries\s*\([^)]*\)[^{]*\{/,
  );
  if (
    !exportEntriesBody ||
    !/maxLimit\s*:\s*1000\b/.test(exportEntriesBody)
  ) {
    violations.push(
      "[sentinel-audit-export] AuditService must expose exportEntries() with a bounded 1000-row export window (maxLimit: 1000).",
    );
  }
}

// 4d-sexies. Sentinel policy dry-run simulation stays validated at the HTTP seam
// and strictly zero-side-effect in the service (Ticket 01 / principle-encode-lessons-in-structure).
function extractMethodBody(source, signatureRe) {
  const REGEX_PRECEDING_KEYWORDS = new Set([
    "return",
    "case",
    "throw",
    "in",
    "instanceof",
    "typeof",
    "void",
    "delete",
    "new",
    "else",
    "do",
    "of",
    "yield",
    "await",
    "export",
    "default",
  ]);
  const CONTROL_FLOW_PAREN_KEYWORDS = new Set(["if", "while", "for", "with"]);

  const match = signatureRe.exec(source);
  if (!match) return "";
  const open = match.index + match[0].length - 1;
  if (source[open] !== "{") return "";

  const prevNonWsChar = (index) => {
    for (let j = index - 1; j >= open; j -= 1) {
      if (!/\s/.test(source[j])) return source[j];
    }
    return "";
  };

  let depth = 0;
  let quote = null;
  let inTemplate = false;
  const templateBraceDepths = [];
  const parenStack = [];
  let canStartRegex = true;
  let lastWord = "";

  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];

    if (quote) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
        canStartRegex = false;
        lastWord = "";
      }
      continue;
    }

    if (inTemplate) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === "`") {
        inTemplate = false;
        canStartRegex = false;
        lastWord = "";
        continue;
      }
      if (ch === "$" && next === "{") {
        inTemplate = false;
        depth += 1;
        templateBraceDepths.push(depth);
        canStartRegex = true;
        lastWord = "";
        i += 1;
      }
      continue;
    }

    if (/\s/.test(ch)) {
      continue;
    }

    if (ch === "/") {
      if (next === "/") {
        i += 2;
        while (i < source.length && source[i] !== "\n" && source[i] !== "\r") {
          i += 1;
        }
        continue;
      }
      if (next === "*") {
        const end = source.indexOf("*/", i + 2);
        i = end === -1 ? source.length : end + 1;
        continue;
      }
      const prevNonWs = prevNonWsChar(i);
      const isJsxClosingTag =
        next === ">" ||
        (prevNonWs === "<" &&
          /^[A-Za-z_$][\w$.-]*\s*>/.test(source.slice(i + 1, i + 64)));
      if (isJsxClosingTag) {
        canStartRegex = false;
        lastWord = "";
        continue;
      }
      if (canStartRegex) {
        let inCharClass = false;
        let closed = false;
        for (i += 1; i < source.length; i += 1) {
          const rch = source[i];
          if (rch === "\\") {
            if (
              i + 1 < source.length &&
              source[i + 1] !== "\n" &&
              source[i + 1] !== "\r"
            ) {
              i += 1;
            }
            continue;
          }
          if (rch === "\n" || rch === "\r") {
            break;
          }
          if (inCharClass) {
            if (rch === "]") inCharClass = false;
            continue;
          }
          if (rch === "[") {
            inCharClass = true;
            continue;
          }
          if (rch === "/") {
            closed = true;
            break;
          }
        }
        if (closed) {
          while (i + 1 < source.length && /[a-zA-Z]/.test(source[i + 1])) {
            i += 1;
          }
        }
        canStartRegex = false;
        lastWord = "";
        continue;
      }
      if (next === "=") {
        i += 1;
      }
      canStartRegex = true;
      lastWord = "";
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      lastWord = "";
      continue;
    }
    if (ch === "`") {
      inTemplate = true;
      lastWord = "";
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i + 1 < source.length && /[A-Za-z0-9_$]/.test(source[i + 1])) {
        i += 1;
      }
      const word = source.slice(start, i + 1);
      if (prevNonWsChar(start) === ".") {
        canStartRegex = false;
        lastWord = "";
      } else {
        canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
        lastWord = word;
      }
      continue;
    }

    if (/[0-9]/.test(ch)) {
      while (i + 1 < source.length && /[0-9A-Za-z_$.]/.test(source[i + 1])) {
        i += 1;
      }
      canStartRegex = false;
      lastWord = "";
      continue;
    }

    if (ch === "{") {
      depth += 1;
      canStartRegex = true;
      lastWord = "";
      continue;
    }
    if (ch === "}") {
      if (
        templateBraceDepths.length > 0 &&
        templateBraceDepths[templateBraceDepths.length - 1] === depth
      ) {
        templateBraceDepths.pop();
        depth -= 1;
        inTemplate = true;
        lastWord = "";
        continue;
      }
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
      canStartRegex = true;
      lastWord = "";
      continue;
    }
    if (ch === "(") {
      parenStack.push(CONTROL_FLOW_PAREN_KEYWORDS.has(lastWord));
      canStartRegex = true;
      lastWord = "";
      continue;
    }
    if (ch === ")") {
      canStartRegex = parenStack.length > 0 ? parenStack.pop() : false;
      lastWord = "";
      continue;
    }
    if (ch === "]") {
      canStartRegex = false;
      lastWord = "";
      continue;
    }
    if ((ch === "+" && next === "+") || (ch === "-" && next === "-")) {
      i += 1;
      canStartRegex = false;
      lastWord = "";
      continue;
    }

    if (ch === "!") {
      lastWord = "";
      continue;
    }

    canStartRegex = ch !== ".";
    lastWord = "";
  }
  return "";
}

// 4d-septies. Built-in self-test verifying extractMethodBody() safely handles
// JS regex literals, character classes, escapes, division, templates, comments, and JSX.
{
  const parserSig = /\b(?:function\s+)?sample\s*\([^)]*\)\s*\{/;
  const parserFixtures = [
    {
      name: "regex literals with braces",
      source:
        "function sample(s) { return /\\}/g.test(s) && /\\d{1,3}/.test(s) && /\\{foo\\}/.test(s); } const trailing = 1;",
      expectedEnd: "&& /\\{foo\\}/.test(s); }",
    },
    {
      name: "regex literals with quotes",
      source:
        "function sample(s) { return /['\"`]/g.test(s); } const trailing = 2;",
      expectedEnd: "/['\"`]/g.test(s); }",
    },
    {
      name: "regex character class with slash, brace, quotes, and escaped bracket",
      source:
        "function sample(s) { return /[a/b}'\"}\\]]/g.test(s); } const trailing = 3;",
      expectedEnd: "/[a/b}'\"}\\]]/g.test(s); }",
    },
    {
      name: "escaped backslash before slash and escaped slash inside regex",
      source:
        "function sample(s) { const a = /\\\\/; const b = /<\\/?untrusted_tool_output\\b[^>]*>/gi; return a.test(s) || b.test(s); } const trailing = 4;",
      expectedEnd: "return a.test(s) || b.test(s); }",
    },
    {
      name: "division operators followed by regex with closing brace",
      source:
        "function sample(a, b, arr, obj) { let i = 1; const x = a / b; const y = (a + b) / 2; const z = arr[0] / 3; const w = i++ / 2; const p = obj.return / 2; return /}/.test(String(x + y + z + w + p)); } const trailing = 5;",
      expectedEnd: "return /}/.test(String(x + y + z + w + p)); }",
    },
    {
      name: "control-flow condition paren and keywords preceding regex",
      source:
        "function sample(s, ok) { if (ok) /}/.test(s); return ok ? /{/ : /}/; } const trailing = 6;",
      expectedEnd: "return ok ? /{/ : /}/; }",
    },
    {
      name: "template literal nested interpolation with regex and comments with braces",
      source:
        "function sample(s) { /* } */ // }\n return `pre ${s.replace(/['\"}]/g, \"\")} ${`in ${s.replace(/\\{/g, \"\")}`}`; } const trailing = 7;",
      expectedEnd: "}`; }",
    },
    {
      name: "JSX closing tags not misparsed as regex start",
      source:
        "function sample(a) { return <div>{a}</div>; } const trailing = 8;",
      expectedEnd: "return <div>{a}</div>; }",
    },
    {
      name: "JSX self-closing tag after expression prop not misparsed as regex start",
      source:
        "function sample(ok) { return <div>{ok ? <Icon size={16} /> : null}</div>; } const trailing = 9;",
      expectedEnd: "return <div>{ok ? <Icon size={16} /> : null}</div>; }",
    },
    {
      name: "TypeScript postfix non-null assertion before division",
      source:
        "function sample(a) { const x = a! / 2; const y = !/}/.test(String(x)); return y; } const trailing = 10;",
      expectedEnd: "return y; }",
    },
    {
      name: "stripSourceComments preserves strings and regexes containing comment markers",
      source: stripSourceComments(
        'function sample(s) { const a = "foo // bar}"; const b = "/api/*keep*/"; return /[//]}/.test(s + a + b); } const trailing = 11;',
      ),
      expectedEnd: "return /[//]}/.test(s + a + b); }",
    },
  ];
  for (const fixture of parserFixtures) {
    const body = extractMethodBody(fixture.source, parserSig);
    if (!body || body.includes("trailing") || !body.endsWith(fixture.expectedEnd)) {
      violations.push(
        `[guard-parser] extractMethodBody() failed fixture "${fixture.name}" (got ${JSON.stringify(body)}).`,
      );
    }
  }
}
const sentinelSimulateServicePath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/service.ts",
);
const sentinelSimulatorHelperPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/sentinel-simulator.ts",
);
if (!existsSync(sharedAuditSentinelPath)) {
  violations.push("[sentinel-simulator] Missing packages/shared/src/sentinel.ts.");
} else {
  const sharedSimulatorSentinelSource = stripSourceComments(
    readFileSync(sharedAuditSentinelPath, "utf8"),
  );
  if (!/export\s+const\s+SENTINEL_SIMULATE_TAINT_MODES\b/.test(sharedSimulatorSentinelSource)) {
    violations.push(
      "[sentinel-simulator] packages/shared/src/sentinel.ts must export SENTINEL_SIMULATE_TAINT_MODES.",
    );
  }
  if (!/export\s+const\s+sentinelSimulateRequestSchema\b/.test(sharedSimulatorSentinelSource)) {
    violations.push(
      "[sentinel-simulator] packages/shared/src/sentinel.ts must export sentinelSimulateRequestSchema.",
    );
  }
}
if (!existsSync(sentinelSimulateServicePath)) {
  violations.push(
    "[sentinel-simulator] Missing packages/control-plane/src/sentinel/service.ts.",
  );
} else {
  const simulateServiceSource = stripSourceComments(
    readFileSync(sentinelSimulateServicePath, "utf8"),
  );
  const simulateBody = extractMethodBody(
    simulateServiceSource,
    /^\s*simulate\s*\([^)]*\)\s*(?::[^{]+)?\{/m,
  );
  if (!simulateBody) {
    violations.push(
      "[sentinel-simulator] sentinel/service.ts must implement SentinelService.simulate().",
    );
  } else {
    const forbiddenMutationRe =
      /\b(?:audit\.append|evaluateAndAudit|approvals\.(?:create|decide|expireDue|cancelPendingForRun)|taint\.(?:mark|clear)|markRunTainted|policies\.(?:create|update|delete|reorder|rememberAllowRule|rememberSiteAllowRule)|db\.(?:insert|update|delete))\s*\(/;
    const forbiddenMatch = forbiddenMutationRe.exec(simulateBody);
    if (forbiddenMatch) {
      violations.push(
        `[sentinel-simulator] SentinelService.simulate() must stay read-only and never invoke mutating call ${forbiddenMatch[0].trim()}.`,
      );
    }
    if (simulateBody.includes("runPolicySimulation(")) {
      if (!existsSync(sentinelSimulatorHelperPath)) {
        violations.push(
          "[sentinel-simulator] Missing packages/control-plane/src/sentinel/sentinel-simulator.ts delegated by SentinelService.simulate().",
        );
      } else {
        const simulatorHelperSource = stripSourceComments(
          readFileSync(sentinelSimulatorHelperPath, "utf8"),
        );
        const helperForbiddenMatch = forbiddenMutationRe.exec(simulatorHelperSource);
        if (helperForbiddenMatch) {
          violations.push(
            `[sentinel-simulator] sentinel-simulator.ts must stay read-only and never invoke mutating call ${helperForbiddenMatch[0].trim()}.`,
          );
        }
      }
    }
  }
}
if (!existsSync(sentinelRoutesPath) || !existsSync(sentinelAuditRoutesPath)) {
  violations.push(
    "[sentinel-simulator] Missing packages/control-plane/src/http/routes/sentinel-routes.ts or sentinel-audit-routes.ts.",
  );
} else {
  const sentinelFacadeForSimulate = stripSourceComments(
    readFileSync(sentinelRoutesPath, "utf8"),
  );
  if (!sentinelFacadeForSimulate.includes("registerSentinelAuditRoutes(")) {
    violations.push(
      "[sentinel-simulator] sentinel-routes.ts must invoke registerSentinelAuditRoutes() so policy simulator remains mounted.",
    );
  }
  const simulateRoutesSource = stripSourceComments(
    readFileSync(sentinelAuditRoutesPath, "utf8"),
  );
  for (const token of ["/api/sentinel/simulate", "sentinelSimulateRequestSchema"]) {
    if (!simulateRoutesSource.includes(token)) {
      violations.push(
        `[sentinel-simulator] sentinel-audit-routes.ts must expose POST /api/sentinel/simulate validated by sentinelSimulateRequestSchema (${token}).`,
      );
    }
  }
}

// 4e. Sentinel failure-closed boundaries stay explicit in source:
// run identity comes from validated server-side active runs, never an unvalidated header,
// and loopback trust never uses an unbounded 127.* prefix match.
const sentinelProxyPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/proxy.ts",
);
const appSourcePath = path.join(REPO_ROOT, "packages/control-plane/src/app.ts");
const sentinelDir = path.join(REPO_ROOT, "packages/control-plane/src/sentinel");
const sentinelSourceFiles = walkFiles(sentinelDir, (p) => /\.ts$/.test(p));
if (!existsSync(sentinelProxyPath)) {
  violations.push("[sentinel-proxy] Missing packages/control-plane/src/sentinel/proxy.ts.");
} else {
  const combinedSentinelSource = sentinelSourceFiles
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  if (!/\bresolveActiveRunId\b/.test(combinedSentinelSource)) {
    violations.push(
      "[sentinel-proxy] packages/control-plane/src/sentinel must support resolveActiveRunId so proxy run identity is resolved server-side.",
    );
  }
  const isRunActiveChecks = combinedSentinelSource.match(/\bisRunActive\s*\(/g)?.length ?? 0;
  if (isRunActiveChecks < 2) {
    violations.push(
      "[sentinel-proxy] packages/control-plane/src/sentinel must validate resolved, token, and header run ids through SentinelService.isRunActive().",
    );
  }
  if (!/delete\s+[A-Za-z_$][\w$]*\[\s*RUN_ID_HEADER\s*\]/.test(combinedSentinelSource)) {
    violations.push(
      "[sentinel-proxy] packages/control-plane/src/sentinel must strip the internal x-muse-run-id header before forwarding upstream.",
    );
  }
}
if (!existsSync(appSourcePath)) {
  violations.push("[sentinel-proxy] Missing packages/control-plane/src/app.ts.");
} else {
  const appSource = readFileSync(appSourcePath, "utf8");
  if (!/\bresolveActiveRunId\s*:/.test(appSource)) {
    violations.push(
      "[sentinel-proxy] packages/control-plane/src/app.ts must wire SentinelProxy resolveActiveRunId so client headers cannot spoof run identity.",
    );
  }
  if (!/\bresolveProxyActiveRunId\s*\(/.test(appSource)) {
    violations.push(
      "[sentinel-proxy] packages/control-plane/src/app.ts must call resolveProxyActiveRunId so tainted active runs take priority.",
    );
  }
  if (/\ballowLegacyHeaderFallback\b|\bLEGACY_RUN_ID_HEADER\b/.test(appSource)) {
    violations.push(
      "[sentinel-proxy] packages/control-plane/src/app.ts must never enable legacy x-muse-run-id fallback; proxy run identity fails closed by default.",
    );
  }
}

// 4e-bis. Per-Run proxy attribution stays token-verified and hop-by-hop stripped
// (Ticket 01 / principle-encode-lessons-in-structure).
const perRunProxySentinelSource = sentinelSourceFiles
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");
const proxyRunAuthPath = path.join(
  REPO_ROOT,
  "packages/control-plane/src/sentinel/proxy-run-auth.ts",
);
if (!existsSync(proxyRunAuthPath)) {
  violations.push(
    "[sentinel-per-run-proxy] Missing packages/control-plane/src/sentinel/proxy-run-auth.ts for per-Run proxy token registry and Proxy-Authorization parsing.",
  );
} else {
  const proxyRunAuthSource = readFileSync(proxyRunAuthPath, "utf8");
  if (!/\bresolveRunIdFromProxyAuth\s*\(/.test(proxyRunAuthSource)) {
    violations.push(
      "[sentinel-per-run-proxy] proxy-run-auth.ts must resolve per-Run proxy tokens via resolveRunIdFromProxyAuth().",
    );
  }
  if (!/\bisRunActive\b/.test(proxyRunAuthSource)) {
    violations.push(
      "[sentinel-per-run-proxy] proxy-run-auth.ts must validate token Run ids through isRunActive().",
    );
  }
  if (!/\ballowLegacyHeaderFallback\s*===\s*true\b/.test(proxyRunAuthSource)) {
    violations.push(
      "[sentinel-per-run-proxy] proxy-run-auth.ts must gate legacy x-muse-run-id fallback behind explicit allowLegacyHeaderFallback === true so proxy identity fails closed by default.",
    );
  }
  const productionSentinelSource = `${
    existsSync(appSourcePath) ? readFileSync(appSourcePath, "utf8") : ""
  }\n${
    existsSync(sentinelProxyPath) ? readFileSync(sentinelProxyPath, "utf8") : ""
  }`;
  if (/allowLegacyHeaderFallback\s*:\s*true\b/.test(productionSentinelSource)) {
    violations.push(
      "[sentinel-per-run-proxy] production app.ts / proxy.ts must never enable allowLegacyHeaderFallback.",
    );
  }
}
if (existsSync(sentinelProxyPath)) {
  const proxySource = readFileSync(sentinelProxyPath, "utf8");
  if (!/\bresolveProxyRunId\s*\(/.test(proxySource)) {
    violations.push(
      "[sentinel-per-run-proxy] proxy.ts must resolve Run identity through resolveProxyRunId(), which prioritizes verified Proxy-Authorization tokens.",
    );
  }
}
const hopByHopBlock = perRunProxySentinelSource.match(
  /HOP_BY_HOP_HEADERS\s*=\s*new Set\(\[([\s\S]*?)\]\)/,
);
if (!hopByHopBlock || !/["']proxy-authorization["']/i.test(hopByHopBlock[1])) {
  violations.push(
    "[sentinel-per-run-proxy] packages/control-plane/src/sentinel must list proxy-authorization in HOP_BY_HOP_HEADERS so it never reaches upstream servers.",
  );
}
if (
  !/delete\s+[A-Za-z_$][\w$]*\[\s*PROXY_AUTHORIZATION_HEADER\s*\]/.test(
    perRunProxySentinelSource,
  )
) {
  violations.push(
    "[sentinel-per-run-proxy] packages/control-plane/src/sentinel must strip PROXY_AUTHORIZATION_HEADER from internal control headers before approval/audit/forwarding.",
  );
}
if (
  !/\.resolveRunIdFromProxyAuth\s*\(/.test(perRunProxySentinelSource) ||
  !/\bisRunActive\s*\(/.test(perRunProxySentinelSource)
) {
  violations.push(
    "[sentinel-per-run-proxy] packages/control-plane/src/sentinel must validate per-Run proxy tokens through resolveRunIdFromProxyAuth() and isRunActive().",
  );
}

let hasLoopbackLiteralGuard = false;
for (const file of sentinelSourceFiles) {
  const content = readFileSync(file, "utf8");
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) continue;
    if (/\bstartsWith\(\s*["']127\./.test(line)) {
      violations.push(
        `[sentinel-loopback] ${rel(file)}:${i + 1} trusts 127.* via startsWith prefix; parse IPv4 octets with isLoopbackIpv4Literal() so 127.0.0.1.evil.com cannot bypass tainted egress approval.`,
      );
    }
  }
  if (/isLoopbackIpv4Literal\s*\(/.test(content)) {
    hasLoopbackLiteralGuard = true;
  }
}
if (!hasLoopbackLiteralGuard) {
  violations.push(
    "[sentinel-loopback] packages/control-plane/src/sentinel must validate loopback IPv4 literals with isLoopbackIpv4Literal() instead of trusting hostname prefixes.",
  );
}

// 4f. Skill docs describe current behavior rather than ticket changelog history.
const skillDocRoots = [
  path.join(REPO_ROOT, ".agents/skills/verify-muse"),
  path.join(REPO_ROOT, ".agents/skills/muse-bootstrap-loop"),
];
const changelogDocRe =
  /\b(?:added|introduced|updated|changed|implemented|expanded)\s+in\s+(?:Ticket|T)\s*#?\d+/i;
for (const root of skillDocRoots) {
  for (const doc of walkFiles(root, (p) => /\.md$/.test(p))) {
    const lines = readFileSync(doc, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (changelogDocRe.test(lines[i])) {
        violations.push(
          `[docs-current-state] ${rel(doc)}:${i + 1} uses ticket-changelog phrasing; describe current architecture and guardrails instead.`,
        );
      }
    }
  }
}

// 4f-bis. Production packages maintain acyclic static runtime ESM import graphs
// using the TypeScript AST (principle-encode-lessons-in-structure).
function extractStaticValueImports(source, fileName = "module.ts") {
  const scriptKind = fileName.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    false,
    scriptKind,
  );
  const specs = new Set();

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const spec = stmt.moduleSpecifier.text;
      if (!spec.startsWith(".") && !spec.startsWith("@/")) continue;
      const clause = stmt.importClause;
      if (!clause) {
        specs.add(spec);
        continue;
      }
      if (clause.isTypeOnly) continue;
      const hasDefault = Boolean(clause.name);
      const named = clause.namedBindings;
      const hasRuntimeNamed =
        named !== undefined &&
        (ts.isNamespaceImport(named) ||
          (ts.isNamedImports(named) &&
            named.elements.some((element) => !element.isTypeOnly)));
      if (hasDefault || hasRuntimeNamed) {
        specs.add(spec);
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const spec = stmt.moduleSpecifier.text;
      if (!spec.startsWith(".") && !spec.startsWith("@/")) continue;
      if (stmt.isTypeOnly) continue;
      const clause = stmt.exportClause;
      const hasRuntimeExport =
        !clause ||
        ts.isNamespaceExport(clause) ||
        (ts.isNamedExports(clause) &&
          clause.elements.some((element) => !element.isTypeOnly));
      if (hasRuntimeExport) {
        specs.add(spec);
      }
    }
  }

  return [...specs].sort();
}

function findEsmImportCycles(graph) {
  const color = new Map();
  const stack = [];
  const normalizedCycles = new Set();

  const dfs = (node) => {
    color.set(node, 1);
    stack.push(node);
    const deps = graph.get(node) ?? [];
    for (const next of deps) {
      const state = color.get(next) ?? 0;
      if (state === 1) {
        const startIdx = stack.indexOf(next);
        const rawCycle = stack.slice(startIdx);
        let minIdx = 0;
        for (let i = 1; i < rawCycle.length; i += 1) {
          if (rawCycle[i] < rawCycle[minIdx]) minIdx = i;
        }
        const rotated = rawCycle
          .slice(minIdx)
          .concat(rawCycle.slice(0, minIdx));
        rotated.push(rotated[0]);
        normalizedCycles.add(rotated.join(" -> "));
      } else if (state === 0) {
        dfs(next);
      }
    }
    stack.pop();
    color.set(node, 2);
  };

  for (const node of [...graph.keys()].sort()) {
    if ((color.get(node) ?? 0) === 0) {
      dfs(node);
    }
  }
  return [...normalizedCycles].sort();
}

function resolveTsImport(
  fromFile,
  specifier,
  { aliasRoot = null, existsFn = existsSync } = {},
) {
  let base;
  if (specifier.startsWith("@/")) {
    if (!aliasRoot) return null;
    base = path.resolve(aliasRoot, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(fromFile), specifier);
  } else {
    return null;
  }
  const candidates = [];
  if (/\.(js|jsx|mjs|cjs)$/.test(base)) {
    const stem = base.replace(/\.(js|jsx|mjs|cjs)$/, "");
    candidates.push(
      `${stem}.ts`,
      `${stem}.tsx`,
      path.join(stem, "index.ts"),
      path.join(stem, "index.tsx"),
      base,
    );
  } else {
    candidates.push(
      `${base}.ts`,
      `${base}.tsx`,
      path.join(base, "index.ts"),
      path.join(base, "index.tsx"),
      base,
    );
  }
  return candidates.find((candidate) => existsFn(candidate)) ?? null;
}

{
  const esmCycleFixtures = [
    {
      name: "acyclic DAG",
      files: {
        "a.ts": 'import { b } from "./b.js"; export const a = b;',
        "b.ts": 'import { c } from "./c.js"; export const b = c;',
        "c.ts": "export const c = 1;",
      },
      expectCount: 0,
    },
    {
      name: "direct 2-node value import cycle",
      files: {
        "a.ts": 'import { b } from "./b.js"; export const a = b;',
        "b.ts": 'import { a } from "./a.js"; export const b = a;',
      },
      expectCount: 1,
    },
    {
      name: "3-node cycle via export named and export star",
      files: {
        "a.ts": 'import { b } from "./b.js"; export const a = b;',
        "b.ts": 'export { c as b } from "./c.js";',
        "c.ts": 'export * from "./a.js"; export const c = 1;',
      },
      expectCount: 1,
    },
    {
      name: "type-only back-edges ignored",
      files: {
        "a.ts": 'import { b } from "./b.js"; export const a = b;',
        "b.ts": [
          'import type { A } from "./a.js";',
          'import { type B } from "./a.js";',
          'export type { C } from "./a.js";',
          "export const b = 1;",
        ].join("\n"),
      },
      expectCount: 0,
    },
    {
      name: "mixed type and value specifier back-edge detected",
      files: {
        "a.ts": 'import { b } from "./b.js"; export const a = b;',
        "b.ts": 'import { type A, helper } from "./a.js"; export const b = helper;',
      },
      expectCount: 1,
    },
    {
      name: "comments, single/double quoted strings, and template-literal fake imports ignored",
      files: {
        "a.ts": 'import { b } from "./b.js"; export const a = b;',
        "b.ts": [
          '// import "./a.js";',
          '/* import { a } from "./a.js"; */',
          'const q1 = "; import { a } from \'./a.js\'";',
          "const q2 = '; export * from \"./a.js\"';",
          'const s = `\nimport x from "./a.js";\n`;',
          "export const b = q1 + q2 + s;",
        ].join("\n"),
      },
      expectCount: 0,
    },
    {
      name: "side-effect import cycle detected",
      files: {
        "a.ts": 'import "./b.js";',
        "b.ts": 'import "./a.js";',
      },
      expectCount: 1,
    },
    {
      name: "export function before import still detects cycle",
      files: {
        "a.ts": 'export function foo() { return 1; }\nimport { b } from "./b.js";',
        "b.ts": 'import { foo } from "./a.js"; export const b = foo();',
      },
      expectCount: 1,
    },
    {
      name: "@/ path alias cycle detected",
      files: {
        "components/a.tsx": 'import { b } from "@/lib/b"; export const A = () => b;',
        "lib/b.ts": 'import { A } from "@/components/a"; export const b = A;',
      },
      expectCount: 1,
    },
    {
      name: "value export named type with alias (type as myType) detected as runtime edge",
      files: {
        "a.ts": 'import { b } from "./b.js"; export const type = b;',
        "b.ts": 'import { type as myType } from "./a.js"; export const b = myType;',
      },
      expectCount: 1,
    },
    {
      name: "space-less import{a}from and export*from syntax detected",
      files: {
        "a.ts": 'import{b}from"./b.js";export const a=b;',
        "b.ts": 'export*from"./a.js";export const b=1;',
      },
      expectCount: 1,
    },
    {
      name: "TSX JSX text apostrophe does not corrupt subsequent comment or import scanning",
      files: {
        "a.tsx": [
          'import { b } from "./b";',
          "export const A = () => <p>Don't break {b}</p>;",
        ].join("\n"),
        "b.tsx": [
          "export const B = () => <p>It's fine</p>;",
          '// import { A } from "./a";',
          "export const b = 1;",
        ].join("\n"),
      },
      expectCount: 0,
    },
  ];
  const virtualRoot = "/__virtual_esm__";
  for (const fixture of esmCycleFixtures) {
    const absByRel = new Map();
    const relByAbs = new Map();
    for (const fileRel of Object.keys(fixture.files)) {
      const abs = path.join(virtualRoot, fileRel);
      absByRel.set(fileRel, abs);
      relByAbs.set(abs, fileRel);
    }
    const graph = new Map();
    for (const [fileRel, content] of Object.entries(fixture.files)) {
      const fromAbs = absByRel.get(fileRel);
      const deps = [];
      for (const spec of extractStaticValueImports(content, fileRel)) {
        const targetAbs = resolveTsImport(fromAbs, spec, {
          aliasRoot: virtualRoot,
          existsFn: (candidate) => relByAbs.has(candidate),
        });
        if (targetAbs) deps.push(relByAbs.get(targetAbs));
      }
      graph.set(fileRel, [...new Set(deps)].sort());
    }
    const cycles = findEsmImportCycles(graph);
    if (cycles.length !== fixture.expectCount) {
      violations.push(
        `[esm-no-cycles] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} cycle(s) but found ${cycles.length}: ${JSON.stringify(cycles)}.`,
      );
    }
  }
}

for (const pkgRoot of [
  "packages/shared/src",
  "packages/sandbox/src",
  "packages/control-plane/src",
  "packages/web/src",
]) {
  const pkgDir = path.join(REPO_ROOT, pkgRoot);
  const aliasRoot = pkgRoot === "packages/web/src" ? pkgDir : null;
  const pkgFiles = walkFiles(
    pkgDir,
    (p) =>
      /\.(ts|tsx)$/.test(p) &&
      !/\.d\.ts$/.test(p) &&
      !/\.test\.tsx?$/.test(p),
  );
  const isSourceFile = (candidate) =>
    existsSync(candidate) && statSync(candidate).isFile();
  const graph = new Map();
  for (const file of pkgFiles) {
    const fileRel = rel(file);
    const deps = [];
    for (const spec of extractStaticValueImports(
      readFileSync(file, "utf8"),
      fileRel,
    )) {
      const target = resolveTsImport(file, spec, {
        aliasRoot,
        existsFn: isSourceFile,
      });
      if (target && target.startsWith(`${pkgDir}${path.sep}`)) {
        deps.push(rel(target));
      }
    }
    graph.set(fileRel, [...new Set(deps)].sort());
  }
  for (const cycle of findEsmImportCycles(graph)) {
    violations.push(
      `[esm-no-cycles] Circular static ESM import detected in ${pkgRoot}: ${cycle}`,
    );
  }
}

// 4f-ter. Playwright page.evaluate() callbacks in packages/sandbox/src stay
// self-contained so serialization into Chromium never throws ReferenceError
// (principle-encode-lessons-in-structure).
function collectBindingNames(nameNode, targetSet) {
  if (!nameNode) return;
  if (ts.isIdentifier(nameNode)) {
    targetSet.add(nameNode.text);
  } else if (ts.isObjectBindingPattern(nameNode)) {
    for (const element of nameNode.elements) {
      collectBindingNames(element.name, targetSet);
    }
  } else if (ts.isArrayBindingPattern(nameNode)) {
    for (const element of nameNode.elements) {
      if (ts.isBindingElement(element)) {
        collectBindingNames(element.name, targetSet);
      }
    }
  }
}

function collectDirectBlockBindings(container, targetSet) {
  const statements = container?.statements;
  if (!statements) return;
  for (const stmt of statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        collectBindingNames(decl.name, targetSet);
      }
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      targetSet.add(stmt.name.text);
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      targetSet.add(stmt.name.text);
    } else if (ts.isEnumDeclaration(stmt) && stmt.name) {
      targetSet.add(stmt.name.text);
    }
  }
}

function collectModuleValueBindings(sf, excludeName = null) {
  const bindings = new Set();
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const clause = stmt.importClause;
      if (!clause || clause.isTypeOnly) continue;
      if (clause.name) bindings.add(clause.name.text);
      const named = clause.namedBindings;
      if (named && ts.isNamespaceImport(named)) {
        bindings.add(named.name.text);
      } else if (named && ts.isNamedImports(named)) {
        for (const element of named.elements) {
          if (!element.isTypeOnly) bindings.add(element.name.text);
        }
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        collectBindingNames(decl.name, bindings);
      }
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      bindings.add(stmt.name.text);
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      bindings.add(stmt.name.text);
    } else if (ts.isEnumDeclaration(stmt) && stmt.name) {
      bindings.add(stmt.name.text);
    }
  }
  if (excludeName) bindings.delete(excludeName);
  return bindings;
}

function unwrapTsExpression(expr) {
  let cur = expr;
  while (cur) {
    if (
      ts.isParenthesizedExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isSatisfiesExpression(cur) ||
      ts.isNonNullExpression(cur) ||
      ts.isTypeAssertionExpression(cur)
    ) {
      cur = cur.expression;
      continue;
    }
    break;
  }
  return cur;
}

const PLAYWRIGHT_EVAL_METHODS = new Set([
  "evaluate",
  "evaluateHandle",
  "evaluateAll",
  "addInitScript",
]);

function collectRelativeValueImports(sf) {
  const imports = new Map();
  for (const stmt of sf.statements) {
    if (
      !ts.isImportDeclaration(stmt) ||
      !ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      continue;
    }
    const spec = stmt.moduleSpecifier.text;
    if (!spec.startsWith(".")) continue;
    const clause = stmt.importClause;
    if (!clause || clause.isTypeOnly) continue;
    if (clause.name) {
      imports.set(clause.name.text, { spec, importedName: "default" });
    }
    const named = clause.namedBindings;
    if (named && ts.isNamespaceImport(named)) {
      imports.set(named.name.text, { spec, importedName: "*" });
    } else if (named && ts.isNamedImports(named)) {
      for (const element of named.elements) {
        if (element.isTypeOnly) continue;
        const importedName = element.propertyName
          ? element.propertyName.text
          : element.name.text;
        imports.set(element.name.text, { spec, importedName });
      }
    }
  }
  return imports;
}

function isValueReferenceIdentifier(node) {
  let parent = node.parent;
  if (!parent) return true;

  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return false;
  }
  if (ts.isPropertyAssignment(parent) && parent.name === node) {
    return false;
  }
  if (ts.isShorthandPropertyAssignment(parent) && parent.name === node) {
    return true;
  }
  if (
    (ts.isMethodDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isPropertyDeclaration(parent)) &&
    parent.name === node
  ) {
    return false;
  }
  if (
    ts.isBindingElement(parent) &&
    (parent.name === node || parent.propertyName === node)
  ) {
    return false;
  }
  if (ts.isVariableDeclaration(parent) && parent.name === node) return false;
  if (ts.isParameter(parent) && parent.name === node) return false;
  if (
    (ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isEnumDeclaration(parent) ||
      ts.isEnumMember(parent)) &&
    parent.name === node
  ) {
    return false;
  }
  if (
    (ts.isLabeledStatement(parent) ||
      ts.isBreakOrContinueStatement(parent)) &&
    parent.label === node
  ) {
    return false;
  }
  if (ts.isMetaProperty(parent)) return false;

  let cur = parent;
  while (cur) {
    if (
      ts.isTypeNode(cur) ||
      ts.isTypeAliasDeclaration(cur) ||
      ts.isInterfaceDeclaration(cur) ||
      ts.isTypeParameterDeclaration(cur) ||
      ts.isImportClause(cur) ||
      ts.isImportSpecifier(cur) ||
      ts.isExportSpecifier(cur) ||
      ts.isQualifiedName(cur)
    ) {
      return false;
    }
    cur = cur.parent;
  }
  return true;
}

function isInScopeStack(name, scopeStack) {
  for (let i = scopeStack.length - 1; i >= 0; i -= 1) {
    if (scopeStack[i].has(name)) return true;
  }
  return false;
}

function findCapturedOuterBindings(fnNode, outerBindings) {
  const captured = new Set();
  const scopeStack = [];
  let regularThisDepth = 0;

  const visit = (node) => {
    if (!node) return;
    if (ts.isTypeNode(node)) return;

    if (
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isConstructorDeclaration(node)
    ) {
      const bindsOwnThis = !ts.isArrowFunction(node);
      if (bindsOwnThis) regularThisDepth += 1;
      const fnScope = new Set();
      if (
        (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) &&
        node.name
      ) {
        fnScope.add(node.name.text);
      }
      scopeStack.push(fnScope);
      for (const param of node.parameters ?? []) {
        if (param.initializer) visit(param.initializer);
        collectBindingNames(param.name, fnScope);
      }
      if (node.body) {
        if (ts.isBlock(node.body)) {
          collectDirectBlockBindings(node.body, fnScope);
          for (const stmt of node.body.statements) {
            visit(stmt);
          }
        } else {
          visit(node.body);
        }
      }
      scopeStack.pop();
      if (bindsOwnThis) regularThisDepth -= 1;
      return;
    }

    if (ts.isBlock(node) || ts.isCaseBlock(node)) {
      const blockScope = new Set();
      if (ts.isBlock(node)) {
        collectDirectBlockBindings(node, blockScope);
      } else {
        for (const clause of node.clauses) {
          collectDirectBlockBindings(clause, blockScope);
        }
      }
      scopeStack.push(blockScope);
      ts.forEachChild(node, visit);
      scopeStack.pop();
      return;
    }

    if (
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node)
    ) {
      const loopScope = new Set();
      if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
        for (const decl of node.initializer.declarations) {
          collectBindingNames(decl.name, loopScope);
        }
      }
      scopeStack.push(loopScope);
      ts.forEachChild(node, visit);
      scopeStack.pop();
      return;
    }

    if (ts.isCatchClause(node)) {
      const catchScope = new Set();
      if (node.variableDeclaration) {
        collectBindingNames(node.variableDeclaration.name, catchScope);
      }
      scopeStack.push(catchScope);
      if (node.block) visit(node.block);
      scopeStack.pop();
      return;
    }

    if (node.kind === ts.SyntaxKind.ThisKeyword) {
      if (regularThisDepth === 0) {
        captured.add("this");
      }
      return;
    }

    if (ts.isIdentifier(node)) {
      if (
        isValueReferenceIdentifier(node) &&
        !isInScopeStack(node.text, scopeStack) &&
        outerBindings.has(node.text)
      ) {
        captured.add(node.text);
      }
      return;
    }

    ts.forEachChild(node, visit);
  };

  visit(fnNode);
  return [...captured].sort();
}

function findLocalCallbackInStatements(statements, localName) {
  for (const stmt of statements ?? []) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === localName) {
      return stmt;
    }
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === localName && decl.initializer) {
          const unwrapped = unwrapTsExpression(decl.initializer);
          if (
            unwrapped &&
            (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped))
          ) {
            return unwrapped;
          }
        }
      }
    }
  }
  return null;
}

function findExportedCallbackTarget(
  sf,
  exportedName,
  fileKey,
  getSf,
  resolveFn,
  visited = new Set(),
) {
  const visitKey = `${fileKey}::${exportedName}`;
  if (visited.has(visitKey)) return null;
  visited.add(visitKey);

  const importMap = collectRelativeValueImports(sf);

  for (const stmt of sf.statements) {
    if (exportedName === "default" && ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
      const unwrapped = unwrapTsExpression(stmt.expression);
      if (
        unwrapped &&
        (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped))
      ) {
        return { targetSf: sf, targetFile: fileKey, fnNode: unwrapped };
      }
      if (unwrapped && ts.isIdentifier(unwrapped)) {
        const localFn = findLocalCallbackInStatements(sf.statements, unwrapped.text);
        if (localFn) return { targetSf: sf, targetFile: fileKey, fnNode: localFn };
        const imp = importMap.get(unwrapped.text);
        if (imp && imp.importedName !== "*") {
          const nextFile = resolveFn(fileKey, imp.spec);
          const nextSf = nextFile ? getSf(nextFile) : null;
          if (nextFile && nextSf) {
            return findExportedCallbackTarget(
              nextSf,
              imp.importedName,
              nextFile,
              getSf,
              resolveFn,
              visited,
            );
          }
        }
      }
      continue;
    }

    if (ts.isExportDeclaration(stmt) && !stmt.isTypeOnly) {
      const clause = stmt.exportClause;
      if (clause && ts.isNamedExports(clause)) {
        for (const el of clause.elements) {
          if (el.isTypeOnly || el.name.text !== exportedName) continue;
          const localOrSourceName = el.propertyName ? el.propertyName.text : el.name.text;
          if (stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
            const spec = stmt.moduleSpecifier.text;
            if (!spec.startsWith(".")) continue;
            const nextFile = resolveFn(fileKey, spec);
            const nextSf = nextFile ? getSf(nextFile) : null;
            if (nextFile && nextSf) {
              return findExportedCallbackTarget(
                nextSf,
                localOrSourceName,
                nextFile,
                getSf,
                resolveFn,
                visited,
              );
            }
          } else {
            const localFn = findLocalCallbackInStatements(sf.statements, localOrSourceName);
            if (localFn) return { targetSf: sf, targetFile: fileKey, fnNode: localFn };
            const imp = importMap.get(localOrSourceName);
            if (imp && imp.importedName !== "*") {
              const nextFile = resolveFn(fileKey, imp.spec);
              const nextSf = nextFile ? getSf(nextFile) : null;
              if (nextFile && nextSf) {
                return findExportedCallbackTarget(
                  nextSf,
                  imp.importedName,
                  nextFile,
                  getSf,
                  resolveFn,
                  visited,
                );
              }
            }
          }
        }
      }
      continue;
    }

    const isExported = Boolean(
      stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
    );
    if (!isExported) continue;
    const isDefault = Boolean(
      stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword),
    );
    if (ts.isFunctionDeclaration(stmt)) {
      if (
        (exportedName === "default" && isDefault) ||
        stmt.name?.text === exportedName
      ) {
        return { targetSf: sf, targetFile: fileKey, fnNode: stmt };
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === exportedName && decl.initializer) {
          const unwrapped = unwrapTsExpression(decl.initializer);
          if (
            unwrapped &&
            (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped))
          ) {
            return { targetSf: sf, targetFile: fileKey, fnNode: unwrapped };
          }
        }
      }
    }
  }
  return null;
}

function collectDirectCallbackBindings(statements, outerBindings, targetMap) {
  for (const stmt of statements ?? []) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      targetMap.set(stmt.name.text, { fnNode: stmt, outerBindings });
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          const unwrapped = unwrapTsExpression(decl.initializer);
          if (
            unwrapped &&
            (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped))
          ) {
            targetMap.set(decl.name.text, { fnNode: unwrapped, outerBindings });
          }
        }
      }
    }
  }
}

function scanSandboxPageEvaluate(filesMap, entryFiles, resolveFn) {
  const sfCache = new Map();
  const getSf = (fileKey) => {
    if (sfCache.has(fileKey)) return sfCache.get(fileKey);
    const source = filesMap.get(fileKey);
    if (source === undefined) return null;
    const scriptKind = fileKey.endsWith(".tsx")
      ? ts.ScriptKind.TSX
      : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(
      fileKey,
      source,
      ts.ScriptTarget.Latest,
      true,
      scriptKind,
    );
    sfCache.set(fileKey, sf);
    return sf;
  };

  const issues = [];
  for (const entryFile of entryFiles) {
    const sf = getSf(entryFile);
    if (!sf) continue;
    const moduleBindings = collectModuleValueBindings(sf);
    const importMap = collectRelativeValueImports(sf);
    const enclosingScopes = [];
    const enclosingFnBindings = [];

    const unionOuter = () => {
      const merged = new Set(moduleBindings);
      for (const scope of enclosingScopes) {
        for (const name of scope) merged.add(name);
      }
      return merged;
    };

    const lookupScopedCallback = (name) => {
      for (let i = enclosingFnBindings.length - 1; i >= 0; i -= 1) {
        const found = enclosingFnBindings[i].get(name);
        if (found) return found;
      }
      return null;
    };

    const walk = (node) => {
      if (!node) return;

      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        PLAYWRIGHT_EVAL_METHODS.has(node.expression.name.text) &&
        node.arguments.length > 0
      ) {
        const methodName = node.expression.name.text;
        const rawArg0 = node.arguments[0];
        const arg0 = unwrapTsExpression(rawArg0);
        const line =
          sf.getLineAndCharacterOfPosition(rawArg0.getStart(sf)).line + 1;
        if (arg0 && (ts.isArrowFunction(arg0) || ts.isFunctionExpression(arg0))) {
          const captured = findCapturedOuterBindings(arg0, unionOuter());
          if (captured.length > 0) {
            issues.push(
              `${entryFile}:${line} inline page.${methodName}() callback captures outer binding(s): ${captured.join(", ")}`,
            );
          }
        } else if (arg0 && ts.isIdentifier(arg0)) {
          const localName = arg0.text;
          const scopedCallback = lookupScopedCallback(localName);
          if (scopedCallback) {
            const captured = findCapturedOuterBindings(
              scopedCallback.fnNode,
              scopedCallback.outerBindings,
            );
            if (captured.length > 0) {
              issues.push(
                `${entryFile}:${line} page.${methodName}(${localName}) local callback captures outer binding(s): ${captured.join(", ")}`,
              );
            }
          } else {
            const topLevelFn = findLocalCallbackInStatements(sf.statements, localName);
            if (topLevelFn) {
              const captured = findCapturedOuterBindings(
                topLevelFn,
                collectModuleValueBindings(sf),
              );
              if (captured.length > 0) {
                issues.push(
                  `${entryFile}:${line} page.${methodName}(${localName}) callback captures outer binding(s): ${captured.join(", ")}`,
                );
              }
            } else {
              const imp = importMap.get(localName);
              if (imp && imp.importedName !== "*") {
                const targetFile = resolveFn(entryFile, imp.spec);
                const targetSf = targetFile ? getSf(targetFile) : null;
                const resolved =
                  targetFile && targetSf
                    ? findExportedCallbackTarget(
                        targetSf,
                        imp.importedName,
                        targetFile,
                        getSf,
                        resolveFn,
                      )
                    : null;
                if (resolved) {
                  const captured = findCapturedOuterBindings(
                    resolved.fnNode,
                    collectModuleValueBindings(resolved.targetSf),
                  );
                  if (captured.length > 0) {
                    issues.push(
                      `${entryFile}:${line} page.${methodName}(${localName}) references ${resolved.targetFile} callback capturing outer binding(s): ${captured.join(", ")}`,
                    );
                  }
                }
              }
            }
          }
        } else if (
          arg0 &&
          ts.isPropertyAccessExpression(arg0) &&
          ts.isIdentifier(arg0.expression)
        ) {
          const nsName = arg0.expression.text;
          const memberName = arg0.name.text;
          const imp = importMap.get(nsName);
          if (imp && imp.importedName === "*") {
            const targetFile = resolveFn(entryFile, imp.spec);
            const targetSf = targetFile ? getSf(targetFile) : null;
            const resolved =
              targetFile && targetSf
                ? findExportedCallbackTarget(
                    targetSf,
                    memberName,
                    targetFile,
                    getSf,
                    resolveFn,
                  )
                : null;
            if (resolved) {
              const captured = findCapturedOuterBindings(
                resolved.fnNode,
                collectModuleValueBindings(resolved.targetSf),
              );
              if (captured.length > 0) {
                issues.push(
                  `${entryFile}:${line} page.${methodName}(${nsName}.${memberName}) references ${resolved.targetFile} callback capturing outer binding(s): ${captured.join(", ")}`,
                );
              }
            }
          }
        }
      }

      if (
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node) ||
        ts.isMethodDeclaration(node) ||
        ts.isGetAccessorDeclaration(node) ||
        ts.isSetAccessorDeclaration(node) ||
        ts.isConstructorDeclaration(node)
      ) {
        const fnScope = new Set();
        if (
          (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) &&
          node.name
        ) {
          fnScope.add(node.name.text);
        }
        for (const param of node.parameters ?? []) {
          collectBindingNames(param.name, fnScope);
        }
        if (node.body && ts.isBlock(node.body)) {
          collectDirectBlockBindings(node.body, fnScope);
        }
        enclosingScopes.push(fnScope);
        const fnCallbacks = new Map();
        if (node.body && ts.isBlock(node.body)) {
          collectDirectCallbackBindings(
            node.body.statements,
            unionOuter(),
            fnCallbacks,
          );
        }
        enclosingFnBindings.push(fnCallbacks);
        ts.forEachChild(node, walk);
        enclosingFnBindings.pop();
        enclosingScopes.pop();
        return;
      }

      if (ts.isBlock(node) || ts.isCaseBlock(node)) {
        const blockScope = new Set();
        if (ts.isBlock(node)) {
          collectDirectBlockBindings(node, blockScope);
        } else {
          for (const clause of node.clauses) {
            collectDirectBlockBindings(clause, blockScope);
          }
        }
        enclosingScopes.push(blockScope);
        const blockCallbacks = new Map();
        if (ts.isBlock(node)) {
          collectDirectCallbackBindings(
            node.statements,
            unionOuter(),
            blockCallbacks,
          );
        } else {
          for (const clause of node.clauses) {
            collectDirectCallbackBindings(
              clause.statements,
              unionOuter(),
              blockCallbacks,
            );
          }
        }
        enclosingFnBindings.push(blockCallbacks);
        ts.forEachChild(node, walk);
        enclosingFnBindings.pop();
        enclosingScopes.pop();
        return;
      }

      if (
        ts.isForStatement(node) ||
        ts.isForInStatement(node) ||
        ts.isForOfStatement(node)
      ) {
        const loopScope = new Set();
        if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
          for (const decl of node.initializer.declarations) {
            collectBindingNames(decl.name, loopScope);
          }
        }
        enclosingScopes.push(loopScope);
        ts.forEachChild(node, walk);
        enclosingScopes.pop();
        return;
      }

      if (ts.isCatchClause(node)) {
        const catchScope = new Set();
        if (node.variableDeclaration) {
          collectBindingNames(node.variableDeclaration.name, catchScope);
        }
        enclosingScopes.push(catchScope);
        ts.forEachChild(node, walk);
        enclosingScopes.pop();
        return;
      }

      ts.forEachChild(node, walk);
    };

    walk(sf);
  }
  return issues;
}

{
  const evalFixtures = [
    {
      name: "valid inline self-contained page.evaluate",
      files: {
        "entry.ts":
          "export async function run(page: any) { return page.evaluate(() => document.title); }",
      },
      expectCount: 0,
    },
    {
      name: "valid imported self-contained callback with import type and sibling helpers",
      files: {
        "types.ts": "export interface Entry { id: string; }",
        "eval.ts": [
          'import type { Entry } from "./types.js";',
          "export function evalFn(selector: string): Entry[] {",
          "  const pick = (id: string): Entry => ({ id });",
          "  return [pick(selector)];",
          "}",
        ].join("\n"),
        "entry.ts": [
          'import { evalFn } from "./eval.js";',
          'export async function run(page: any) { return page.evaluate(evalFn, "input"); }',
        ].join("\n"),
      },
      expectCount: 0,
    },
    {
      name: "invalid inline callback capturing module-level const",
      files: {
        "entry.ts": [
          "const OUTER = 42;",
          "export async function run(page: any) { return page.evaluate(() => OUTER); }",
        ].join("\n"),
      },
      expectCount: 1,
    },
    {
      name: "invalid inline callback capturing enclosing function parameter",
      files: {
        "entry.ts":
          "export async function run(page: any, secret: string) { return page.evaluate(() => secret.length); }",
      },
      expectCount: 1,
    },
    {
      name: "invalid imported callback capturing imported runtime helper",
      files: {
        "helper.ts": "export const normalize = (v: string) => v.trim();",
        "eval.ts": [
          'import { normalize } from "./helper.js";',
          "export function evalFn(raw: string) { return normalize(raw); }",
        ].join("\n"),
        "entry.ts": [
          'import { evalFn } from "./eval.js";',
          'export async function run(page: any) { return page.evaluate(evalFn, "x"); }',
        ].join("\n"),
      },
      expectCount: 1,
    },
    {
      name: "invalid imported callback capturing module-level const in target file",
      files: {
        "eval.ts": [
          'const TAG = "secret";',
          "export const evalFn = () => document.querySelector(TAG);",
        ].join("\n"),
        "entry.ts": [
          'import { evalFn } from "./eval.js";',
          "export async function run(page: any) { return page.evaluate(evalFn); }",
        ].join("\n"),
      },
      expectCount: 1,
    },
    {
      name: "valid local shadowing, property access, and non-shorthand object key",
      files: {
        "entry.ts": [
          "const OUTER = 1;",
          "export async function run(page: any) {",
          "  return page.evaluate((obj: any) => {",
          "    const OUTER = 2;",
          "    return { OUTER: obj.OUTER, val: OUTER };",
          "  }, { OUTER: 3 });",
          "}",
        ].join("\n"),
      },
      expectCount: 0,
    },
    {
      name: "invalid shorthand object property capturing module const",
      files: {
        "entry.ts": [
          "const OUTER = 1;",
          "export async function run(page: any) { return page.evaluate(() => ({ OUTER })); }",
        ].join("\n"),
      },
      expectCount: 1,
    },
    {
      name: "invalid inline callback capturing enclosing for..of loop variable",
      files: {
        "entry.ts": [
          "export async function run(page: any, selectors: string[]) {",
          "  for (const sel of selectors) {",
          "    await page.evaluate(() => document.querySelector(sel));",
          "  }",
          "}",
        ].join("\n"),
      },
      expectCount: 1,
    },
    {
      name: "invalid function-local callback variable capturing enclosing parameter",
      files: {
        "entry.ts": [
          "export async function run(page: any, secret: string) {",
          "  const fn = () => secret.length;",
          "  return page.evaluate(fn);",
          "}",
        ].join("\n"),
      },
      expectCount: 1,
    },
    {
      name: "invalid anonymous arrow self-reference in serialized callback",
      files: {
        "entry.ts": [
          "const evalFn = (n: number): number => (n > 0 ? evalFn(n - 1) : 0);",
          "export async function run(page: any) { return page.evaluate(evalFn, 2); }",
        ].join("\n"),
      },
      expectCount: 1,
    },
    {
      name: "invalid export-list re-export and cast-wrapped callback capturing outer const",
      files: {
        "inner.ts": [
          'const KEY = "k";',
          "const rawEval = () => KEY;",
          "export { rawEval as evalFn };",
        ].join("\n"),
        "barrel.ts": 'export { evalFn } from "./inner.js";',
        "entry.ts": [
          'import { evalFn } from "./barrel.js";',
          "export async function run(page: any) { return page.evaluate((evalFn as never)); }",
        ].join("\n"),
      },
      expectCount: 1,
    },
    {
      name: "invalid default export arrow and namespace import capturing outer const",
      files: {
        "def.ts": [
          "const SECRET = 1;",
          "export default () => SECRET;",
        ].join("\n"),
        "ns.ts": [
          "const FLAG = true;",
          "export const probe = () => FLAG;",
        ].join("\n"),
        "entry.ts": [
          'import defEval from "./def.js";',
          'import * as ns from "./ns.js";',
          "export async function run(page: any) {",
          "  await page.evaluateHandle(defEval);",
          "  return page.addInitScript(ns.probe);",
          "}",
        ].join("\n"),
      },
      expectCount: 2,
    },
    {
      name: "invalid lexical this captured inside inline arrow callback",
      files: {
        "entry.ts": [
          "export class Runner {",
          "  helper() { return 1; }",
          "  run(page: any) { return page.evaluate(() => this.helper()); }",
          "}",
        ].join("\n"),
      },
      expectCount: 1,
    },
    {
      name: "valid named function self-recursion and own this inside function expression",
      files: {
        "entry.ts": [
          "export async function run(page: any) {",
          "  function walkDom(n: number): number { return n > 0 ? walkDom(n - 1) : 0; }",
          "  await page.evaluate(walkDom, 2);",
          "  return page.evaluate(function () { return Boolean(this); });",
          "}",
        ].join("\n"),
      },
      expectCount: 0,
    },
  ];
  const virtualRoot = "/__virtual_eval__";
  for (const fixture of evalFixtures) {
    const filesMap = new Map();
    const absToRel = new Map();
    for (const [k, v] of Object.entries(fixture.files)) {
      filesMap.set(k, v);
      absToRel.set(path.join(virtualRoot, k), k);
    }
    const resolveVirtual = (fromRel, spec) => {
      const resolved = resolveTsImport(path.join(virtualRoot, fromRel), spec, {
        existsFn: (candidate) => absToRel.has(candidate),
      });
      return resolved ? absToRel.get(resolved) : null;
    };
    const issues = scanSandboxPageEvaluate(
      filesMap,
      [...filesMap.keys()],
      resolveVirtual,
    );
    if (issues.length !== fixture.expectCount) {
      violations.push(
        `[sandbox-page-evaluate] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) but found ${issues.length}: ${JSON.stringify(issues)}.`,
      );
    }
  }
}

{
  const sandboxSrcDir = path.join(REPO_ROOT, "packages/sandbox/src");
  const sandboxFiles = walkFiles(
    sandboxSrcDir,
    (p) =>
      /\.(ts|tsx)$/.test(p) &&
      !/\.d\.ts$/.test(p) &&
      !/\.test\.tsx?$/.test(p),
  );
  const filesMap = new Map();
  for (const absPath of sandboxFiles) {
    filesMap.set(rel(absPath), readFileSync(absPath, "utf8"));
  }
  const resolveRepo = (fromRel, spec) => {
    const resolved = resolveTsImport(path.join(REPO_ROOT, fromRel), spec, {
      existsFn: (candidate) =>
        existsSync(candidate) && statSync(candidate).isFile(),
    });
    return resolved ? rel(resolved) : null;
  };
  for (const issue of scanSandboxPageEvaluate(
    filesMap,
    [...filesMap.keys()],
    resolveRepo,
  )) {
    violations.push(`[sandbox-page-evaluate] ${issue}`);
  }
}

// 4f-quater. Enforce workspace package boundaries across packages/*/src and
// packages/*/test (principle-encode-lessons-in-structure).
function scanWorkspacePackageBoundary(filesMap) {
  const issues = [];
  for (const [rawFileRel, source] of filesMap.entries()) {
    const fileRel = rawFileRel.replaceAll(path.sep, "/");
    const fromMatch = fileRel.match(/^packages\/([^/]+)\/(src|test)\//);
    if (!fromMatch) continue;
    const fromPkg = fromMatch[1];
    const fromArea = fromMatch[2];
    const isProdSource =
      fromArea === "src" &&
      !/\.d\.ts$/.test(fileRel) &&
      !/\.(?:test|spec)\.(?:ts|tsx)$/.test(fileRel);
    const scriptKind = fileRel.endsWith(".tsx")
      ? ts.ScriptKind.TSX
      : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(
      fileRel,
      source,
      ts.ScriptTarget.Latest,
      true,
      scriptKind,
    );

    const checkSpecifier = (spec, node) => {
      if (!spec.startsWith(".")) return;
      const resolvedRel = path.posix.normalize(
        path.posix.join(path.posix.dirname(fileRel), spec),
      );
      const targetMatch = resolvedRel.match(/^packages\/([^/]+)(?:\/|$)/);
      if (!targetMatch) return;
      const targetPkg = targetMatch[1];
      if (targetPkg === fromPkg) return;
      const line =
        sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      if (targetPkg === "shared") {
        issues.push(
          `${fileRel}:${line} imports "${spec}" bypassing "@muse/shared"; import from the "@muse/shared" public entrypoint instead.`,
        );
      } else if (isProdSource) {
        issues.push(
          `${fileRel}:${line} uses cross-package relative import "${spec}" into packages/${targetPkg}; import via a workspace package public entrypoint instead.`,
        );
      }
    };

    const visit = (node) => {
      if (
        ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        checkSpecifier(node.moduleSpecifier.text, node.moduleSpecifier);
      } else if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        checkSpecifier(node.moduleSpecifier.text, node.moduleSpecifier);
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteralLike(node.arguments[0])
      ) {
        checkSpecifier(node.arguments[0].text, node.arguments[0]);
      } else if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteralLike(node.argument.literal)
      ) {
        checkSpecifier(node.argument.literal.text, node.argument.literal);
      } else if (
        ts.isExternalModuleReference(node) &&
        ts.isStringLiteralLike(node.expression)
      ) {
        checkSpecifier(node.expression.text, node.expression);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return issues;
}

{
  const boundaryFixtures = [
    {
      name: "valid same-package relative imports",
      files: {
        "packages/control-plane/src/a.ts":
          'import { x } from "./foo.js";\nexport { y } from "../lib/bar.js";',
      },
      expectCount: 0,
    },
    {
      name: "valid @muse/shared public import",
      files: {
        "packages/control-plane/src/a.ts":
          'import { SANDBOX_RPC_METHODS } from "@muse/shared";',
        "packages/control-plane/test/a.test.ts":
          'import { browserRefSchema } from "@muse/shared";',
      },
      expectCount: 0,
    },
    {
      name: "valid comment/string/template mentioning cross-package path",
      files: {
        "packages/control-plane/src/a.ts": [
          '// import { x } from "../../shared/src/sandbox-rpc.js";',
          'export const s = "../../shared/src/sandbox-rpc.js";',
          "export const t = `../../shared/src/sandbox-rpc.js`;",
        ].join("\n"),
      },
      expectCount: 0,
    },
    {
      name: "valid non-shared test reading web i18n catalog",
      files: {
        "packages/control-plane/test/i18n-check.test.ts":
          'import { zhExtra } from "../../web/src/lib/i18n-zh-extra";',
      },
      expectCount: 0,
    },
    {
      name: "invalid prod relative import into shared",
      files: {
        "packages/control-plane/src/a.ts":
          'import { x } from "../../shared/src/sandbox-rpc.js";',
      },
      expectCount: 1,
    },
    {
      name: "invalid prod type-only relative import into web",
      files: {
        "packages/control-plane/src/a.ts":
          'import type { X } from "../../web/src/lib/x.ts";',
      },
      expectCount: 1,
    },
    {
      name: "invalid prod re-export into control-plane",
      files: {
        "packages/web/src/a.tsx":
          'export { x } from "../../control-plane/src/y.js";',
      },
      expectCount: 1,
    },
    {
      name: "invalid prod dynamic import into shared",
      files: {
        "packages/sandbox/src/a.ts":
          'export const load = () => import("../../shared/src/sandbox-rpc.js");',
      },
      expectCount: 1,
    },
    {
      name: "invalid test relative import into shared",
      files: {
        "packages/control-plane/test/a.test.ts":
          'import { x } from "../../shared/src/sandbox-rpc.js";',
      },
      expectCount: 1,
    },
    {
      name: "invalid test export * into shared",
      files: {
        "packages/web/test/a.test.tsx":
          'export * from "../../shared/src/chat.js";',
      },
      expectCount: 1,
    },
    {
      name: "invalid exact package-root relative import into shared",
      files: {
        "packages/control-plane/src/a.ts":
          'import { x } from "../../shared";',
      },
      expectCount: 1,
    },
    {
      name: "invalid TS import() type query crossing into shared",
      files: {
        "packages/control-plane/src/a.ts":
          'export type T = import("../../shared/src/sandbox-rpc.js").SandboxRpcMethod;',
      },
      expectCount: 1,
    },
  ];
  for (const fixture of boundaryFixtures) {
    const issues = scanWorkspacePackageBoundary(
      new Map(Object.entries(fixture.files)),
    );
    if (issues.length !== fixture.expectCount) {
      violations.push(
        `[workspace-package-boundary] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) but found ${issues.length}: ${JSON.stringify(issues)}.`,
      );
    }
  }
}

{
  const boundaryFilesMap = new Map();
  for (const pkg of ["shared", "sandbox", "control-plane", "web"]) {
    for (const area of ["src", "test"]) {
      const scanDir = path.join(REPO_ROOT, "packages", pkg, area);
      for (const absPath of walkFiles(
        scanDir,
        (p) => /\.(ts|tsx)$/.test(p) && !/\.d\.ts$/.test(p),
      )) {
        boundaryFilesMap.set(rel(absPath), readFileSync(absPath, "utf8"));
      }
    }
  }
  for (const issue of scanWorkspacePackageBoundary(boundaryFilesMap)) {
    violations.push(`[workspace-package-boundary] ${issue}`);
  }
}

// 4f-quinquies. Keep verify-muse check counts/IDs/evidence keys and ratchet
// controlled file counts synchronized across skill docs
// (principle-encode-lessons-in-structure).
function checkVerifyDocSync({
  expectedCheckIds,
  expectedEvidenceKeys,
  expectedControlledCount,
  verifySkillText,
  verifyFeatureDocs,
  loopSkillText,
}) {
  const docIssues = [];
  const expectedCheckCount = expectedCheckIds.length;

  const expectedCheckIdSet = new Set(expectedCheckIds);
  const expectedEvidenceKeySet = new Set(expectedEvidenceKeys);

  for (const id of expectedCheckIds) {
    if (!verifySkillText.includes(`\`${id}\``)) {
      docIssues.push(
        `.agents/skills/verify-muse/SKILL.md is missing check ID \`${id}\`.`,
      );
    }
  }
  for (const match of verifySkillText.matchAll(
    /`((?:doctor|seed|parity|feature|runtime)\.[a-z0-9._-]+)`/g,
  )) {
    if (!expectedCheckIdSet.has(match[1])) {
      docIssues.push(
        `.agents/skills/verify-muse/SKILL.md references stale/unknown check ID \`${match[1]}\`.`,
      );
    }
  }
  for (const key of expectedEvidenceKeys) {
    if (!verifySkillText.includes(`evidence.${key}`)) {
      docIssues.push(
        `.agents/skills/verify-muse/SKILL.md is missing evidence key evidence.${key}.`,
      );
    }
  }
  for (const match of verifySkillText.matchAll(/\bevidence\.([A-Za-z0-9_]+)\b/g)) {
    if (!expectedEvidenceKeySet.has(match[1])) {
      docIssues.push(
        `.agents/skills/verify-muse/SKILL.md references stale/unknown evidence key evidence.${match[1]}.`,
      );
    }
  }

  const checkCountDocs = [
    [".agents/skills/verify-muse/SKILL.md", verifySkillText],
    ...verifyFeatureDocs,
    [".agents/skills/muse-bootstrap-loop/SKILL.md", loopSkillText],
  ];
  const checkCountRe =
    /\b(\d+)(?:-check\b|\s+live\s+checks\b)|\bLive checks\s*\((\d+)\s+total\b/gi;
  for (const [docLabel, text] of checkCountDocs) {
    const matches = [...text.matchAll(checkCountRe)];
    if (matches.length === 0) {
      docIssues.push(
        `${docLabel} must state the live check count (${expectedCheckCount}).`,
      );
      continue;
    }
    for (const match of matches) {
      const value = Number(match[1] ?? match[2]);
      if (value !== expectedCheckCount) {
        docIssues.push(
          `${docLabel} mentions stale check count "${match[0]}" (expected ${expectedCheckCount}).`,
        );
      }
    }
  }

  const hardGuardsIdx = loopSkillText.indexOf("## Hard Guards");
  const hardGuardsBody =
    hardGuardsIdx === -1 ? loopSkillText : loopSkillText.slice(hardGuardsIdx);
  const controlledMatches = [
    ...hardGuardsBody.matchAll(/\b(\d+)\s+controlled\s+files\b/gi),
  ];
  if (controlledMatches.length === 0) {
    docIssues.push(
      `.agents/skills/muse-bootstrap-loop/SKILL.md ## Hard Guards must state the ratchet controlled file count (${expectedControlledCount}).`,
    );
  } else {
    for (const match of controlledMatches) {
      const value = Number(match[1]);
      if (value !== expectedControlledCount) {
        docIssues.push(
          `.agents/skills/muse-bootstrap-loop/SKILL.md mentions stale controlled file count "${match[0]}" (expected ${expectedControlledCount}).`,
        );
      }
    }
  }

  return docIssues;
}

{
  const baseArgs = {
    expectedCheckIds: ["a.one", "b.two"],
    expectedEvidenceKeys: ["alpha", "beta"],
    expectedControlledCount: 118,
    verifySkillText:
      "Live checks (2 total): `a.one`, `b.two`. Evidence: evidence.alpha, evidence.beta. 2-check suite.",
    verifyFeatureDocs: [["features/README.md", "Runs 2 live checks."]],
    loopSkillText:
      "## Hard Guards\nAcross all 118 controlled files in the 2-check suite.",
  };
  if (checkVerifyDocSync(baseArgs).length !== 0) {
    violations.push(
      "[verify-doc-sync] Self-test failed: synced fixture should return 0 issues.",
    );
  }
  const staleCheckCases = [
    [
      "stale -check count",
      {
        ...baseArgs,
        verifyFeatureDocs: [["features/a.md", "See the 43-check report."]],
      },
    ],
    [
      "stale live checks count",
      {
        ...baseArgs,
        verifyFeatureDocs: [["features/README.md", "Records 43 live checks."]],
      },
    ],
    [
      "stale Live checks (N total",
      {
        ...baseArgs,
        verifySkillText:
          "Live checks (43 total): `a.one`, `b.two`. evidence.alpha, evidence.beta.",
      },
    ],
    [
      "stale controlled files count",
      {
        ...baseArgs,
        loopSkillText:
          "## Hard Guards\nAcross all 110 controlled files in the 2-check suite.",
      },
    ],
    [
      "missing check ID",
      {
        ...baseArgs,
        verifySkillText:
          "Live checks (2 total): `a.one`. evidence.alpha, evidence.beta.",
      },
    ],
    [
      "missing evidence key",
      {
        ...baseArgs,
        verifySkillText:
          "Live checks (2 total): `a.one`, `b.two`. evidence.alpha.",
      },
    ],
    [
      "stale unknown check ID in verify skill",
      {
        ...baseArgs,
        verifySkillText:
          "Live checks (2 total): `a.one`, `b.two`, `feature.deleted_check`. evidence.alpha, evidence.beta.",
      },
    ],
    [
      "stale unknown evidence key in verify skill",
      {
        ...baseArgs,
        verifySkillText:
          "Live checks (2 total): `a.one`, `b.two`. evidence.alpha, evidence.beta, evidence.deletedKey.",
      },
    ],
  ];
  for (const [label, fixture] of staleCheckCases) {
    if (checkVerifyDocSync(fixture).length === 0) {
      violations.push(
        `[verify-doc-sync] Self-test failed: "${label}" fixture should be caught.`,
      );
    }
  }
}

{
  const verifyMusePath = path.join(REPO_ROOT, "scripts/verify-muse.mjs");
  const verifySkillPath = path.join(
    REPO_ROOT,
    ".agents/skills/verify-muse/SKILL.md",
  );
  const verifyFeaturesDir = path.join(
    REPO_ROOT,
    ".agents/skills/verify-muse/features",
  );
  const loopSkillDocPath = path.join(
    REPO_ROOT,
    ".agents/skills/muse-bootstrap-loop/SKILL.md",
  );
  if (
    existsSync(verifyMusePath) &&
    existsSync(verifySkillPath) &&
    existsSync(verifyFeaturesDir) &&
    existsSync(loopSkillDocPath)
  ) {
    const vmSource = stripSourceComments(readFileSync(verifyMusePath, "utf8"));
    const staticCheckIds = [
      ...vmSource.matchAll(/\brecord\(\s*["']([a-z0-9._-]+)["']/g),
    ].map((m) => m[1]);
    const dockingBlock = vmSource.match(
      /const\s+dockingScenarios\s*=\s*\[([\s\S]*?)\n\s*\];/,
    );
    const dynamicDockIds = dockingBlock
      ? [...dockingBlock[1].matchAll(/\bid:\s*["']([a-z0-9._-]+)["']/g)].map(
          (m) => `parity.dock_${m[1]}`,
        )
      : [];
    const expectedCheckIds = [...new Set([...staticCheckIds, ...dynamicDockIds])];
    const expectedEvidenceKeys = [
      ...new Set(
        [...vmSource.matchAll(/\bevidence\.([A-Za-z0-9_]+)\s*=/g)].map(
          (m) => m[1],
        ),
      ),
    ].sort();
    const expectedControlledCount = Object.keys(ratchetConfig.limits ?? {}).length;
    const verifyFeatureDocs = walkFiles(verifyFeaturesDir, (p) =>
      /\.md$/.test(p),
    ).map((filePath) => [rel(filePath), readFileSync(filePath, "utf8")]);
    for (const issue of checkVerifyDocSync({
      expectedCheckIds,
      expectedEvidenceKeys,
      expectedControlledCount,
      verifySkillText: readFileSync(verifySkillPath, "utf8"),
      verifyFeatureDocs,
      loopSkillText: readFileSync(loopSkillDocPath, "utf8"),
    })) {
      violations.push(`[verify-doc-sync] ${issue}`);
    }
  }
}

// 4f-sexies. Type-check v21+ Web and Control Plane test files against real
// @muse/shared, @muse/sandbox, and package contracts so Mock Drift cannot
// bypass pnpm typecheck (principle-encode-lessons-in-structure).
function typecheckPackageTests({
  packageDir,
  targetFiles,
  virtualFiles = new Map(),
  extraCompilerOptions = {},
  stripRootDir = false,
}) {
  const configPath = path.join(packageDir, "tsconfig.json");
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  if (configFile.error) {
    throw new Error(
      `Failed to read ${configPath}: ${ts.flattenDiagnosticMessageText(configFile.error.messageText, " ")}`,
    );
  }
  const raw = JSON.parse(JSON.stringify(configFile.config ?? {}));
  const relTargets = targetFiles.map((f) =>
    path.relative(packageDir, f).replaceAll(path.sep, "/"),
  );
  raw.include = [...(raw.include ?? []), ...relTargets];
  const baseCompilerOptions = raw.compilerOptions ?? {};
  const mergedPaths =
    baseCompilerOptions.paths || extraCompilerOptions.paths
      ? {
          ...(baseCompilerOptions.paths ?? {}),
          ...(extraCompilerOptions.paths ?? {}),
        }
      : undefined;
  raw.compilerOptions = {
    ...baseCompilerOptions,
    ...extraCompilerOptions,
    ...(mergedPaths ? { paths: mergedPaths } : {}),
    noEmit: true,
  };
  if (stripRootDir) {
    delete raw.compilerOptions.rootDir;
  }

  const parsed = ts.parseJsonConfigFileContent(raw, ts.sys, packageDir);
  const virtualMap = new Map();
  for (const [filePath, content] of virtualFiles.entries()) {
    virtualMap.set(path.resolve(filePath), content);
  }

  const baseHost = ts.createCompilerHost(parsed.options, true);
  const host = {
    ...baseHost,
    fileExists(fileName) {
      if (virtualMap.has(path.resolve(fileName))) return true;
      return baseHost.fileExists(fileName);
    },
    readFile(fileName) {
      const key = path.resolve(fileName);
      if (virtualMap.has(key)) return virtualMap.get(key);
      return baseHost.readFile(fileName);
    },
    getSourceFile(
      fileName,
      languageVersion,
      onError,
      shouldCreateNewSourceFile,
    ) {
      const key = path.resolve(fileName);
      if (virtualMap.has(key)) {
        return ts.createSourceFile(
          fileName,
          virtualMap.get(key),
          languageVersion,
          true,
        );
      }
      return baseHost.getSourceFile(
        fileName,
        languageVersion,
        onError,
        shouldCreateNewSourceFile,
      );
    },
  };

  const rootNames = [...new Set([...parsed.fileNames, ...virtualMap.keys()])];
  const program = ts.createProgram(rootNames, parsed.options, host);
  const byFile = new Map();
  for (const target of [...targetFiles.map((f) => path.resolve(f)), ...virtualMap.keys()]) {
    const sf = program.getSourceFile(target);
    if (!sf) {
      byFile.set(target, [
        { line: 1, code: 0, message: "Source file was not loaded into TypeScript program." },
      ]);
      continue;
    }
    const diagnostics = [
      ...program.getSyntacticDiagnostics(sf),
      ...program.getSemanticDiagnostics(sf),
    ];
    byFile.set(
      target,
      diagnostics.map((d) => ({
        line:
          d.file && typeof d.start === "number"
            ? d.file.getLineAndCharacterOfPosition(d.start).line + 1
            : 1,
        code: d.code,
        message: ts.flattenDiagnosticMessageText(d.messageText, " "),
      })),
    );
  }
  return { byFile };
}

function checkWebTestTypeSafety({
  webDir,
  targetFiles,
  virtualFiles = new Map(),
}) {
  return typecheckPackageTests({
    packageDir: webDir,
    targetFiles,
    virtualFiles,
  });
}

function checkControlPlaneTestTypeSafety({
  controlPlaneDir,
  targetFiles,
  virtualFiles = new Map(),
}) {
  return typecheckPackageTests({
    packageDir: controlPlaneDir,
    targetFiles,
    virtualFiles,
    stripRootDir: true,
    extraCompilerOptions: {
      paths: {
        "@muse/sandbox": ["../sandbox/src/app.ts"],
      },
    },
  });
}

{
  const webDir = path.join(REPO_ROOT, "packages/web");
  const webTestDir = path.join(webDir, "test");
  const v21PlusTestRe = /(?:^|\/)ticket\d+-v(?:2[1-9]|[3-9]\d|\d{3,})\b.*\.test\.tsx?$/;
  const webV21TestFiles = walkFiles(webTestDir, (p) =>
    v21PlusTestRe.test(path.relative(webTestDir, p).replaceAll(path.sep, "/")),
  ).sort();
  if (webV21TestFiles.length < 6) {
    violations.push(
      `[web-test-typecheck] Expected at least 6 v21+ Web test files under packages/web/test, found ${webV21TestFiles.length}.`,
    );
  } else {
    const validVirtualPath = path.resolve(
      webTestDir,
      "__guard_selftest_valid__.test.ts",
    );
    const driftVirtualPath = path.resolve(
      webTestDir,
      "__guard_selftest_drift__.test.ts",
    );
    const virtualFiles = new Map([
      [
        validVirtualPath,
        [
          'import type { ThreadDto } from "@muse/shared";',
          "export const validThread: ThreadDto = {",
          '  id: "main",',
          '  kind: "main",',
          '  title: "Main Chat",',
          "  pinned: true,",
          "  titleManuallySet: false,",
          "  archived: false,",
          "  lastReadAt: null,",
          "  unreadCount: 0,",
          '  createdAt: "2026-12-29T00:00:00.000Z",',
          '  updatedAt: "2026-12-29T00:00:00.000Z",',
          "};",
        ].join("\n"),
      ],
      [
        driftVirtualPath,
        [
          'import type { ArtifactDto, ThreadDto } from "@muse/shared";',
          "export const driftedThread: ThreadDto = {",
          '  id: "main",',
          '  kind: "main",',
          '  title: "Main Chat",',
          "  archived: false,",
          "  lastMessageAt: null,",
          "  unreadCount: 0,",
          '  createdAt: "2026-12-29T00:00:00.000Z",',
          '  updatedAt: "2026-12-29T00:00:00.000Z",',
          "};",
          "export const driftedArtifact: ArtifactDto = {",
          '  id: "art-1",',
          '  threadId: "main",',
          '  runId: null,',
          '  title: "Report",',
          '  kind: "document",',
          '  mimeType: "text/markdown",',
          "  size: 12,",
          '  createdAt: "2026-12-29T00:00:00.000Z",',
          "};",
        ].join("\n"),
      ],
    ]);
    const { byFile } = checkWebTestTypeSafety({
      webDir,
      targetFiles: webV21TestFiles,
      virtualFiles,
    });
    const validDiags = byFile.get(validVirtualPath) ?? [];
    if (validDiags.length !== 0) {
      violations.push(
        `[web-test-typecheck] Self-test failed: valid ThreadDto fixture produced ${validDiags.length} diagnostic(s): ${JSON.stringify(validDiags)}.`,
      );
    }
    const driftDiags = byFile.get(driftVirtualPath) ?? [];
    if (driftDiags.length < 2) {
      violations.push(
        `[web-test-typecheck] Self-test failed: drifted ThreadDto/ArtifactDto fixture expected >= 2 diagnostics, got ${driftDiags.length}.`,
      );
    }
    for (const file of webV21TestFiles) {
      const diags = byFile.get(path.resolve(file)) ?? [];
      for (const diag of diags) {
        violations.push(
          `[web-test-typecheck] ${rel(file)}:${diag.line} TS${diag.code}: ${diag.message}`,
        );
      }
    }
  }
}

// 4f-septies. Type-check v21+ Control Plane test files against live
// @muse/shared, @muse/sandbox, and Control Plane route/service contracts
// (principle-encode-lessons-in-structure).
{
  const controlPlaneDir = path.join(REPO_ROOT, "packages/control-plane");
  const controlPlaneTestDir = path.join(controlPlaneDir, "test");
  const v21PlusCpTestRe = /(?:^|\/)ticket\d+-v(?:2[1-9]|[3-9]\d|\d{3,})\b.*\.test\.ts$/;
  const controlPlaneV21TestFiles = walkFiles(controlPlaneTestDir, (p) =>
    v21PlusCpTestRe.test(
      path.relative(controlPlaneTestDir, p).replaceAll(path.sep, "/"),
    ),
  ).sort();
  if (controlPlaneV21TestFiles.length < 4) {
    violations.push(
      `[control-plane-test-typecheck] Expected at least 4 v21+ Control Plane test files under packages/control-plane/test, found ${controlPlaneV21TestFiles.length}.`,
    );
  } else {
    const validCpVirtualPath = path.resolve(
      controlPlaneTestDir,
      "__guard_selftest_cp_valid__.test.ts",
    );
    const driftCpVirtualPath = path.resolve(
      controlPlaneTestDir,
      "__guard_selftest_cp_drift__.test.ts",
    );
    const virtualFiles = new Map([
      [
        validCpVirtualPath,
        [
          'import { Hono } from "hono";',
          'import type { SandboxWorkspace } from "@muse/sandbox";',
          'import type { PolicyDto } from "@muse/shared";',
          'import type { MuseAppEnv } from "../src/http/context.js";',
          "export const validPolicy: PolicyDto = {",
          '  id: "pol-1",',
          '  name: "Allow example",',
          '  effect: "allow",',
          '  target: null,',
          '  connector: null,',
          '  action: null,',
          '  host: "example.com",',
          '  method: "GET",',
          '  path: "/",',
          '  description: null,',
          "  enabled: true,",
          "  priority: 100,",
          '  createdAt: "2026-12-29T00:00:00.000Z",',
          '  updatedAt: "2026-12-29T00:00:00.000Z",',
          "};",
          "export const validApp = new Hono<MuseAppEnv>();",
          "export type ValidWorkspaceRef = SandboxWorkspace;",
        ].join("\n"),
      ],
      [
        driftCpVirtualPath,
        [
          'import { Hono } from "hono";',
          'import type { PolicyDto } from "@muse/shared";',
          'import type { MuseAppEnv } from "../src/http/context.js";',
          'import type { AssistantSettingsRouteDeps } from "../src/http/routes/assistant-settings-routes.js";',
          'import { registerAssistantSettingsRoutes } from "../src/http/routes/assistant-settings-routes.js";',
          "declare const deps: AssistantSettingsRouteDeps;",
          "export const driftedPolicy: PolicyDto = {",
          '  id: "pol-1",',
          '  name: "Drifted",',
          '  effect: "allow",',
          "  bogusFlag: true,",
          "};",
          "declare const wrongApp: Hono<{ Variables: { wrong: true } }>;",
          "registerAssistantSettingsRoutes(wrongApp, deps);",
          "const rawToolResult: { content?: unknown } = { content: [] };",
          "export const unsafeIndex = rawToolResult.content[0];",
        ].join("\n"),
      ],
    ]);
    const { byFile } = checkControlPlaneTestTypeSafety({
      controlPlaneDir,
      targetFiles: controlPlaneV21TestFiles,
      virtualFiles,
    });
    const validDiags = byFile.get(validCpVirtualPath) ?? [];
    if (validDiags.length !== 0) {
      violations.push(
        `[control-plane-test-typecheck] Self-test failed: valid Control Plane fixture produced ${validDiags.length} diagnostic(s): ${JSON.stringify(validDiags)}.`,
      );
    }
    const driftDiags = byFile.get(driftCpVirtualPath) ?? [];
    const driftCodes = new Set(driftDiags.map((diag) => diag.code));
    if (
      driftDiags.length < 3 ||
      !driftCodes.has(2353) ||
      !driftCodes.has(2345) ||
      !driftCodes.has(18046)
    ) {
      violations.push(
        `[control-plane-test-typecheck] Self-test failed: drifted Control Plane fixture expected TS2353, TS2345, and TS18046, got ${JSON.stringify(driftDiags)}.`,
      );
    }
    for (const file of controlPlaneV21TestFiles) {
      const diags = byFile.get(path.resolve(file)) ?? [];
      for (const diag of diags) {
        violations.push(
          `[control-plane-test-typecheck] ${rel(file)}:${diag.line} TS${diag.code}: ${diag.message}`,
        );
      }
    }
  }
}

// 4f-octies. Repo-wide AST meta-guardrail asserting every non-health /api/*
// route registered under packages/control-plane/src/http/routes/*.ts is covered
// by a preceding registerNoStorePaths() call (same file or documented enclosing
// registrar) (principle-encode-lessons-in-structure).
function doesNoStorePatternCoverRoute(pattern, routePath) {
  if (pattern === routePath) return true;
  if (pattern.endsWith("/*")) {
    const base = pattern.slice(0, -2);
    return base === ""
      ? routePath.startsWith("/")
      : routePath === base || routePath.startsWith(`${base}/`);
  }
  const patternParts = pattern.split("/");
  const routeParts = routePath.split("/");
  if (patternParts.length !== routeParts.length) return false;
  return patternParts.every(
    (seg, idx) => seg === routeParts[idx] || seg.startsWith(":"),
  );
}

function scanRouteFileNoStoreInfo(source, fileLabel) {
  const sf = ts.createSourceFile(
    fileLabel,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const importedLocalNames = new Set();
  const importedNamespaceNames = new Set();
  const constStringArrays = new Map();
  const constStringScalars = new Map();
  const localPrefixHelpers = new Map();
  const registrations = [];
  const routes = [];
  const unanalyzableRoutes = [];
  const routeRegistrarCalls = new Map();
  const httpMethods = new Set([
    "get",
    "post",
    "put",
    "patch",
    "delete",
    "all",
    "head",
    "options",
  ]);
  const lineAt = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;

  const resolveStaticString = (node) => {
    const unwrapped = unwrapTsExpression(node);
    if (!unwrapped) return null;
    if (ts.isStringLiteralLike(unwrapped)) return unwrapped.text;
    if (ts.isIdentifier(unwrapped) && constStringScalars.has(unwrapped.text)) {
      return constStringScalars.get(unwrapped.text);
    }
    return null;
  };

  const resolveStringArray = (node) => {
    const unwrapped = unwrapTsExpression(node);
    if (!unwrapped) return [];
    if (ts.isArrayLiteralExpression(unwrapped)) {
      const values = [];
      for (const elem of unwrapped.elements) {
        const str = resolveStaticString(elem);
        if (str !== null) values.push(str);
      }
      return values;
    }
    if (ts.isIdentifier(unwrapped) && constStringArrays.has(unwrapped.text)) {
      return constStringArrays.get(unwrapped.text);
    }
    return [];
  };

  const extractPrefixTemplateSuffix = (node, paramName) => {
    const unwrapped = unwrapTsExpression(node);
    if (!unwrapped) return null;
    if (ts.isIdentifier(unwrapped) && unwrapped.text === paramName) return "";
    if (
      ts.isTemplateExpression(unwrapped) &&
      unwrapped.head.text === "" &&
      unwrapped.templateSpans.length === 1
    ) {
      const span = unwrapped.templateSpans[0];
      const expr = unwrapTsExpression(span.expression);
      if (expr && ts.isIdentifier(expr) && expr.text === paramName) {
        return span.literal.text;
      }
    }
    return null;
  };

  const isAppReceiver = (expr) => {
    let current = unwrapTsExpression(expr);
    while (current) {
      if (ts.isIdentifier(current)) return current.text === "app";
      if (
        ts.isCallExpression(current) &&
        ts.isPropertyAccessExpression(current.expression) &&
        (httpMethods.has(current.expression.name.text) ||
          current.expression.name.text === "on" ||
          current.expression.name.text === "route")
      ) {
        current = unwrapTsExpression(current.expression.expression);
        continue;
      }
      return false;
    }
    return false;
  };

  const parseAppRouteCall = (node) => {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) {
      return null;
    }
    if (!isAppReceiver(node.expression.expression)) return null;
    const methodName = node.expression.name.text;
    if (httpMethods.has(methodName) && node.arguments.length >= 2) {
      return { method: methodName, pathArg: node.arguments[0] };
    }
    if (methodName === "on" && node.arguments.length >= 3) {
      const rawMethod = resolveStaticString(node.arguments[0]);
      return {
        method: rawMethod ? rawMethod.toLowerCase() : "on",
        pathArg: node.arguments[1],
      };
    }
    if (methodName === "route" && node.arguments.length >= 2) {
      return { method: "route", pathArg: node.arguments[0] };
    }
    return null;
  };

  const isRegisterNoStoreCall = (node) => {
    if (
      !ts.isCallExpression(node) ||
      node.arguments.length < 2 ||
      !ts.isIdentifier(node.arguments[0]) ||
      node.arguments[0].text !== "app"
    ) {
      return false;
    }
    if (ts.isIdentifier(node.expression)) {
      return importedLocalNames.has(node.expression.text);
    }
    return (
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      importedNamespaceNames.has(node.expression.expression.text) &&
      node.expression.name.text === "registerNoStorePaths"
    );
  };

  const isConstDeclaration = (varDecl) =>
    ts.isVariableDeclarationList(varDecl.parent) &&
    (varDecl.parent.flags & ts.NodeFlags.Const) !== 0;

  const isConditionalBoundary = (node) =>
    ts.isIfStatement(node) ||
    ts.isConditionalExpression(node) ||
    ts.isSwitchStatement(node) ||
    ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node) ||
    ts.isCatchClause(node);

  const collectHelperBodyRoutes = (fnNode, helperName, enclosingFn) => {
    if (!fnNode.body || fnNode.parameters.length !== 1) return;
    const paramNameNode = fnNode.parameters[0].name;
    if (!ts.isIdentifier(paramNameNode)) return;
    const paramName = paramNameNode.text;
    const helperRoutes = [];
    const walkHelper = (node) => {
      const parsedRoute = parseAppRouteCall(node);
      if (parsedRoute) {
        const suffix = extractPrefixTemplateSuffix(parsedRoute.pathArg, paramName);
        if (suffix !== null) {
          helperRoutes.push({ method: parsedRoute.method, suffix });
        }
      }
      ts.forEachChild(node, walkHelper);
    };
    walkHelper(fnNode.body);
    if (helperRoutes.length > 0) {
      localPrefixHelpers.set(`${enclosingFn}::${helperName}`, {
        fnNode,
        routes: helperRoutes,
      });
    }
  };

  const helperFunctionNodes = new Set();

  const collectDeclarations = (node, enclosingFn) => {
    let nextEnclosingFn = enclosingFn;
    if (ts.isFunctionDeclaration(node) && node.name && enclosingFn === "<top>") {
      nextEnclosingFn = node.name.text;
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      enclosingFn === "<top>" &&
      node.initializer
    ) {
      const init = unwrapTsExpression(node.initializer);
      if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
        nextEnclosingFn = node.name.text;
      }
    }

    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      (node.moduleSpecifier.text === "../no-store.js" ||
        node.moduleSpecifier.text === "./no-store.js") &&
      !node.importClause?.isTypeOnly &&
      node.importClause?.namedBindings
    ) {
      const { namedBindings } = node.importClause;
      if (ts.isNamedImports(namedBindings)) {
        for (const spec of namedBindings.elements) {
          if (spec.isTypeOnly) continue;
          const importedName = spec.propertyName?.text ?? spec.name.text;
          if (importedName === "registerNoStorePaths") {
            importedLocalNames.add(spec.name.text);
          }
        }
      } else if (ts.isNamespaceImport(namedBindings)) {
        importedNamespaceNames.add(namedBindings.name.text);
      }
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      if (node.initializer) {
        const init = unwrapTsExpression(node.initializer);
        if (init && isConstDeclaration(node) && ts.isStringLiteralLike(init)) {
          constStringScalars.set(node.name.text, init.text);
        } else if (init && isConstDeclaration(node) && ts.isArrayLiteralExpression(init)) {
          const items = [];
          for (const elem of init.elements) {
            const str = resolveStaticString(elem);
            if (str !== null) items.push(str);
          }
          if (items.length === init.elements.length) {
            constStringArrays.set(node.name.text, items);
          }
        } else if (
          init &&
          (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
        ) {
          collectHelperBodyRoutes(init, node.name.text, enclosingFn);
          if (localPrefixHelpers.has(`${enclosingFn}::${node.name.text}`)) {
            helperFunctionNodes.add(init);
          }
        }
      }
    } else if (ts.isFunctionDeclaration(node) && node.name) {
      collectHelperBodyRoutes(node, node.name.text, enclosingFn);
      if (localPrefixHelpers.has(`${enclosingFn}::${node.name.text}`)) {
        helperFunctionNodes.add(node);
      }
    }
    ts.forEachChild(node, (child) => collectDeclarations(child, nextEnclosingFn));
  };
  collectDeclarations(sf, "<top>");

  const collectCalls = (node, enclosingFn, isConditional) => {
    if (helperFunctionNodes.has(node)) return;

    let nextEnclosingFn = enclosingFn;
    if (ts.isFunctionDeclaration(node) && node.name && enclosingFn === "<top>") {
      nextEnclosingFn = node.name.text;
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      enclosingFn === "<top>" &&
      node.initializer
    ) {
      const init = unwrapTsExpression(node.initializer);
      if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
        nextEnclosingFn = node.name.text;
      }
    }
    const nextConditional = isConditional || isConditionalBoundary(node);

    if (isRegisterNoStoreCall(node)) {
      const pos = node.getStart(sf);
      for (const pattern of resolveStringArray(node.arguments[1])) {
        registrations.push({
          pattern,
          pos,
          enclosingFn: nextEnclosingFn,
          isConditional: nextConditional,
        });
      }
    } else {
      const parsedRoute = parseAppRouteCall(node);
      if (parsedRoute) {
        const routePath = resolveStaticString(parsedRoute.pathArg);
        const pos = node.getStart(sf);
        if (routePath === null) {
          unanalyzableRoutes.push({
            method: parsedRoute.method,
            exprText: parsedRoute.pathArg.getText(sf),
            line: lineAt(pos),
          });
        } else if (routePath === "/api" || routePath.startsWith("/api/")) {
          routes.push({
            method: parsedRoute.method,
            routePath,
            pos,
            line: lineAt(pos),
            enclosingFn: nextEnclosingFn,
          });
        }
      } else if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.arguments.length >= 1
      ) {
        const callee = node.expression.text;
        const helper =
          localPrefixHelpers.get(`${nextEnclosingFn}::${callee}`) ??
          localPrefixHelpers.get(`<top>::${callee}`);
        if (helper) {
          const prefix = resolveStaticString(node.arguments[0]);
          const pos = node.getStart(sf);
          const line = lineAt(pos);
          if (prefix === null) {
            unanalyzableRoutes.push({
              method: callee,
              exprText: node.arguments[0].getText(sf),
              line,
            });
          } else if (prefix === "/api" || prefix.startsWith("/api/")) {
            for (const inner of helper.routes) {
              routes.push({
                method: inner.method,
                routePath: `${prefix}${inner.suffix}`,
                pos,
                line,
                enclosingFn: nextEnclosingFn,
              });
            }
          }
        }
        if (
          /^register\w*Routes$/.test(callee) &&
          ts.isIdentifier(node.arguments[0]) &&
          node.arguments[0].text === "app"
        ) {
          const pos = node.getStart(sf);
          const prev = routeRegistrarCalls.get(callee);
          if (prev === undefined || pos < prev.pos) {
            routeRegistrarCalls.set(callee, {
              pos,
              enclosingFn: nextEnclosingFn,
              isConditional: nextConditional,
            });
          }
        }
      }
    }
    ts.forEachChild(node, (child) =>
      collectCalls(child, nextEnclosingFn, nextConditional),
    );
  };
  collectCalls(sf, "<top>", false);

  return { registrations, routes, unanalyzableRoutes, routeRegistrarCalls };
}

function scanAllAuthenticatedRoutesNoStore({
  files,
  enclosingRegistrars = {},
}) {
  const parsed = new Map();
  let routeCount = 0;
  for (const [fileLabel, source] of files.entries()) {
    const info = scanRouteFileNoStoreInfo(source, fileLabel);
    parsed.set(fileLabel, info);
    routeCount += info.routes.length;
  }

  const issues = [];
  for (const [fileLabel, info] of parsed.entries()) {
    for (const dyn of info.unanalyzableRoutes) {
      issues.push(
        `${fileLabel}:${dyn.line} ${dyn.method.toUpperCase()} (${dyn.exprText}) uses an unanalyzable dynamic route path that cannot be verified for registerNoStorePaths() coverage.`,
      );
    }
    for (const route of info.routes) {
      if (route.method === "get" && route.routePath === "/api/health") {
        continue;
      }
      const coveredLocally = info.registrations.some(
        (reg) =>
          !reg.isConditional &&
          reg.enclosingFn === route.enclosingFn &&
          reg.pos < route.pos &&
          doesNoStorePatternCoverRoute(reg.pattern, route.routePath),
      );
      if (coveredLocally) continue;

      const enclosing = enclosingRegistrars[fileLabel];
      if (enclosing) {
        const parentInfo = parsed.get(enclosing.parentFile);
        const callSite = parentInfo?.routeRegistrarCalls.get(enclosing.callName);
        if (
          parentInfo &&
          callSite !== undefined &&
          parentInfo.registrations.some(
            (reg) =>
              !reg.isConditional &&
              reg.enclosingFn === callSite.enclosingFn &&
              reg.pos < callSite.pos &&
              doesNoStorePatternCoverRoute(reg.pattern, route.routePath),
          )
        ) {
          continue;
        }
      }

      issues.push(
        `${fileLabel}:${route.line} ${route.method.toUpperCase()} ${route.routePath} is not covered by a preceding registerNoStorePaths() call.`,
      );
    }
  }

  return { issues, routeCount };
}

{
  // Built-in in-memory valid and unprotected self-test fixtures for
  // [all-authenticated-routes-no-store].
  const allNoStoreSelfTests = [
    {
      name: "valid root + wildcard + exempt GET /api/health",
      files: new Map([
        [
          "valid.ts",
          [
            'import { registerNoStorePaths } from "../no-store.js";',
            'registerNoStorePaths(app, ["/api/items", "/api/items/*"]);',
            'app.get("/api/health", (c) => c.json({ ok: true }));',
            'app.get("/api/items", (c) => c.json([]));',
            'app.get("/api/items/:id", (c) => c.json({}));',
          ].join("\n"),
        ],
      ]),
      expectValid: true,
    },
    {
      name: "valid aliased import + as const array + expanded local prefix helper",
      files: new Map([
        [
          "helper-valid.ts",
          [
            'import { registerNoStorePaths as applyNoStore } from "../no-store.js";',
            'const PATHS = ["/api/sub", "/api/sub/*"] as const;',
            "applyNoStore(app, PATHS);",
            "const registerSubRoutes = (prefix: string) => {",
            "  app.get(prefix, () => {});",
            "  app.put(`${prefix}/:id`, () => {});",
            "};",
            'registerSubRoutes("/api/sub");',
          ].join("\n"),
        ],
      ]),
      expectValid: true,
    },
    {
      name: "valid child route covered by enclosing registrar before call",
      files: new Map([
        [
          "parent.ts",
          [
            'import { registerNoStorePaths } from "../no-store.js";',
            'registerNoStorePaths(app, ["/api/child", "/api/child/*"]);',
            "registerChildRoutes(app, deps);",
          ].join("\n"),
        ],
        [
          "child.ts",
          [
            'app.get("/api/child", () => {});',
            'app.delete("/api/child/:id", () => {});',
          ].join("\n"),
        ],
      ]),
      enclosingRegistrars: {
        "child.ts": { parentFile: "parent.ts", callName: "registerChildRoutes" },
      },
      expectValid: true,
    },
    {
      name: "invalid unprotected GET /api/secret",
      files: new Map([
        ["missing.ts", 'app.get("/api/secret", () => {});'],
      ]),
      expectValid: false,
    },
    {
      name: "invalid registerNoStorePaths placed after GET /api/secret",
      files: new Map([
        [
          "late.ts",
          [
            'import { registerNoStorePaths } from "../no-store.js";',
            'app.get("/api/secret", () => {});',
            'registerNoStorePaths(app, ["/api/secret"]);',
          ].join("\n"),
        ],
      ]),
      expectValid: false,
    },
    {
      name: "invalid import type registerNoStorePaths stub",
      files: new Map([
        [
          "type-only.ts",
          [
            'import type { registerNoStorePaths } from "../no-store.js";',
            'registerNoStorePaths(app, ["/api/secret"]);',
            'app.get("/api/secret", () => {});',
          ].join("\n"),
        ],
      ]),
      expectValid: false,
    },
    {
      name: "invalid partial coverage leaves GET /api/foo/:id and GET /api/bar uncovered",
      files: new Map([
        [
          "partial.ts",
          [
            'import { registerNoStorePaths } from "../no-store.js";',
            'registerNoStorePaths(app, ["/api/foo"]);',
            'app.get("/api/foo", () => {});',
            'app.get("/api/foo/:id", () => {});',
            'app.get("/api/bar", () => {});',
          ].join("\n"),
        ],
      ]),
      expectValid: false,
      expectedIssueCount: 2,
      expectedIssueSubstrings: ["GET /api/foo/:id", "GET /api/bar"],
    },
    {
      name: "invalid non-GET POST /api/health and GET /api/health/details without no-store",
      files: new Map([
        [
          "health.ts",
          [
            'app.get("/api/health", () => {});',
            'app.post("/api/health", () => {});',
            'app.get("/api/health/details", () => {});',
          ].join("\n"),
        ],
      ]),
      expectValid: false,
      expectedIssueCount: 2,
      expectedIssueSubstrings: ["POST /api/health", "GET /api/health/details"],
    },
    {
      name: "invalid uncovered expanded prefix helper route",
      files: new Map([
        [
          "helper-invalid.ts",
          [
            'import { registerNoStorePaths } from "../no-store.js";',
            'registerNoStorePaths(app, ["/api/other"]);',
            "const registerSubRoutes = (prefix: string) => {",
            "  app.get(prefix, () => {});",
            "  app.post(`${prefix}/:id`, () => {});",
            "};",
            'registerSubRoutes("/api/sub");',
          ].join("\n"),
        ],
      ]),
      expectValid: false,
      expectedIssueCount: 2,
      expectedIssueSubstrings: ["GET /api/sub", "POST /api/sub/:id"],
    },
    {
      name: "invalid cross-function registerNoStorePaths does not protect separate registrar",
      files: new Map([
        [
          "cross-fn.ts",
          [
            'import { registerNoStorePaths } from "../no-store.js";',
            "export function registerFirst(app: any) {",
            '  registerNoStorePaths(app, ["/api/secret"]);',
            "}",
            "export function registerSecond(app: any) {",
            '  app.get("/api/secret", () => {});',
            "}",
          ].join("\n"),
        ],
      ]),
      expectValid: false,
      expectedIssueCount: 1,
      expectedIssueSubstrings: ["GET /api/secret"],
    },
    {
      name: "invalid conditional registerNoStorePaths inside if branch does not protect route",
      files: new Map([
        [
          "conditional.ts",
          [
            'import { registerNoStorePaths } from "../no-store.js";',
            "export function registerCond(app: any, flag: boolean) {",
            '  if (flag) { registerNoStorePaths(app, ["/api/secret"]); }',
            '  app.get("/api/secret", () => {});',
            "}",
          ].join("\n"),
        ],
      ]),
      expectValid: false,
      expectedIssueCount: 1,
      expectedIssueSubstrings: ["GET /api/secret"],
    },
    {
      name: "invalid app.on, chained .post, and unanalyzable dynamic path fail closed",
      files: new Map([
        [
          "fail-closed.ts",
          [
            'import { registerNoStorePaths } from "../no-store.js";',
            'registerNoStorePaths(app, ["/api/ok"]);',
            'app.get("/api/ok", () => {}).post("/api/chained", () => {});',
            'app.on("GET", "/api/on-secret", () => {});',
            "declare const dynamicRoute: string;",
            "app.get(dynamicRoute, () => {});",
          ].join("\n"),
        ],
      ]),
      expectValid: false,
      expectedIssueCount: 3,
      expectedIssueSubstrings: [
        "POST /api/chained",
        "GET /api/on-secret",
        "unanalyzable dynamic route path",
      ],
    },
    {
      name: "invalid enclosing registrar registers no-store after child call",
      files: new Map([
        [
          "parent-late.ts",
          [
            'import { registerNoStorePaths } from "../no-store.js";',
            "registerChildRoutes(app, deps);",
            'registerNoStorePaths(app, ["/api/child", "/api/child/*"]);',
          ].join("\n"),
        ],
        [
          "child-late.ts",
          ['app.get("/api/child", () => {});'].join("\n"),
        ],
      ]),
      enclosingRegistrars: {
        "child-late.ts": {
          parentFile: "parent-late.ts",
          callName: "registerChildRoutes",
        },
      },
      expectValid: false,
      expectedIssueCount: 1,
      expectedIssueSubstrings: ["GET /api/child"],
    },
  ];

  for (const fixture of allNoStoreSelfTests) {
    const result = scanAllAuthenticatedRoutesNoStore({
      files: fixture.files,
      enclosingRegistrars: fixture.enclosingRegistrars ?? {},
    });
    const isValid = result.issues.length === 0;
    const countMismatch =
      fixture.expectedIssueCount !== undefined &&
      result.issues.length !== fixture.expectedIssueCount;
    const missingSubstring = (fixture.expectedIssueSubstrings ?? []).find(
      (sub) => !result.issues.some((issue) => issue.includes(sub)),
    );
    if (isValid !== fixture.expectValid || countMismatch || missingSubstring) {
      violations.push(
        `[all-authenticated-routes-no-store] Self-test failed for "${fixture.name}": expected valid=${fixture.expectValid}, count=${fixture.expectedIssueCount ?? "any"}, missing=${missingSubstring ?? "none"}, got issues=${JSON.stringify(result.issues)}.`,
      );
    }
  }

  const routesDir = path.join(REPO_ROOT, "packages/control-plane/src/http/routes");
  const routeFiles = walkFiles(routesDir, (p) => p.endsWith(".ts")).sort();
  if (routeFiles.length < 15) {
    violations.push(
      `[all-authenticated-routes-no-store] Expected at least 15 route files under packages/control-plane/src/http/routes, found ${routeFiles.length}.`,
    );
  } else {
    const fileMap = new Map();
    for (const absPath of routeFiles) {
      fileMap.set(rel(absPath), readFileSync(absPath, "utf8"));
    }
    const { issues, routeCount } = scanAllAuthenticatedRoutesNoStore({
      files: fileMap,
      enclosingRegistrars: {},
    });
    if (routeCount < 100) {
      violations.push(
        `[all-authenticated-routes-no-store] Expected at least 100 registered /api/* routes under packages/control-plane/src/http/routes, found ${routeCount}.`,
      );
    }
    for (const issue of issues) {
      violations.push(`[all-authenticated-routes-no-store] ${issue}`);
    }
  }
}

// 4f-novies. Repo-wide Web hook error-localization AST guardrail:
// notice objects ({ kind: "error", text: ... }) and set*Notice/reportNotice calls
// under packages/web/src/hooks/*.ts must never pass raw errorMessage(),
// instanceof Error ? error.message : ..., raw caught .message, tracked raw
// variables, or unwrapped local helpers without wrapping in translateError()/t()/tr()/translateText()
// (principle-encode-lessons-in-structure).
function scanRawHookNoticeErrors(source, fileName = "hook.ts") {
  const issues = [];
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const rawErrorMessageFns = new Set(["errorMessage"]);
  const rawErrorNamespaces = new Set();
  const safeTranslateFns = new Set([
    "translateError",
    "t",
    "tr",
    "translateText",
  ]);
  const unsafeLocalHelpers = new Set();

  for (const stmt of sf.statements) {
    if (
      !ts.isImportDeclaration(stmt) ||
      !ts.isStringLiteral(stmt.moduleSpecifier) ||
      !stmt.importClause ||
      stmt.importClause.isTypeOnly
    ) {
      continue;
    }
    const spec = stmt.moduleSpecifier.text;
    const namedBindings = stmt.importClause.namedBindings;
    if (!namedBindings) continue;
    if (ts.isNamespaceImport(namedBindings) && /errors(?:\.[jt]s)?$/.test(spec)) {
      rawErrorNamespaces.add(namedBindings.name.text);
    } else if (ts.isNamedImports(namedBindings)) {
      for (const el of namedBindings.elements) {
        if (el.isTypeOnly) continue;
        const imported = el.propertyName ? el.propertyName.text : el.name.text;
        const local = el.name.text;
        if (imported === "errorMessage") {
          rawErrorMessageFns.add(local);
        }
        if (
          spec.includes("i18n") &&
          (imported === "translateError" ||
            imported === "tr" ||
            imported === "translateText")
        ) {
          safeTranslateFns.add(local);
        }
      }
    }
  }

  const isSafeTranslateCallee = (expr) => {
    const callee = unwrapTsExpression(expr);
    if (ts.isIdentifier(callee)) return safeTranslateFns.has(callee.text);
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "i18n" &&
      (callee.name.text === "t" || callee.name.text === "tr")
    ) {
      return true;
    }
    return false;
  };

  const isRawErrorMessageCallee = (expr) => {
    const callee = unwrapTsExpression(expr);
    if (ts.isIdentifier(callee)) return rawErrorMessageFns.has(callee.text);
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      rawErrorNamespaces.has(callee.expression.text) &&
      callee.name.text === "errorMessage"
    ) {
      return true;
    }
    return false;
  };

  const isInstanceofErrorCheck = (expr) => {
    const cur = unwrapTsExpression(expr);
    if (ts.isBinaryExpression(cur)) {
      if (cur.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword) {
        const right = unwrapTsExpression(cur.right);
        return (
          ts.isIdentifier(right) &&
          (right.text === "Error" ||
            right.text === "ApiError" ||
            right.text === "DOMException")
        );
      }
      if (
        cur.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        cur.operatorToken.kind === ts.SyntaxKind.BarBarToken
      ) {
        return (
          isInstanceofErrorCheck(cur.left) || isInstanceofErrorCheck(cur.right)
        );
      }
    }
    if (
      ts.isPrefixUnaryExpression(cur) &&
      cur.operator === ts.SyntaxKind.ExclamationToken
    ) {
      return isInstanceofErrorCheck(cur.operand);
    }
    return false;
  };

  const getSafeTranslateVarsArg = (callExpr) => {
    const callee = unwrapTsExpression(callExpr.expression);
    if (ts.isIdentifier(callee)) {
      if (callee.text === "translateText") {
        return callExpr.arguments.length >= 3 ? callExpr.arguments[2] : null;
      }
      if (callee.text === "t" || callee.text === "tr" || safeTranslateFns.has(callee.text)) {
        return callExpr.arguments.length >= 2 ? callExpr.arguments[1] : null;
      }
    }
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "i18n" &&
      (callee.name.text === "t" || callee.name.text === "tr")
    ) {
      return callExpr.arguments.length >= 2 ? callExpr.arguments[1] : null;
    }
    return null;
  };

  const isMessageKeyAccess = (cur) => {
    if (ts.isPropertyAccessExpression(cur) && cur.name.text === "message") {
      return unwrapTsExpression(cur.expression);
    }
    if (ts.isElementAccessExpression(cur) && cur.argumentExpression) {
      const arg = unwrapTsExpression(cur.argumentExpression);
      if (ts.isStringLiteral(arg) && arg.text === "message") {
        return unwrapTsExpression(cur.expression);
      }
    }
    return null;
  };

  const hasRawMessageAccess = (expr) => {
    const cur = unwrapTsExpression(expr);
    if (ts.isCallExpression(cur) && isSafeTranslateCallee(cur.expression)) {
      const varsArg = getSafeTranslateVarsArg(cur);
      if (varsArg && ts.isObjectLiteralExpression(unwrapTsExpression(varsArg))) {
        const obj = unwrapTsExpression(varsArg);
        for (const prop of obj.properties) {
          if (ts.isPropertyAssignment(prop) && hasRawMessageAccess(prop.initializer)) {
            return true;
          }
        }
      }
      return false;
    }
    if (isMessageKeyAccess(cur)) {
      return true;
    }
    if (
      ts.isCallExpression(cur) &&
      ts.isPropertyAccessExpression(cur.expression) &&
      hasRawMessageAccess(cur.expression.expression)
    ) {
      return true;
    }
    if (ts.isConditionalExpression(cur)) {
      return (
        hasRawMessageAccess(cur.whenTrue) || hasRawMessageAccess(cur.whenFalse)
      );
    }
    if (ts.isBinaryExpression(cur)) {
      const kind = cur.operatorToken.kind;
      if (
        kind === ts.SyntaxKind.QuestionQuestionToken ||
        kind === ts.SyntaxKind.BarBarToken ||
        kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        kind === ts.SyntaxKind.PlusToken
      ) {
        return hasRawMessageAccess(cur.left) || hasRawMessageAccess(cur.right);
      }
    }
    if (ts.isTemplateExpression(cur)) {
      return cur.templateSpans.some((span) =>
        hasRawMessageAccess(span.expression),
      );
    }
    return false;
  };

  const lookupScope = (scopes, name) => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      if (scopes[i].has(name)) return { scope: scopes[i], entry: scopes[i].get(name) };
    }
    return null;
  };

  const findRawErrorExpr = (
    expr,
    scopes,
    allowUnsafeHelpers = true,
    allowErrorMessageFn = false,
  ) => {
    const cur = unwrapTsExpression(expr);
    if (ts.isCallExpression(cur)) {
      if (isSafeTranslateCallee(cur.expression)) {
        // translateText/t/tr only translate the template string, NOT interpolation vars.
        const varsArg = getSafeTranslateVarsArg(cur);
        if (varsArg) {
          const obj = unwrapTsExpression(varsArg);
          if (ts.isObjectLiteralExpression(obj)) {
            for (const prop of obj.properties) {
              const valueExpr = ts.isPropertyAssignment(prop)
                ? prop.initializer
                : ts.isShorthandPropertyAssignment(prop)
                  ? prop.name
                  : null;
              if (!valueExpr) continue;
              const hit = findRawErrorExprWithMethodTrim(
                valueExpr,
                scopes,
                allowUnsafeHelpers,
                allowErrorMessageFn,
              );
              if (hit) {
                return `untranslated interpolation arg (${hit})`;
              }
            }
          }
        }
        return null;
      }
      if (isRawErrorMessageCallee(cur.expression)) {
        if (allowErrorMessageFn) return null;
        return `raw errorMessage() call (${cur.getText(sf).replace(/\s+/g, " ")})`;
      }
      if (allowUnsafeHelpers && ts.isIdentifier(cur.expression)) {
        const hit = lookupScope(scopes, cur.expression.text);
        const shadowedSafe = hit && hit.entry?.kind === "safe";
        if (unsafeLocalHelpers.has(cur.expression.text) && !shadowedSafe) {
          return `helper ${cur.expression.text}() returns unwrapped raw error`;
        }
      }
      return null;
    }
    if (ts.isConditionalExpression(cur)) {
      if (
        isInstanceofErrorCheck(cur.condition) &&
        (hasRawMessageAccess(cur.whenTrue) || hasRawMessageAccess(cur.whenFalse))
      ) {
        return `raw instanceof Error .message expression (${cur.getText(sf).replace(/\s+/g, " ")})`;
      }
      return (
        findRawErrorExpr(cur.whenTrue, scopes, allowUnsafeHelpers, allowErrorMessageFn) ??
        findRawErrorExpr(cur.whenFalse, scopes, allowUnsafeHelpers, allowErrorMessageFn)
      );
    }
    const msgTarget = isMessageKeyAccess(cur);
    if (msgTarget && ts.isIdentifier(msgTarget)) {
      const hit = lookupScope(scopes, msgTarget.text);
      if (hit?.entry?.kind === "catch-error") {
        return `raw caught error message (${cur.getText(sf)})`;
      }
      return null;
    }
    if (ts.isCallExpression(cur) === false && ts.isBinaryExpression(cur)) {
      const kind = cur.operatorToken.kind;
      if (
        kind === ts.SyntaxKind.QuestionQuestionToken ||
        kind === ts.SyntaxKind.BarBarToken ||
        kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        kind === ts.SyntaxKind.PlusToken
      ) {
        return (
          findRawErrorExpr(cur.left, scopes, allowUnsafeHelpers, allowErrorMessageFn) ??
          findRawErrorExpr(cur.right, scopes, allowUnsafeHelpers, allowErrorMessageFn)
        );
      }
    }
    if (ts.isTemplateExpression(cur)) {
      for (const span of cur.templateSpans) {
        const hit = findRawErrorExpr(
          span.expression,
          scopes,
          allowUnsafeHelpers,
          allowErrorMessageFn,
        );
        if (hit) return hit;
      }
      return null;
    }
    if (ts.isIdentifier(cur)) {
      const hit = lookupScope(scopes, cur.text);
      if (hit?.entry?.kind === "raw-error") {
        if (allowErrorMessageFn && hit.entry.fromErrorMessageOnly) return null;
        return `variable "${cur.text}" holds ${hit.entry.detail}`;
      }
      return null;
    }
    return null;
  };

  const findRawErrorExprWithMethodTrim = (
    expr,
    scopes,
    allowUnsafeHelpers = true,
    allowErrorMessageFn = false,
  ) => {
    const cur = unwrapTsExpression(expr);
    if (
      ts.isCallExpression(cur) &&
      !isSafeTranslateCallee(cur.expression) &&
      !isRawErrorMessageCallee(cur.expression) &&
      ts.isPropertyAccessExpression(cur.expression)
    ) {
      const base = findRawErrorExprWithMethodTrim(
        cur.expression.expression,
        scopes,
        allowUnsafeHelpers,
        allowErrorMessageFn,
      );
      if (base) return base;
    }
    return findRawErrorExpr(expr, scopes, allowUnsafeHelpers, allowErrorMessageFn);
  };

  const checkFunctionReturnsRawError = (fnNode) => {
    if (!fnNode.body) return false;
    const paramScope = new Map();
    for (const param of fnNode.parameters) {
      const names = new Set();
      collectBindingNames(param.name, names);
      for (const name of names) {
        paramScope.set(name, { kind: "catch-error" });
      }
    }
    if (!ts.isBlock(fnNode.body)) {
      return Boolean(
        findRawErrorExprWithMethodTrim(fnNode.body, [paramScope], false),
      );
    }
    let found = false;
    const walkReturns = (node, scopes) => {
      if (found) return;
      if (node !== fnNode.body && ts.isFunctionLike(node)) return;
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
        const currentScope = scopes[scopes.length - 1];
        const detail = node.initializer
          ? findRawErrorExprWithMethodTrim(node.initializer, scopes, false)
          : null;
        currentScope.set(
          node.name.text,
          detail ? { kind: "raw-error", detail } : { kind: "safe" },
        );
        return;
      }
      if (
        ts.isBinaryExpression(node) &&
        (node.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
          node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionEqualsToken ||
          node.operatorToken.kind === ts.SyntaxKind.BarBarEqualsToken) &&
        ts.isIdentifier(node.left)
      ) {
        const detail = findRawErrorExprWithMethodTrim(node.right, scopes, false);
        const hit = lookupScope(scopes, node.left.text);
        const targetScope = hit ? hit.scope : scopes[scopes.length - 1];
        if (detail) {
          targetScope.set(node.left.text, { kind: "raw-error", detail });
        } else if (node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
          targetScope.set(node.left.text, { kind: "safe" });
        }
        return;
      }
      if (ts.isReturnStatement(node) && node.expression) {
        if (findRawErrorExprWithMethodTrim(node.expression, scopes, false)) {
          found = true;
          return;
        }
      }
      if (node !== fnNode.body && ts.isBlock(node)) {
        const nextScopes = [...scopes, new Map()];
        ts.forEachChild(node, (child) => walkReturns(child, nextScopes));
        return;
      }
      ts.forEachChild(node, (child) => walkReturns(child, scopes));
    };
    walkReturns(fnNode.body, [paramScope, new Map()]);
    return found;
  };

  // Pre-scan module-level and inner local helper functions.
  const prescanHelpers = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      if (checkFunctionReturnsRawError(node)) {
        unsafeLocalHelpers.add(node.name.text);
      }
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) ||
        ts.isFunctionExpression(node.initializer))
    ) {
      if (checkFunctionReturnsRawError(node.initializer)) {
        unsafeLocalHelpers.add(node.name.text);
      }
    }
    ts.forEachChild(node, prescanHelpers);
  };
  prescanHelpers(sf);

  const isScopeNode = (node) =>
    ts.isBlock(node) ||
    ts.isCaseBlock(node) ||
    ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isCatchClause(node) ||
    ts.isFunctionLike(node);

  const isNoticeSetterCall = (expr) => {
    const callee = unwrapTsExpression(expr);
    if (ts.isIdentifier(callee)) {
      return /^(?:set|report)[A-Za-z0-9]*Notice$/.test(callee.text);
    }
    if (ts.isPropertyAccessExpression(callee)) {
      return /^(?:set|report)[A-Za-z0-9]*Notice$/.test(callee.name.text);
    }
    return false;
  };

  const isErrorSetterCall = (expr) => {
    const callee = unwrapTsExpression(expr);
    if (ts.isIdentifier(callee)) {
      return /^(?:set|report)[A-Za-z0-9]*Error$/.test(callee.text);
    }
    if (ts.isPropertyAccessExpression(callee)) {
      return /^(?:set|report)[A-Za-z0-9]*Error$/.test(callee.name.text);
    }
    return false;
  };

  const exprMayBeErrorKind = (expr) => {
    const cur = unwrapTsExpression(expr);
    if (ts.isStringLiteral(cur)) return cur.text === "error";
    if (ts.isConditionalExpression(cur)) {
      return (
        exprMayBeErrorKind(cur.whenTrue) || exprMayBeErrorKind(cur.whenFalse)
      );
    }
    if (ts.isBinaryExpression(cur)) {
      const kind = cur.operatorToken.kind;
      if (
        kind === ts.SyntaxKind.QuestionQuestionToken ||
        kind === ts.SyntaxKind.BarBarToken ||
        kind === ts.SyntaxKind.AmpersandAmpersandToken
      ) {
        return exprMayBeErrorKind(cur.left) || exprMayBeErrorKind(cur.right);
      }
    }
    return false;
  };

  const visit = (node, scopes) => {
    // Sink 1: { kind: "error" | (... ? ... : "error"), text: ... } notice object literal
    if (ts.isObjectLiteralExpression(node)) {
      let isErrorKind = false;
      let textExpr = null;
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop)) {
          const propName =
            ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
              ? prop.name.text
              : null;
          if (propName === "kind" && exprMayBeErrorKind(prop.initializer)) {
            isErrorKind = true;
          }
          if (propName === "text") {
            textExpr = prop.initializer;
          }
        } else if (
          ts.isShorthandPropertyAssignment(prop) &&
          prop.name.text === "text"
        ) {
          textExpr = prop.name;
        }
      }
      if (isErrorKind && textExpr) {
        const detail = findRawErrorExprWithMethodTrim(textExpr, scopes);
        if (detail) {
          issues.push({
            line:
              sf.getLineAndCharacterOfPosition(textExpr.getStart(sf)).line + 1,
            reason: `error notice text passes ${detail} without translateError()/t().`,
          });
        }
      }
    }

    // Sink 2: set*Notice(<non-object>) / report*Notice(<non-object>)
    if (
      ts.isCallExpression(node) &&
      isNoticeSetterCall(node.expression) &&
      node.arguments.length > 0
    ) {
      const arg0 = unwrapTsExpression(node.arguments[0]);
      if (
        arg0.kind !== ts.SyntaxKind.NullKeyword &&
        !(ts.isIdentifier(arg0) && arg0.text === "undefined") &&
        !ts.isObjectLiteralExpression(arg0)
      ) {
        const detail = findRawErrorExprWithMethodTrim(arg0, scopes);
        if (detail) {
          issues.push({
            line:
              sf.getLineAndCharacterOfPosition(arg0.getStart(sf)).line + 1,
            reason: `${node.expression.getText(sf)}() passes ${detail} without translateError()/t().`,
          });
        }
      }
    }

    // Sink 3: set*Error(<expr>) / report*Error(<expr>) — forbids raw caught
    // .message / instanceof Error .message / untranslated interpolation while
    // permitting the guarded errorMessage() boundary (verified separately).
    if (
      ts.isCallExpression(node) &&
      isErrorSetterCall(node.expression) &&
      node.arguments.length > 0
    ) {
      const arg0 = unwrapTsExpression(node.arguments[0]);
      if (
        arg0.kind !== ts.SyntaxKind.NullKeyword &&
        !(ts.isIdentifier(arg0) && arg0.text === "undefined")
      ) {
        const detail = findRawErrorExprWithMethodTrim(arg0, scopes, true, true);
        if (detail) {
          issues.push({
            line:
              sf.getLineAndCharacterOfPosition(arg0.getStart(sf)).line + 1,
            reason: `${node.expression.getText(sf)}() passes ${detail} without translateError()/t().`,
          });
        }
      }
    }

    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarEqualsToken) &&
      ts.isIdentifier(node.left)
    ) {
      const detail = findRawErrorExprWithMethodTrim(node.right, scopes);
      const nonErrMsgDetail = findRawErrorExprWithMethodTrim(
        node.right,
        scopes,
        true,
        true,
      );
      const hit = lookupScope(scopes, node.left.text);
      const targetScope = hit ? hit.scope : scopes[scopes.length - 1];
      if (detail) {
        targetScope.set(node.left.text, {
          kind: "raw-error",
          detail,
          fromErrorMessageOnly: !nonErrMsgDetail,
        });
      } else if (node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        targetScope.set(node.left.text, { kind: "safe" });
      }
      ts.forEachChild(node, (child) => visit(child, scopes));
      return;
    }

    if (ts.isVariableDeclaration(node)) {
      if (node.initializer) visit(node.initializer, scopes);
      const currentScope = scopes[scopes.length - 1];
      if (ts.isIdentifier(node.name)) {
        const initUnwrapped = node.initializer
          ? unwrapTsExpression(node.initializer)
          : null;
        const isUnsafeFnInit =
          initUnwrapped &&
          (ts.isArrowFunction(initUnwrapped) ||
            ts.isFunctionExpression(initUnwrapped)) &&
          checkFunctionReturnsRawError(initUnwrapped);
        if (isUnsafeFnInit) {
          currentScope.set(node.name.text, { kind: "unsafe-helper" });
        } else {
          const detail = node.initializer
            ? findRawErrorExprWithMethodTrim(node.initializer, scopes)
            : null;
          if (detail) {
            const nonErrMsgDetail = node.initializer
              ? findRawErrorExprWithMethodTrim(node.initializer, scopes, true, true)
              : null;
            currentScope.set(node.name.text, {
              kind: "raw-error",
              detail,
              fromErrorMessageOnly: !nonErrMsgDetail,
            });
          } else {
            currentScope.set(node.name.text, { kind: "safe" });
          }
        }
      } else {
        const names = new Set();
        collectBindingNames(node.name, names);
        for (const name of names) {
          currentScope.set(name, { kind: "safe" });
        }
      }
      return;
    }

    if (isScopeNode(node)) {
      const nextScope = new Map();
      if (ts.isFunctionLike(node)) {
        for (const param of node.parameters) {
          const names = new Set();
          collectBindingNames(param.name, names);
          for (const name of names) {
            nextScope.set(name, { kind: "safe" });
          }
        }
      } else if (ts.isCatchClause(node)) {
        if (node.variableDeclaration) {
          const names = new Set();
          collectBindingNames(node.variableDeclaration.name, names);
          for (const name of names) {
            nextScope.set(name, { kind: "catch-error" });
          }
        }
        visit(node.block, [...scopes, nextScope]);
        return;
      }
      const nextScopes = [...scopes, nextScope];
      ts.forEachChild(node, (child) => visit(child, nextScopes));
      return;
    }

    ts.forEachChild(node, (child) => visit(child, scopes));
  };

  visit(sf, [new Map()]);
  return issues;
}

{
  const rawHookNoticeFixtures = [
    {
      name: "catches direct setNotice errorMessage(error)",
      source:
        'import { errorMessage } from "../lib/errors"; export function useX() { try {} catch (error) { setNotice({ kind: "error", text: errorMessage(error) }); } }',
      expectCount: 1,
      expectSubstrings: ["errorMessage"],
    },
    {
      name: "catches reportNotice and returned error notice object",
      source:
        'import { errorMessage } from "../lib/errors"; export function useX(error: unknown) { reportNotice({ kind: "error", text: errorMessage(error) }); return { kind: "error", text: errorMessage(error) }; }',
      expectCount: 2,
      expectSubstrings: ["errorMessage"],
    },
    {
      name: "catches aliased and namespace errorMessage imports",
      source:
        'import { errorMessage as rawErr } from "../lib/errors"; import * as errUtil from "../lib/errors"; export function useX(error: unknown) { setNotice({ kind: "error", text: rawErr(error) }); setNotice({ kind: "error", text: errUtil.errorMessage(error) }); }',
      expectCount: 2,
      expectSubstrings: ["rawErr", "errUtil.errorMessage"],
    },
    {
      name: "catches raw instanceof Error ternary",
      source:
        'export function useX(error: unknown) { setNotice({ kind: "error", text: error instanceof Error ? error.message : "Failed" }); }',
      expectCount: 1,
      expectSubstrings: ["instanceof"],
    },
    {
      name: "catches raw caught error .message",
      source:
        'export function useX() { try {} catch (caught) { setNotice({ kind: "error", text: caught.message }); } }',
      expectCount: 1,
      expectSubstrings: ["caught.message"],
    },
    {
      name: "catches tracked reassigned local error variable",
      source:
        'import { errorMessage } from "../lib/errors"; export function useX() { let firstError: string | null = null; try {} catch (e) { firstError = errorMessage(e); } if (firstError) setNotice({ kind: "error", text: firstError }); }',
      expectCount: 1,
      expectSubstrings: ["firstError"],
    },
    {
      name: "catches string-notice setter setProfileNotice(errorMessage(error))",
      source:
        'import { errorMessage } from "../lib/errors"; export function useX(error: unknown) { setProfileNotice(errorMessage(error)); }',
      expectCount: 1,
      expectSubstrings: ["errorMessage"],
    },
    {
      name: "catches unwrapped local helper functions",
      source:
        'import { errorMessage } from "../lib/errors"; function formatRawA(e: unknown) { return errorMessage(e); } const formatRawB = (e: unknown) => (e instanceof Error ? e.message : "Failed"); export function useX(error: unknown) { setNotice({ kind: "error", text: formatRawA(error) }); setNotice({ kind: "error", text: formatRawB(error) }); }',
      expectCount: 2,
      expectSubstrings: ["formatRawA", "formatRawB"],
    },
    {
      name: "allows translateError(errorMessage(error)) in object and string setters",
      source:
        'import { errorMessage } from "../lib/errors"; import { translateError } from "../lib/i18n"; export function useX(error: unknown) { setNotice({ kind: "error", text: translateError(errorMessage(error)) }); setProfileNotice(translateError(errorMessage(error))); }',
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "allows t(), tr(), translateText(), and localized interpolated t()",
      source:
        'import { errorMessage } from "../lib/errors"; import { tr, translateError, translateText } from "../lib/i18n"; export function useX(t: any, locale: any, e: unknown) { setNotice({ kind: "error", text: t("Literal") }); setNotice({ kind: "error", text: tr("Literal") }); setNotice({ kind: "error", text: translateText(locale, errorMessage(e)) }); setNotice({ kind: "error", text: t("Export failed: {error}", { error: translateError(errorMessage(e)) }) }); }',
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "catches untranslated raw error passed into t() interpolation vars",
      source:
        'import { errorMessage } from "../lib/errors"; export function useX(t: any) { try {} catch (caught) { setNotice({ kind: "error", text: t("Export failed: {error}", { error: errorMessage(caught) }) }); setError(t("Failed: {error}", { error: caught.message })); } }',
      expectCount: 2,
      expectSubstrings: ["interpolation", "errorMessage", "caught.message"],
    },
    {
      name: "catches type-cast, bracket-indexed, and set*Error raw caught .message",
      source:
        'export function useX() { try {} catch (caught) { setNotice({ kind: "error", text: (caught as Error).message }); setNotice({ kind: "error", text: caught["message"] }); setError(caught.message); } }',
      expectCount: 3,
      expectSubstrings: ["caught", "setError"],
    },
    {
      name: "catches helper returning local raw error variable and dynamic error kind",
      source:
        'import { errorMessage } from "../lib/errors"; function formatLocal(e: unknown) { const m = errorMessage(e); return m; } export function useX(ok: boolean, error: unknown) { setNotice({ kind: ok ? "ok" : "error", text: formatLocal(error) }); }',
      expectCount: 1,
      expectSubstrings: ["formatLocal"],
    },
    {
      name: "clears raw-error taint when variable is reassigned to translated value",
      source:
        'import { errorMessage } from "../lib/errors"; import { translateError } from "../lib/i18n"; export function useX(e: unknown) { let msg = errorMessage(e); msg = translateError(msg); setNotice({ kind: "error", text: msg }); }',
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "allows errorMessage() in setError() while forbidding raw caught .message",
      source:
        'import { errorMessage } from "../lib/errors"; export function useX() { try {} catch (caught) { setError(errorMessage(caught)); } }',
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "allows translation-backed local and imported helpers",
      source:
        'import { translateError } from "../lib/i18n"; import { formatNotificationError } from "../lib/notification-settings-draft"; function formatMemoryError(error: unknown) { if (error instanceof Error && error.message.trim().length > 0) return translateError(error.message); return translateError("Something went wrong"); } function passkeyErrorMessage(error: unknown, t: any) { if (error instanceof Error) return t(error.message); return t("Something went wrong"); } export function useX(error: unknown, t: any) { setNotice({ kind: "error", text: formatMemoryError(error) }); setNotice({ kind: "error", text: passkeyErrorMessage(error, t) }); setNotice({ kind: "error", text: formatNotificationError(error, t) }); }',
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "ignores comments, strings, templates, and shadowed safe variables",
      source:
        '/* setNotice({ kind: "error", text: errorMessage(e) }) */\nexport function useX(t: any, errorMessage: string) { const s = "setNotice({ kind: \'error\', text: errorMessage(e) })"; const tpl = `errorMessage(e)`; const msg = t("ok"); setNotice({ kind: "error", text: msg }); return s + tpl + errorMessage; }',
      expectCount: 0,
      expectSubstrings: [],
    },
  ];
  for (const fixture of rawHookNoticeFixtures) {
    const found = scanRawHookNoticeErrors(fixture.source);
    const missingSub = fixture.expectSubstrings.find(
      (sub) => !found.some((issue) => issue.reason.includes(sub)),
    );
    if (found.length !== fixture.expectCount || missingSub) {
      violations.push(
        `[no-raw-hook-notice-error] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) (missing=${missingSub ?? "none"}) but found ${found.length}: ${JSON.stringify(found)}.`,
      );
    }
  }

  const errorsHelperPath = path.join(REPO_ROOT, "packages/web/src/lib/errors.ts");
  if (!existsSync(errorsHelperPath)) {
    violations.push(
      "[no-raw-hook-notice-error] Missing packages/web/src/lib/errors.ts.",
    );
  } else {
    const errorsSource = stripSourceComments(readFileSync(errorsHelperPath, "utf8"));
    const returnMatches = [...errorsSource.matchAll(/\breturn\s+([^;\n]+)/g)];
    if (
      !errorsSource.includes("translateError(") ||
      returnMatches.length === 0 ||
      returnMatches.some((match) => !match[1].trim().startsWith("translateError("))
    ) {
      violations.push(
        "[no-raw-hook-notice-error] packages/web/src/lib/errors.ts errorMessage() must translate every return branch via translateError().",
      );
    }
  }

  const hooksDir = path.join(REPO_ROOT, "packages/web/src/hooks");
  const hookFiles = walkFiles(
    hooksDir,
    (p) => /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p) && !p.endsWith(".d.ts"),
  ).sort();
  if (hookFiles.length < 40) {
    violations.push(
      `[no-raw-hook-notice-error] Expected at least 40 hook files under packages/web/src/hooks, found ${hookFiles.length}.`,
    );
  } else {
    for (const absPath of hookFiles) {
      const fileRel = rel(absPath);
      const found = scanRawHookNoticeErrors(readFileSync(absPath, "utf8"), fileRel);
      for (const issue of found) {
        violations.push(
          `[no-raw-hook-notice-error] ${fileRel}:${issue.line} ${issue.reason}`,
        );
      }
    }
  }
}

// 4f-octies. Repo-wide Web hook async-effect unmount-guard AST guardrail
// (principle-encode-lessons-in-structure).
function scanUnguardedHookAsyncEffects(source, fileName = "hook.ts") {
  const issues = [];
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const apiIdentifiers = new Set(["api"]);
  const apiNamespaces = new Set();

  for (const stmt of sf.statements) {
    if (
      !ts.isImportDeclaration(stmt) ||
      !ts.isStringLiteral(stmt.moduleSpecifier) ||
      !stmt.importClause ||
      stmt.importClause.isTypeOnly
    ) {
      continue;
    }
    const spec = stmt.moduleSpecifier.text;
    const namedBindings = stmt.importClause.namedBindings;
    if (!namedBindings) continue;
    if (ts.isNamespaceImport(namedBindings) && /(?:^|\/)api(?:\.[jt]s)?$/.test(spec)) {
      apiNamespaces.add(namedBindings.name.text);
    } else if (ts.isNamedImports(namedBindings)) {
      for (const el of namedBindings.elements) {
        if (el.isTypeOnly) continue;
        const imported = el.propertyName ? el.propertyName.text : el.name.text;
        if (imported === "api" && /(?:^|\/)api(?:\.[jt]s)?$/.test(spec)) {
          apiIdentifiers.add(el.name.text);
        }
      }
    }
  }

  const lineOf = (node) =>
    sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

  const isApiCall = (node) => {
    if (!ts.isCallExpression(node)) return false;
    const callee = unwrapTsExpression(node.expression);
    if (!ts.isPropertyAccessExpression(callee)) return false;
    const recv = unwrapTsExpression(callee.expression);
    if (ts.isIdentifier(recv) && apiIdentifiers.has(recv.text)) return true;
    if (
      ts.isPropertyAccessExpression(recv) &&
      ts.isIdentifier(unwrapTsExpression(recv.expression)) &&
      apiNamespaces.has(unwrapTsExpression(recv.expression).text) &&
      recv.name.text === "api"
    ) {
      return true;
    }
    return false;
  };

  const isSetStateCall = (node) => {
    if (!ts.isCallExpression(node)) return false;
    const callee = unwrapTsExpression(node.expression);
    return ts.isIdentifier(callee) && /^set[A-Z]/.test(callee.text);
  };

  const isUseEffectCall = (node) => {
    if (!ts.isCallExpression(node) || !node.arguments[0]) return false;
    const callee = unwrapTsExpression(node.expression);
    if (ts.isIdentifier(callee) && callee.text === "useEffect") return true;
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "React" &&
      callee.name.text === "useEffect"
    ) {
      return true;
    }
    return false;
  };

  const isUseCallbackCall = (node) => {
    if (!ts.isCallExpression(node) || !node.arguments[0]) return false;
    const callee = unwrapTsExpression(node.expression);
    if (ts.isIdentifier(callee) && callee.text === "useCallback") return true;
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "React" &&
      callee.name.text === "useCallback"
    ) {
      return true;
    }
    return false;
  };

  const isUseRefCall = (node) => {
    if (!ts.isCallExpression(node)) return false;
    const callee = unwrapTsExpression(node.expression);
    if (ts.isIdentifier(callee) && callee.text === "useRef") return true;
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "React" &&
      callee.name.text === "useRef"
    ) {
      return true;
    }
    return false;
  };

  const extractCleanupFn = (effectCb) => {
    if (!ts.isArrowFunction(effectCb) && !ts.isFunctionExpression(effectCb)) {
      return null;
    }
    if (!ts.isBlock(effectCb.body)) {
      const expr = unwrapTsExpression(effectCb.body);
      if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
        return expr;
      }
      return null;
    }
    for (const st of effectCb.body.statements) {
      if (ts.isReturnStatement(st) && st.expression) {
        const expr = unwrapTsExpression(st.expression);
        if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
          return expr;
        }
      }
    }
    return null;
  };

  const collectRefAssignments = (root, skipNode, outTrue, outFalse, outSeq) => {
    const visit = (n) => {
      if (n === skipNode) return;
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const left = unwrapTsExpression(n.left);
        const right = unwrapTsExpression(n.right);
        if (
          ts.isPropertyAccessExpression(left) &&
          left.name.text === "current" &&
          ts.isIdentifier(unwrapTsExpression(left.expression))
        ) {
          const refName = unwrapTsExpression(left.expression).text;
          if (right.kind === ts.SyntaxKind.TrueKeyword) outTrue.add(refName);
          if (right.kind === ts.SyntaxKind.FalseKeyword) outFalse.add(refName);
        }
      }
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken
      ) {
        const left = unwrapTsExpression(n.left);
        if (
          ts.isPropertyAccessExpression(left) &&
          left.name.text === "current" &&
          ts.isIdentifier(unwrapTsExpression(left.expression))
        ) {
          outSeq.add(unwrapTsExpression(left.expression).text);
        }
      }
      if (
        (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
        n.operator === ts.SyntaxKind.PlusPlusToken
      ) {
        const op = unwrapTsExpression(n.operand);
        if (
          ts.isPropertyAccessExpression(op) &&
          op.name.text === "current" &&
          ts.isIdentifier(unwrapTsExpression(op.expression))
        ) {
          outSeq.add(unwrapTsExpression(op.expression).text);
        }
      }
      if (!ts.isFunctionLike(n) || n === root) {
        ts.forEachChild(n, visit);
      }
    };
    visit(root);
  };

  const collectCleanupMutations = (cleanupFn) => {
    const assignedTrue = new Set();
    const assignedFalse = new Set();
    const refTrue = new Set();
    const refFalse = new Set();
    const refSeq = new Set();
    const aborted = new Set();
    const visit = (n) => {
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const left = unwrapTsExpression(n.left);
        const right = unwrapTsExpression(n.right);
        if (ts.isIdentifier(left)) {
          if (right.kind === ts.SyntaxKind.TrueKeyword) assignedTrue.add(left.text);
          if (right.kind === ts.SyntaxKind.FalseKeyword) assignedFalse.add(left.text);
        } else if (
          ts.isPropertyAccessExpression(left) &&
          left.name.text === "current" &&
          ts.isIdentifier(unwrapTsExpression(left.expression))
        ) {
          const refName = unwrapTsExpression(left.expression).text;
          if (right.kind === ts.SyntaxKind.TrueKeyword) refTrue.add(refName);
          if (right.kind === ts.SyntaxKind.FalseKeyword) refFalse.add(refName);
        }
      }
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken
      ) {
        const left = unwrapTsExpression(n.left);
        if (
          ts.isPropertyAccessExpression(left) &&
          left.name.text === "current" &&
          ts.isIdentifier(unwrapTsExpression(left.expression))
        ) {
          refSeq.add(unwrapTsExpression(left.expression).text);
        }
      }
      if (
        (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
        n.operator === ts.SyntaxKind.PlusPlusToken
      ) {
        const op = unwrapTsExpression(n.operand);
        if (
          ts.isPropertyAccessExpression(op) &&
          op.name.text === "current" &&
          ts.isIdentifier(unwrapTsExpression(op.expression))
        ) {
          refSeq.add(unwrapTsExpression(op.expression).text);
        }
      }
      if (ts.isCallExpression(n)) {
        const callee = unwrapTsExpression(n.expression);
        if (
          ts.isPropertyAccessExpression(callee) &&
          callee.name.text === "abort" &&
          ts.isIdentifier(unwrapTsExpression(callee.expression))
        ) {
          aborted.add(unwrapTsExpression(callee.expression).text);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(cleanupFn);
    return { assignedTrue, assignedFalse, refTrue, refFalse, refSeq, aborted };
  };

  const exprChecksIdentifier = (expr, targetSet, requireCurrent = false) => {
    let found = false;
    const visit = (n) => {
      if (found) return;
      if (requireCurrent) {
        if (
          ts.isPropertyAccessExpression(n) &&
          n.name.text === "current" &&
          ts.isIdentifier(unwrapTsExpression(n.expression)) &&
          targetSet.has(unwrapTsExpression(n.expression).text)
        ) {
          found = true;
          return;
        }
      } else if (ts.isIdentifier(n) && targetSet.has(n.text)) {
        found = true;
        return;
      }
      ts.forEachChild(n, visit);
    };
    visit(expr);
    return found;
  };

  const exprChecksAbort = (expr, abortNames, abortSignalNames) => {
    let found = false;
    const visit = (n) => {
      if (found) return;
      if (ts.isPropertyAccessExpression(n) && n.name.text === "aborted") {
        const owner = unwrapTsExpression(n.expression);
        if (
          ts.isPropertyAccessExpression(owner) &&
          owner.name.text === "signal" &&
          ts.isIdentifier(unwrapTsExpression(owner.expression)) &&
          abortNames.has(unwrapTsExpression(owner.expression).text)
        ) {
          found = true;
          return;
        }
        if (ts.isIdentifier(owner) && abortSignalNames.has(owner.text)) {
          found = true;
          return;
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(expr);
    return found;
  };

  const alwaysExits = (stmt) => {
    if (!stmt) return false;
    if (ts.isReturnStatement(stmt) || ts.isThrowStatement(stmt)) return true;
    if (ts.isBlock(stmt)) {
      return stmt.statements.some((s) => alwaysExits(s));
    }
    if (ts.isIfStatement(stmt)) {
      return (
        Boolean(stmt.elseStatement) &&
        alwaysExits(stmt.thenStatement) &&
        alwaysExits(stmt.elseStatement)
      );
    }
    return false;
  };

  const containsApiCall = (root) => {
    let found = false;
    const visit = (n) => {
      if (found) return;
      if (isApiCall(n)) {
        found = true;
        return;
      }
      if (n === root || !ts.isFunctionLike(n)) {
        ts.forEachChild(n, visit);
      }
    };
    visit(root);
    return found;
  };

  const containsAwait = (root) => {
    let found = false;
    const visit = (n) => {
      if (found) return;
      if (ts.isAwaitExpression(n)) {
        found = true;
        return;
      }
      if (n === root || !ts.isFunctionLike(n)) {
        ts.forEachChild(n, visit);
      }
    };
    visit(root);
    return found;
  };

  const hookFns = [];
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name && /^use[A-Z]/.test(stmt.name.text)) {
      hookFns.push({ name: stmt.name.text, node: stmt });
    } else if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && /^use[A-Z]/.test(d.name.text) && d.initializer) {
          const init = unwrapTsExpression(d.initializer);
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
            hookFns.push({ name: d.name.text, node: init });
          }
        }
      }
    }
  }

  const scopes = hookFns.length > 0 ? hookFns : [{ name: "<top-level>", node: sf }];

  for (const scope of scopes) {
    const scopeBody = ts.isSourceFile(scope.node) ? scope.node : scope.node.body;
    if (!scopeBody) continue;

    const localUseRefs = new Set();
    const paramRefs = new Set();
    if (!ts.isSourceFile(scope.node)) {
      for (const param of scope.node.parameters) {
        const names = new Set();
        collectBindingNames(param.name, names);
        for (const name of names) {
          if (/mounted|alive/i.test(name)) paramRefs.add(name);
        }
      }
    }

    const localFns = new Map();
    const collectLocal = (n) => {
      if (n !== scope.node) {
        if (ts.isFunctionDeclaration(n) && n.name) {
          localFns.set(n.name.text, n);
        }
        if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
          let init = unwrapTsExpression(n.initializer);
          if (isUseRefCall(init)) {
            localUseRefs.add(n.name.text);
          }
          if (isUseCallbackCall(init)) {
            init = unwrapTsExpression(init.arguments[0]);
          }
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
            localFns.set(n.name.text, init);
          }
        }
      }
      if (n === scope.node || !ts.isFunctionLike(n)) {
        ts.forEachChild(n, collectLocal);
      }
    };
    collectLocal(scope.node);

    const effects = [];
    const findEffects = (n) => {
      if (n !== scope.node && ts.isFunctionLike(n)) return;
      if (isUseEffectCall(n)) {
        effects.push(n);
      }
      ts.forEachChild(n, findEffects);
    };
    findEffects(scope.node);

    const strictMountedRefs = new Set(paramRefs);
    const nonStrictMountedRefs = new Set();
    const seqCleanupRefs = new Set();

    for (const eff of effects) {
      const cb = unwrapTsExpression(eff.arguments[0]);
      const cleanup = extractCleanupFn(cb);
      if (!cleanup) continue;
      const mut = collectCleanupMutations(cleanup);
      const entryTrue = new Set();
      const entryFalse = new Set();
      const entrySeq = new Set();
      collectRefAssignments(cb, cleanup, entryTrue, entryFalse, entrySeq);
      for (const refName of localUseRefs) {
        if (mut.refFalse.has(refName)) {
          if (entryTrue.has(refName)) {
            strictMountedRefs.add(refName);
          } else {
            nonStrictMountedRefs.add(refName);
          }
        }
        if (mut.refSeq.has(refName)) {
          seqCleanupRefs.add(refName);
        }
      }
    }

    for (const eff of effects) {
      const cb = unwrapTsExpression(eff.arguments[0]);
      if (!ts.isArrowFunction(cb) && !ts.isFunctionExpression(cb)) continue;
      const cleanup = extractCleanupFn(cb);
      const localMountedBools = new Set();
      const localUnmountedBools = new Set();
      const localAbortGuards = new Set();
      const localAbortSignals = new Set();

      if (cleanup && ts.isBlock(cb.body)) {
        const mut = collectCleanupMutations(cleanup);
        for (const st of cb.body.statements) {
          if (!ts.isVariableStatement(st)) continue;
          for (const d of st.declarationList.declarations) {
            if (!d.initializer) continue;
            const init = unwrapTsExpression(d.initializer);
            if (ts.isIdentifier(d.name)) {
              if (
                init.kind === ts.SyntaxKind.FalseKeyword &&
                mut.assignedTrue.has(d.name.text)
              ) {
                localUnmountedBools.add(d.name.text);
              } else if (
                init.kind === ts.SyntaxKind.TrueKeyword &&
                mut.assignedFalse.has(d.name.text)
              ) {
                localMountedBools.add(d.name.text);
              }
            }
            if (
              ts.isIdentifier(d.name) &&
              ts.isNewExpression(init) &&
              ts.isIdentifier(unwrapTsExpression(init.expression)) &&
              unwrapTsExpression(init.expression).text === "AbortController" &&
              mut.aborted.has(d.name.text)
            ) {
              localAbortGuards.add(d.name.text);
            }
            if (
              ts.isIdentifier(d.name) &&
              ts.isPropertyAccessExpression(init) &&
              init.name.text === "signal" &&
              ts.isIdentifier(unwrapTsExpression(init.expression)) &&
              localAbortGuards.has(unwrapTsExpression(init.expression).text)
            ) {
              localAbortSignals.add(d.name.text);
            }
            if (
              ts.isObjectBindingPattern(d.name) &&
              ts.isIdentifier(init) &&
              localAbortGuards.has(init.text)
            ) {
              for (const el of d.name.elements) {
                const prop = el.propertyName ? el.propertyName.getText(sf) : el.name.getText(sf);
                if (prop === "signal" && ts.isIdentifier(el.name)) {
                  localAbortSignals.add(el.name.text);
                }
              }
            }
          }
        }
      }

      const effectHasAnyCleanup = Boolean(cleanup);

      const describeMissingGuard = (
        setterName,
        targetLabel,
        hasLocalGuards,
        usedNonStrictRef,
      ) => {
        if (usedNonStrictRef) {
          return `${scope.name} (${targetLabel}) checks non-StrictMode mountedRef before ${setterName}() without resetting mountedRef.current = true on useEffect entry.`;
        }
        if (effectHasAnyCleanup || hasLocalGuards) {
          return `${scope.name} (${targetLabel}) commits ${setterName}() after async api.* without checking a cleanup-bound unmount guard (mountedRef / cancelled / AbortController) despite useEffect cleanup.`;
        }
        return `${scope.name} (${targetLabel}) invokes async api.* from useEffect and commits ${setterName}() without an unmount cleanup guard (mountedRef / cancelled / AbortController).`;
      };

      const checkCallable = (
        fnNode,
        targetLabel,
        validRefs,
        validMountedBools,
        validUnmountedBools,
        validAborts,
        validSignals,
        validSeqRefs,
        visitedFns,
        skipNode = null,
      ) => {
        const isRefCurrent = (node, refSet) =>
          ts.isPropertyAccessExpression(node) &&
          node.name.text === "current" &&
          ts.isIdentifier(unwrapTsExpression(node.expression)) &&
          refSet.has(unwrapTsExpression(node.expression).text);

        const isAbortLeaf = (node) => {
          if (!ts.isPropertyAccessExpression(node) || node.name.text !== "aborted") {
            return false;
          }
          const owner = unwrapTsExpression(node.expression);
          if (
            ts.isPropertyAccessExpression(owner) &&
            owner.name.text === "signal" &&
            ts.isIdentifier(unwrapTsExpression(owner.expression)) &&
            validAborts.has(unwrapTsExpression(owner.expression).text)
          ) {
            return true;
          }
          return ts.isIdentifier(owner) && validSignals.has(owner.text);
        };

        const flipPolarity = (p) =>
          p === "mounted" ? "unmounted" : p === "unmounted" ? "mounted" : "none";

        const classifyGuardPolarity = (expr) => {
          const e = unwrapTsExpression(expr);
          if (
            ts.isPrefixUnaryExpression(e) &&
            e.operator === ts.SyntaxKind.ExclamationToken
          ) {
            return flipPolarity(classifyGuardPolarity(e.operand));
          }
          if (ts.isBinaryExpression(e)) {
            const op = e.operatorToken.kind;
            if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
              const l = classifyGuardPolarity(e.left);
              const r = classifyGuardPolarity(e.right);
              if (l === "mounted" || r === "mounted") return "mounted";
              if (l === "unmounted" && r === "unmounted") return "unmounted";
              return "none";
            }
            if (op === ts.SyntaxKind.BarBarToken) {
              const l = classifyGuardPolarity(e.left);
              const r = classifyGuardPolarity(e.right);
              if (l === "unmounted" || r === "unmounted") return "unmounted";
              if (l === "mounted" && r === "mounted") return "mounted";
              return "none";
            }
            if (
              op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
              op === ts.SyntaxKind.EqualsEqualsToken ||
              op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
              op === ts.SyntaxKind.ExclamationEqualsToken
            ) {
              const isEq =
                op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                op === ts.SyntaxKind.EqualsEqualsToken;
              const left = unwrapTsExpression(e.left);
              const right = unwrapTsExpression(e.right);
              if (
                isRefCurrent(left, validSeqRefs) ||
                isRefCurrent(right, validSeqRefs)
              ) {
                return isEq ? "mounted" : "unmounted";
              }
              const leftBool =
                left.kind === ts.SyntaxKind.TrueKeyword
                  ? true
                  : left.kind === ts.SyntaxKind.FalseKeyword
                    ? false
                    : null;
              const rightBool =
                right.kind === ts.SyntaxKind.TrueKeyword
                  ? true
                  : right.kind === ts.SyntaxKind.FalseKeyword
                    ? false
                    : null;
              if (leftBool !== null) {
                const inner = classifyGuardPolarity(right);
                return inner === "none"
                  ? "none"
                  : leftBool === isEq
                    ? inner
                    : flipPolarity(inner);
              }
              if (rightBool !== null) {
                const inner = classifyGuardPolarity(left);
                return inner === "none"
                  ? "none"
                  : rightBool === isEq
                    ? inner
                    : flipPolarity(inner);
              }
              return "none";
            }
            return "none";
          }
          if (isRefCurrent(e, validRefs)) return "mounted";
          if (ts.isIdentifier(e) && validMountedBools.has(e.text)) return "mounted";
          if (ts.isIdentifier(e) && validUnmountedBools.has(e.text)) return "unmounted";
          if (isAbortLeaf(e)) return "unmounted";
          return "none";
        };

        const isNonStrictRefExpr = (expr) =>
          nonStrictMountedRefs.size > 0 &&
          exprChecksIdentifier(expr, nonStrictMountedRefs, true);

        const apiPromiseVars = new Set();
        const containsApiOrPromiseVar = (root) => {
          if (containsApiCall(root)) return true;
          if (apiPromiseVars.size === 0) return false;
          let found = false;
          const visit = (n) => {
            if (found) return;
            if (
              ts.isIdentifier(n) &&
              apiPromiseVars.has(n.text) &&
              !(
                n.parent &&
                ((ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) ||
                  (ts.isPropertyAssignment(n.parent) && n.parent.name === n))
              )
            ) {
              found = true;
              return;
            }
            if (n === root || !ts.isFunctionLike(n)) {
              ts.forEachChild(n, visit);
            }
          };
          visit(root);
          return found;
        };

        const trackApiPromiseAssignments = (st) => {
          if (ts.isVariableStatement(st)) {
            for (const d of st.declarationList.declarations) {
              if (
                ts.isIdentifier(d.name) &&
                d.initializer &&
                !containsAwait(d.initializer) &&
                containsApiOrPromiseVar(d.initializer)
              ) {
                apiPromiseVars.add(d.name.text);
              }
            }
          } else if (
            ts.isExpressionStatement(st) &&
            ts.isBinaryExpression(st.expression) &&
            st.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isIdentifier(unwrapTsExpression(st.expression.left)) &&
            !containsAwait(st.expression.right) &&
            containsApiOrPromiseVar(st.expression.right)
          ) {
            apiPromiseVars.add(unwrapTsExpression(st.expression.left).text);
          }
        };

        const mergeBranches = (branches) => {
          const asyncBranches = branches.filter((b) => b.afterAsyncApi);
          if (asyncBranches.length === 0) {
            return { afterAsyncApi: false, guarded: false };
          }
          return {
            afterAsyncApi: true,
            guarded: asyncBranches.every((b) => b.guarded),
          };
        };

        let sawNonStrictGuard = false;
        const hasLocalGuards =
          validRefs.size > 0 ||
          validMountedBools.size > 0 ||
          validUnmountedBools.size > 0 ||
          validAborts.size > 0 ||
          validSeqRefs.size > 0;

        const walkBlock = (stmts, state) => {
          let { afterAsyncApi, guarded } = state;
          for (const st of stmts) {
            if (st === skipNode) continue;
            if (ts.isIfStatement(st)) {
              if (isNonStrictRefExpr(st.expression)) sawNonStrictGuard = true;
              walkNode(st.expression, { afterAsyncApi, guarded });
              if (containsAwait(st.expression)) {
                if (containsApiOrPromiseVar(st.expression)) afterAsyncApi = true;
                guarded = false;
              }
              const polarity = classifyGuardPolarity(st.expression);
              const thenInit = {
                afterAsyncApi,
                guarded: guarded || polarity === "mounted",
              };
              const elseInit = {
                afterAsyncApi,
                guarded: guarded || polarity === "unmounted",
              };
              const thenRes = walkNode(st.thenStatement, thenInit);
              const thenExits = alwaysExits(st.thenStatement);
              if (st.elseStatement) {
                const elseRes = walkNode(st.elseStatement, elseInit);
                const elseExits = alwaysExits(st.elseStatement);
                if (thenExits && elseExits) {
                  return { afterAsyncApi, guarded: true };
                }
                const survivors = [];
                if (!thenExits) survivors.push(thenRes);
                if (!elseExits) survivors.push(elseRes);
                ({ afterAsyncApi, guarded } = mergeBranches(survivors));
              } else if (thenExits) {
                afterAsyncApi = elseInit.afterAsyncApi;
                guarded = elseInit.guarded;
              } else {
                ({ afterAsyncApi, guarded } = mergeBranches([thenRes, elseInit]));
              }
              continue;
            }
            if (ts.isTryStatement(st)) {
              const beforeTry = afterAsyncApi;
              const tryRes = walkBlock(st.tryBlock.statements, {
                afterAsyncApi,
                guarded,
              });
              const tryExits = alwaysExits(st.tryBlock);
              const asyncInTry = tryRes.afterAsyncApi;
              const survivors = [];
              if (!tryExits) survivors.push(tryRes);
              if (st.catchClause) {
                const catchRes = walkBlock(st.catchClause.block.statements, {
                  afterAsyncApi: beforeTry || asyncInTry,
                  guarded: false,
                });
                if (!alwaysExits(st.catchClause.block)) {
                  survivors.push(catchRes);
                }
              }
              if (st.finallyBlock) {
                walkBlock(st.finallyBlock.statements, {
                  afterAsyncApi: beforeTry || asyncInTry,
                  guarded: false,
                });
                if (alwaysExits(st.finallyBlock)) {
                  return { afterAsyncApi: beforeTry || asyncInTry, guarded: true };
                }
              }
              if (survivors.length === 0) {
                return { afterAsyncApi: beforeTry || asyncInTry, guarded: true };
              }
              ({ afterAsyncApi, guarded } = mergeBranches(survivors));
              continue;
            }
            trackApiPromiseAssignments(st);
            const stmtHasAwait = containsAwait(st);
            const stmtHasApi = containsApiOrPromiseVar(st);
            walkNode(st, { afterAsyncApi, guarded });
            if (stmtHasAwait) {
              if (stmtHasApi) afterAsyncApi = true;
              guarded = false;
            }
          }
          return { afterAsyncApi, guarded };
        };

        const walkNode = (n, state) => {
          if (!n || n === skipNode) return state;
          if (ts.isBlock(n)) {
            return walkBlock(n.statements, state);
          }
          if (ts.isIfStatement(n) || ts.isTryStatement(n)) {
            return walkBlock([n], state);
          }
          if (
            ts.isCallExpression(n) &&
            ts.isPropertyAccessExpression(n.expression) &&
            (n.expression.name.text === "then" ||
              n.expression.name.text === "catch" ||
              n.expression.name.text === "finally")
          ) {
            const chainHasApi = containsApiOrPromiseVar(n.expression.expression);
            walkNode(n.expression.expression, state);
            const cbAfterAsync = state.afterAsyncApi || chainHasApi;
            for (const arg of n.arguments) {
              const a = unwrapTsExpression(arg);
              if (ts.isArrowFunction(a) || ts.isFunctionExpression(a)) {
                const nextState = {
                  afterAsyncApi: cbAfterAsync,
                  guarded: false,
                };
                if (ts.isBlock(a.body)) {
                  walkBlock(a.body.statements, nextState);
                } else {
                  walkNode(a.body, nextState);
                }
              } else if (
                cbAfterAsync &&
                ts.isIdentifier(a) &&
                /^set[A-Z]/.test(a.text)
              ) {
                issues.push({
                  line: lineOf(a),
                  reason: describeMissingGuard(
                    a.text,
                    targetLabel,
                    hasLocalGuards,
                    sawNonStrictGuard ||
                      (nonStrictMountedRefs.size > 0 && validRefs.size === 0),
                  ),
                });
              }
            }
            return state;
          }
          if (
            ts.isBinaryExpression(n) &&
            (n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
              n.operatorToken.kind === ts.SyntaxKind.BarBarToken)
          ) {
            if (isNonStrictRefExpr(n.left)) sawNonStrictGuard = true;
            walkNode(n.left, state);
            const leftPolarity = classifyGuardPolarity(n.left);
            const rightGuarded =
              n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
                ? state.guarded || leftPolarity === "mounted"
                : state.guarded || leftPolarity === "unmounted";
            walkNode(n.right, { ...state, guarded: rightGuarded });
            return state;
          }
          if (ts.isConditionalExpression(n)) {
            if (isNonStrictRefExpr(n.condition)) sawNonStrictGuard = true;
            walkNode(n.condition, state);
            const condPolarity = classifyGuardPolarity(n.condition);
            walkNode(n.whenTrue, {
              ...state,
              guarded: state.guarded || condPolarity === "mounted",
            });
            walkNode(n.whenFalse, {
              ...state,
              guarded: state.guarded || condPolarity === "unmounted",
            });
            return state;
          }
          if (ts.isFunctionLike(n) && n !== fnNode) {
            if (n.body) {
              if (ts.isBlock(n.body)) {
                walkBlock(n.body.statements, { afterAsyncApi: false, guarded: false });
              } else {
                walkNode(n.body, { afterAsyncApi: false, guarded: false });
              }
            }
            return state;
          }
          if (isSetStateCall(n) && state.afterAsyncApi && !state.guarded) {
            const setterName = unwrapTsExpression(n.expression).text;
            issues.push({
              line: lineOf(n),
              reason: describeMissingGuard(
                setterName,
                targetLabel,
                hasLocalGuards,
                sawNonStrictGuard ||
                  (nonStrictMountedRefs.size > 0 && validRefs.size === 0),
              ),
            });
          }
          if (
            ts.isCallExpression(n) &&
            ts.isIdentifier(unwrapTsExpression(n.expression)) &&
            localFns.has(unwrapTsExpression(n.expression).text) &&
            !visitedFns.has(unwrapTsExpression(n.expression).text)
          ) {
            const helperName = unwrapTsExpression(n.expression).text;
            visitedFns.add(helperName);
            // Local effect booleans/AbortControllers do NOT escape to external useCallbacks.
            checkCallable(
              localFns.get(helperName),
              helperName,
              validRefs,
              new Set(),
              new Set(),
              new Set(),
              new Set(),
              validSeqRefs,
              visitedFns,
              null,
            );
          }
          ts.forEachChild(n, (child) => {
            walkNode(child, state);
          });
          return state;
        };

        if (fnNode.body) {
          if (ts.isBlock(fnNode.body)) {
            walkBlock(fnNode.body.statements, { afterAsyncApi: false, guarded: false });
          } else {
            walkNode(fnNode.body, { afterAsyncApi: false, guarded: false });
          }
        }
      };

      checkCallable(
        cb,
        "useEffect",
        strictMountedRefs,
        localMountedBools,
        localUnmountedBools,
        localAbortGuards,
        localAbortSignals,
        seqCleanupRefs,
        new Set(),
        cleanup,
      );
    }
  }

  return issues;
}

{
  const unguardedHookFixtures = [
    {
      name: "catches direct useEffect async IIFE missing cleanup",
      source:
        'import { useEffect, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [data, setData] = useState(null); useEffect(() => { void (async () => { const res = await api.list(); setData(res); })(); }, []); return data; }',
      expectCount: 1,
      expectSubstrings: ["setData", "without an unmount cleanup guard"],
    },
    {
      name: "catches .then() and .catch() chain missing cleanup",
      source:
        'import { useEffect, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [data, setData] = useState(null); const [err, setErr] = useState(null); useEffect(() => { api.list().then((res) => { setData(res); }).catch((e) => { setErr(e); }); }, []); return { data, err }; }',
      expectCount: 2,
      expectSubstrings: ["setData", "setErr"],
    },
    {
      name: "catches useCallback invoked from useEffect missing cleanup",
      source:
        'import { useCallback, useEffect, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [data, setData] = useState(null); const load = useCallback(async () => { const res = await api.list(); setData(res); }, []); useEffect(() => { void load(); }, [load]); return data; }',
      expectCount: 1,
      expectSubstrings: ["load", "setData"],
    },
    {
      name: "catches cleanup return present without checking guard before setState",
      source:
        'import { useEffect, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [data, setData] = useState(null); useEffect(() => { let cancelled = false; api.list().then((res) => { setData(res); }); return () => { cancelled = true; }; }, []); return data; }',
      expectCount: 1,
      expectSubstrings: ["without checking a cleanup-bound unmount guard", "setData"],
    },
    {
      name: "catches local cleanup flag not protecting external useCallback",
      source:
        'import { useCallback, useEffect, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [count, setCount] = useState(0); const refresh = useCallback(async () => { const res = await api.activity(); setCount(res.count); }, []); useEffect(() => { let disposed = false; void refresh(); return () => { disposed = true; void disposed; }; }, [refresh]); return count; }',
      expectCount: 1,
      expectSubstrings: ["refresh", "setCount"],
    },
    {
      name: "catches non-StrictMode mountedRef missing true reset on effect entry",
      source:
        'import { useCallback, useEffect, useRef, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [data, setData] = useState(null); const mountedRef = useRef(true); const load = useCallback(async () => { const res = await api.list(); if (!mountedRef.current) return; setData(res); }, []); useEffect(() => { void load(); return () => { mountedRef.current = false; }; }, [load]); return data; }',
      expectCount: 1,
      expectSubstrings: ["StrictMode", "setData"],
    },
    {
      name: "catches unguarded finally setLoading after guarded try",
      source:
        'import { useCallback, useEffect, useRef, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [data, setData] = useState(null); const [loading, setLoading] = useState(true); const mountedRef = useRef(true); const load = useCallback(async () => { try { const res = await api.list(); if (!mountedRef.current) return; setData(res); } finally { setLoading(false); } }, []); useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []); useEffect(() => { void load(); }, [load]); return { data, loading }; }',
      expectCount: 1,
      expectSubstrings: ["setLoading"],
    },
    {
      name: "allows StrictMode-safe mountedRef with separate cleanup useEffect and useCallback",
      source:
        'import { useCallback, useEffect, useRef, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [data, setData] = useState(null); const [loading, setLoading] = useState(true); const mountedRef = useRef(true); const load = useCallback(async () => { try { const res = await api.list(); if (!mountedRef.current) return; setData(res); } finally { if (mountedRef.current) setLoading(false); } }, []); useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []); useEffect(() => { void load(); }, [load]); return { data, loading }; }',
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "allows local cancelled flag toggled in cleanup and checked in .then/.catch",
      source:
        'import { useEffect, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [data, setData] = useState(null); const [err, setErr] = useState(null); useEffect(() => { let cancelled = false; api.list().then((res) => { if (!cancelled) setData(res); }).catch((e) => { if (cancelled) return; setErr(e); }); return () => { cancelled = true; }; }, []); return { data, err }; }',
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "allows AbortController aborted in cleanup with signal.aborted guard",
      source:
        'import { useEffect, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [data, setData] = useState(null); useEffect(() => { const controller = new AbortController(); void (async () => { const res = await api.list({ signal: controller.signal }); if (controller.signal.aborted) return; setData(res); })(); return () => controller.abort(); }, []); return data; }',
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "allows non-api effects and pre-await synchronous setLoading(true)",
      source:
        'import { useEffect, useState } from "react"; import { api } from "../lib/api"; export function useX() { const [ready, setReady] = useState(false); const [loading, setLoading] = useState(false); useEffect(() => { const timer = setTimeout(() => setReady(true), 100); return () => clearTimeout(timer); }, []); useEffect(() => { let cancelled = false; setLoading(true); void (async () => { const res = await api.list(); if (!cancelled) setReady(Boolean(res)); })(); return () => { cancelled = true; }; }, []); return { ready, loading }; }',
      expectCount: 0,
      expectSubstrings: [],
    },
    {
      name: "catches inverted guard polarity on early return, if-branch, else-branch, and ternary",
      source:
        'import { useEffect, useRef, useState } from "react"; import { api } from "../lib/api"; export function useX(flag) { const [data, setData] = useState(null); const mountedRef = useRef(true); useEffect(() => { mountedRef.current = true; let cancelled = false; void (async () => { const res = await api.list(); if (mountedRef.current) return; setData(res); })(); void (async () => { const res = await api.list(); if (!mountedRef.current && flag) return; setData(res); })(); void (async () => { const res = await api.list(); if (cancelled) setData(res); })(); void (async () => { const res = await api.list(); if (mountedRef.current) {} else { setData(res); } })(); void (async () => { const res = await api.list(); mountedRef.current ? null : setData(res); })(); return () => { cancelled = true; mountedRef.current = false; }; }, [flag]); return data; }',
      expectCount: 5,
      expectSubstrings: ["setData"],
    },
    {
      name: "catches point-free .then(setData), conditional await fall-through, try/catch fall-through, and split promise variable",
      source:
        'import { useEffect, useRef, useState } from "react"; import { api } from "../lib/api"; export function useX(enabled) { const [data, setData] = useState(null); const [err, setErr] = useState(null); const mountedRef = useRef(true); useEffect(() => { mountedRef.current = true; api.list().then(setData).catch(setErr); void (async () => { let res = null; if (enabled) { res = await api.list(); } setData(res); })(); void (async () => { try { await api.list(); if (!mountedRef.current) return; } catch (e) { void e; } setData(1); })(); void (async () => { const pending = api.list(); const res = await pending; setData(res); })(); return () => { mountedRef.current = false; }; }, [enabled]); return { data, err }; }',
      expectCount: 5,
      expectSubstrings: ["setData", "setErr"],
    },
    {
      name: "ignores comments, strings, and template literals",
      source:
        '/* useEffect(() => { api.list().then(setData); }, []); */\nexport function useX() { const s = "useEffect(() => { api.list().then(setData); }, []);"; const t = `await api.list(); setData(1);`; return s + t; }',
      expectCount: 0,
      expectSubstrings: [],
    },
  ];
  for (const fixture of unguardedHookFixtures) {
    const found = scanUnguardedHookAsyncEffects(fixture.source);
    const missingSub = fixture.expectSubstrings.find(
      (sub) => !found.some((issue) => issue.reason.includes(sub)),
    );
    if (found.length !== fixture.expectCount || missingSub) {
      violations.push(
        `[no-unguarded-hook-async-effect] Self-test fixture "${fixture.name}" expected ${fixture.expectCount} issue(s) (missing=${missingSub ?? "none"}) but found ${found.length}: ${JSON.stringify(found)}.`,
      );
    }
  }

  const hooksDir = path.join(REPO_ROOT, "packages/web/src/hooks");
  const hookFiles = walkFiles(
    hooksDir,
    (p) => /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p) && !p.endsWith(".d.ts"),
  ).sort();
  if (hookFiles.length < 40) {
    violations.push(
      `[no-unguarded-hook-async-effect] Expected at least 40 hook files under packages/web/src/hooks, found ${hookFiles.length}.`,
    );
  } else {
    for (const absPath of hookFiles) {
      const fileRel = rel(absPath);
      const found = scanUnguardedHookAsyncEffects(
        readFileSync(absPath, "utf8"),
        fileRel,
      );
      for (const issue of found) {
        violations.push(
          `[no-unguarded-hook-async-effect] ${fileRel}:${issue.line} ${issue.reason}`,
        );
      }
    }
  }
}

// 4g. Every guard identifier emitted by a violation stays documented in the
// loop skill's Hard Guards section so an operator seeing `[guard-id]` can find
// the rule and its remedy (principle-encode-lessons-in-structure).
const guardrailSource = readFileSync(fileURLToPath(import.meta.url), "utf8");
const emittedGuardTags = [
  ...new Set(
    [
      ...guardrailSource.matchAll(
        /(?:violations\.push\(\s*|message\s*=\s*)(?:`|"|')\s*\[([a-z][a-z0-9-]+)\]/g,
      ),
    ].map((match) => match[1]),
  ),
].sort();
const loopSkillPath = path.join(
  REPO_ROOT,
  ".agents/skills/muse-bootstrap-loop/SKILL.md",
);
if (!existsSync(loopSkillPath)) {
  violations.push("[docs] Missing .agents/skills/muse-bootstrap-loop/SKILL.md.");
} else {
  const loopSkillSource = readFileSync(loopSkillPath, "utf8");
  const hardGuardsStart = loopSkillSource.indexOf("## Hard Guards");
  const hardGuardsSection =
    hardGuardsStart === -1 ? loopSkillSource : loopSkillSource.slice(hardGuardsStart);
  for (const tag of emittedGuardTags) {
    if (!hardGuardsSection.includes(`[${tag}]`)) {
      violations.push(
        `[guard-doc-sync] .agents/skills/muse-bootstrap-loop/SKILL.md must document guard [${tag}] in ## Hard Guards so its rule stays discoverable.`,
      );
    }
  }
}

if (notices.length > 0) {
  console.log("Guardrail notices:");
  for (const note of notices) console.log(`  - ${note}`);
}

if (violations.length > 0) {
  console.error(`\nGuardrails FAILED with ${violations.length} violation(s):`);
  for (const v of violations) console.error(`  ✗ ${v}`);
  process.exit(1);
}

console.log("Guardrails PASSED (docs, ratchet limits, event contracts, UI isolation, shadcn styling, sentinel invariants, docs current-state, gate ladder).");
