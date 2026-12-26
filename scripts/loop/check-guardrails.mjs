#!/usr/bin/env node
/**
 * Deterministic repository guardrails encoded from AGENTS.md, shadcn, codebase-design,
 * software-factory (Ratchet), and principle-encode-lessons-in-structure.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");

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

// 2. Ratchet file-size checks (prevent god-file regressions).
const ratchetPath = path.join(REPO_ROOT, "scripts/loop/ratchet-limits.json");
const ratchetConfig = JSON.parse(readFileSync(ratchetPath, "utf8"));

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
    notices.push(
      `[ratchet-can-tighten] ${fileRel}: ${lines} lines < limit ${rule.maxLines} (target ${rule.targetLines})`,
    );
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

// 3. Presentation/Business isolation for shared UI & common components (AGENTS.md).
const isolatedDirs = [
  path.join(REPO_ROOT, "packages/web/src/components/ui"),
  path.join(REPO_ROOT, "packages/web/src/components/common"),
];
const forbiddenInIsolated = [
  { regex: /\bapi\.[a-zA-Z_$]/, label: "direct api.* call" },
  { regex: /\bnew\s+WebSocket\b/, label: "direct WebSocket construction" },
  { regex: /\bfetch\s*\(/, label: "direct fetch() call" },
  { regex: /from\s+["'][^"']*\/lib\/api(?:\.js|\.ts)?["']/, label: "import from lib/api" },
];

for (const dir of isolatedDirs) {
  const files = walkFiles(dir, (p) => /\.(ts|tsx)$/.test(p));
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

// 4. shadcn styling discipline: no space-x-*/space-y-*, no untracked raw hex colors.
const webSrcDir = path.join(REPO_ROOT, "packages/web/src");
const webFiles = walkFiles(
  webSrcDir,
  (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts") && !p.endsWith(".test.tsx"),
);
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

if (notices.length > 0) {
  console.log("Guardrail notices:");
  for (const note of notices) console.log(`  - ${note}`);
}

if (violations.length > 0) {
  console.error(`\nGuardrails FAILED with ${violations.length} violation(s):`);
  for (const v of violations) console.error(`  ✗ ${v}`);
  process.exit(1);
}

console.log("Guardrails PASSED (docs, ratchet limits, UI isolation, shadcn styling).");
