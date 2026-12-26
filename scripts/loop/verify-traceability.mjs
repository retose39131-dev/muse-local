#!/usr/bin/env node
/**
 * Skill Traceability Gate (principle-encode-lessons-in-structure + show-me-your-work).
 * Guarantees that specs, tickets, decision logs, and branch commits trace back to
 * real skill files under .agents/skills/ (or ~/.agents/skills/rex).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");

function parseArgs(argv) {
  const args = { feature: "muse-bootstrap-v5", base: null, skipCommits: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--feature" && argv[i + 1]) {
      args.feature = argv[++i];
    } else if (argv[i] === "--base" && argv[i + 1]) {
      args.base = argv[++i];
    } else if (argv[i] === "--skip-commits") {
      args.skipCommits = true;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const errors = [];

const SKILL_PATH_RE = /\.agents\/skills\/[a-zA-Z0-9._\/-]+\.(?:md|sh|ts|mjs|tsv)/g;

function validateSkillPaths(pathsFound, contextLabel) {
  if (pathsFound.length === 0) {
    errors.push(`[traceability] ${contextLabel} has no .agents/skills/... reference.`);
    return;
  }
  for (const skillPath of new Set(pathsFound)) {
    const abs = path.join(REPO_ROOT, skillPath);
    if (!existsSync(abs)) {
      errors.push(`[traceability] ${contextLabel} references missing skill file: ${skillPath}`);
    }
  }
}

// 1. Validate spec and all tickets under .scratch/<feature>/
const featureDir = path.join(REPO_ROOT, ".scratch", args.feature);
const specPath = path.join(featureDir, "spec.md");
if (!existsSync(specPath)) {
  errors.push(`[traceability] Missing spec file: .scratch/${args.feature}/spec.md`);
} else {
  const specText = readFileSync(specPath, "utf8");
  const skillsLine = specText.match(/^\*\*Skills:\*\*\s*(.+)$/m);
  if (!skillsLine) {
    errors.push(`[traceability] .scratch/${args.feature}/spec.md missing **Skills:** header line.`);
  } else {
    const paths = skillsLine[1].match(SKILL_PATH_RE) ?? [];
    validateSkillPaths(paths, `.scratch/${args.feature}/spec.md`);
  }
}

const issuesDir = path.join(featureDir, "issues");
if (!existsSync(issuesDir)) {
  errors.push(`[traceability] Missing issues directory: .scratch/${args.feature}/issues`);
} else {
  const ticketFiles = readdirSync(issuesDir)
    .filter((f) => f.endsWith(".md"))
    .sort();
  if (ticketFiles.length === 0) {
    errors.push(`[traceability] No ticket files in .scratch/${args.feature}/issues`);
  }
  for (const file of ticketFiles) {
    const relPath = `.scratch/${args.feature}/issues/${file}`;
    const text = readFileSync(path.join(issuesDir, file), "utf8");
    const skillsLine = text.match(/^\*\*Skills:\*\*\s*(.+)$/m);
    if (!skillsLine) {
      errors.push(`[traceability] ${relPath} missing **Skills:** header line.`);
    } else {
      const paths = skillsLine[1].match(SKILL_PATH_RE) ?? [];
      validateSkillPaths(paths, relPath);
    }
    if (!/^\*\*Status:\*\*\s*(ready-for-agent|claimed|resolved|ready-for-human|needs-info|needs-triage|wontfix)\s*$/m.test(text)) {
      errors.push(`[traceability] ${relPath} has missing or invalid **Status:** value.`);
    }
    if (!/^\*\*Blocked by:\*\*\s*.+$/m.test(text)) {
      errors.push(`[traceability] ${relPath} missing **Blocked by:** line.`);
    }
  }
}

// 2. Validate show-me-your-work decision log if present.
const decisionsPath = path.join(featureDir, "decisions.tsv");
if (existsSync(decisionsPath)) {
  const lines = readFileSync(decisionsPath, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.length > 0);
  if (lines.length === 0 || lines[0] !== "ts\tphase\tdecision\twhy\tevidence\tresult") {
    errors.push(
      `[traceability] .scratch/${args.feature}/decisions.tsv must start with show-me-your-work TSV header: ts\\tphase\\tdecision\\twhy\\tevidence\\tresult`,
    );
  } else {
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split("\t");
      if (cols.length !== 6) {
        errors.push(
          `[traceability] .scratch/${args.feature}/decisions.tsv:${i + 1} expected 6 tab-separated columns, found ${cols.length}`,
        );
        continue;
      }
      const skillRefs = `${cols[3]} ${cols[4]}`.match(SKILL_PATH_RE) ?? [];
      validateSkillPaths(
        skillRefs,
        `.scratch/${args.feature}/decisions.tsv:${i + 1} (phase=${cols[1]})`,
      );
    }
  }
}

// 3. Validate non-merge commits since base ref carry valid Skills: trailer.
function git(cmdArgs) {
  return execFileSync("git", cmdArgs, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function resolveBaseRef(explicitBase) {
  if (explicitBase) return explicitBase;
  for (const candidate of ["main", "master"]) {
    try {
      git(["rev-parse", "--verify", candidate]);
      return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

if (!args.skipCommits) {
  const baseRef = resolveBaseRef(args.base);
  if (baseRef) {
    let mergeBase = "";
    try {
      mergeBase = git(["merge-base", baseRef, "HEAD"]);
    } catch {
      mergeBase = "";
    }
    if (mergeBase) {
      const shas = git(["rev-list", "--no-merges", `${mergeBase}..HEAD`])
        .split(/\r?\n/)
        .filter(Boolean);
      for (const sha of shas) {
        const body = git(["show", "-s", "--format=%B", sha]);
        const subject = git(["show", "-s", "--format=%s", sha]);
        const trailerLines = body
          .split(/\r?\n/)
          .filter((line) => /^Skills:\s*/i.test(line));
        if (trailerLines.length === 0) {
          errors.push(
            `[traceability] Commit ${sha.slice(0, 8)} ("${subject}") is missing a "Skills: .agents/skills/..." trailer.`,
          );
          continue;
        }
        const paths = trailerLines.join(" ").match(SKILL_PATH_RE) ?? [];
        validateSkillPaths(paths, `Commit ${sha.slice(0, 8)} ("${subject}")`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`\nSkill traceability FAILED with ${errors.length} issue(s):`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}

console.log(`Skill traceability PASSED for .scratch/${args.feature} and branch commits.`);
