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
  const args = { feature: "muse-bootstrap-v6", base: null, skipCommits: false };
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
const notices = [];

const SKILL_PATH_RE = /\.agents\/skills\/[a-zA-Z0-9._\/-]+\.(?:md|sh|ts|mjs|tsv)/g;
const SHA_RE = /^[0-9a-f]{7,40}$/i;

function git(cmdArgs) {
  return execFileSync("git", cmdArgs, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function commitExists(sha) {
  try {
    git(["cat-file", "-e", `${sha}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function validateEvidenceCell(rawEvidence, contextLabel) {
  const evidence = rawEvidence.trim();
  if (!evidence) {
    errors.push(`[traceability] ${contextLabel} has an empty evidence pointer.`);
    return;
  }
  const tokens = evidence.split(/[\s,]+/).filter(Boolean);
  let resolvedPointers = 0;
  let ephemeralPointers = 0;
  let missingEphemeral = 0;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (/^commit$/i.test(token)) {
      const sha = tokens[i + 1];
      i += 1;
      if (!sha || !SHA_RE.test(sha)) {
        errors.push(`[traceability] ${contextLabel}: "commit" must be followed by a git SHA.`);
        continue;
      }
      if (!commitExists(sha)) {
        errors.push(`[traceability] ${contextLabel}: referenced commit does not exist: ${sha}`);
        continue;
      }
      resolvedPointers += 1;
      continue;
    }

    if (token.startsWith(".cache/")) {
      if (!/^\.cache\/[A-Za-z0-9._\/-]+$/.test(token) || token.split("/").includes("..")) {
        errors.push(`[traceability] ${contextLabel}: invalid cache artifact pointer ${token}`);
        continue;
      }
      ephemeralPointers += 1;
      resolvedPointers += 1;
      if (!existsSync(path.join(REPO_ROOT, token))) missingEphemeral += 1;
      continue;
    }

    if (token.startsWith("/")) {
      if (existsSync(token)) {
        resolvedPointers += 1;
        continue;
      }
      const cacheIndex = token.indexOf("/.cache/");
      if (
        cacheIndex > 0 &&
        /^\/\.cache\/(?:loop|verify-muse)\/[A-Za-z0-9._\/-]+$/.test(token.slice(cacheIndex)) &&
        !token.split("/").includes("..")
      ) {
        ephemeralPointers += 1;
        resolvedPointers += 1;
        missingEphemeral += 1;
        continue;
      }
      errors.push(`[traceability] ${contextLabel}: absolute artifact pointer does not exist: ${token}`);
      continue;
    }

    if (/^(?:\.scratch|scripts|packages|docs|\.agents)\//.test(token)) {
      let filePath = token;
      let commitRef = null;
      const atIndex = token.lastIndexOf("@");
      if (atIndex > 0 && SHA_RE.test(token.slice(atIndex + 1))) {
        filePath = token.slice(0, atIndex);
        commitRef = token.slice(atIndex + 1);
      }
      if (!existsSync(path.join(REPO_ROOT, filePath))) {
        errors.push(`[traceability] ${contextLabel}: referenced path does not exist: ${filePath}`);
        continue;
      }
      if (commitRef && !commitExists(commitRef)) {
        errors.push(`[traceability] ${contextLabel}: referenced commit does not exist: ${commitRef}`);
        continue;
      }
      resolvedPointers += 1;
      continue;
    }

    errors.push(
      `[traceability] ${contextLabel}: unrecognized evidence pointer "${token}" (expected commit SHA, repo path, .cache artifact, or absolute artifact path).`,
    );
  }

  if (resolvedPointers === 0) {
    errors.push(`[traceability] ${contextLabel}: evidence has no resolvable pointer.`);
  }
  if (ephemeralPointers > 0 && missingEphemeral > 0) {
    notices.push(
      `[traceability] ${contextLabel}: ${missingEphemeral} ephemeral .cache artifact pointer(s) are not present in this worktree (gitignored proof artifacts).`,
    );
  }
}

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
      const rowLabel = `.scratch/${args.feature}/decisions.tsv:${i + 1} (phase=${cols[1]})`;
      const skillRefs = `${cols[3]} ${cols[4]}`.match(SKILL_PATH_RE) ?? [];
      validateSkillPaths(skillRefs, rowLabel);
      validateEvidenceCell(cols[4], rowLabel);
    }
  }
}

// 2b. Validate optional retro report skill traceability.
const retroPath = path.join(featureDir, "retro.md");
if (existsSync(retroPath)) {
  const retroText = readFileSync(retroPath, "utf8");
  const retroSkillRefs = retroText.match(SKILL_PATH_RE) ?? [];
  validateSkillPaths(retroSkillRefs, `.scratch/${args.feature}/retro.md`);
}

// 3. Validate non-merge commits since base ref carry valid Skills: trailer.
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

if (notices.length > 0) {
  console.log("Traceability notices:");
  for (const notice of notices) console.log(`  - ${notice}`);
}

if (errors.length > 0) {
  console.error(`\nSkill traceability FAILED with ${errors.length} issue(s):`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}

console.log(`Skill traceability PASSED for .scratch/${args.feature} and branch commits.`);
