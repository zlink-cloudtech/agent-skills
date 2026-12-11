#!/usr/bin/env node
/**
 * Render the CHANGELOG.md entry for one release from conventional commits.
 *
 * `scripts/release.sh` calls this after the version bump, so the changelog has a
 * single generated source. Entries are grouped by commit type, and every bullet
 * keeps the short hash of the commit it came from.
 *
 * Usage:
 *   node scripts/changelog.mjs --version 1.2.3            # print the entry
 *   node scripts/changelog.mjs --version 1.2.3 --write    # update CHANGELOG.md
 *
 * Options:
 *   --version <x.y.z>    Release version (required)
 *   --date <YYYY-MM-DD>  Entry date (default: today)
 *   --from <ref>         Exclude commits reachable from this ref (default: latest v tag)
 *   --file <path>        Changelog file (default: <repo>/CHANGELOG.md)
 *   --tag-prefix <p>     Release tag prefix used by --from (default: v)
 *   --write              Rewrite the changelog instead of printing the entry
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_FILE = path.join(REPO_ROOT, "CHANGELOG.md");
const RELEASE_VERSION_RE = /^\d+\.\d+\.\d+$/;

const CHANGELOG_HEADER = [
  "# Changelog",
  "",
  "All notable changes to this project are documented in this file.",
  "",
  "The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),",
  "and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).",
].join("\n");

const SECTION_TITLES = [
  "Breaking Changes",
  "Features",
  "Bug Fixes",
  "Performance",
  "Refactoring",
  "Documentation",
  "Tests",
  "Build & CI",
  "Chores",
  "Styles",
  "Reverts",
  "Other Changes",
];

const TYPE_TO_SECTION = new Map([
  ["feat", "Features"],
  ["fixbug", "Bug Fixes"],
  ["fix", "Bug Fixes"],
  ["perf", "Performance"],
  ["refactor", "Refactoring"],
  ["docs", "Documentation"],
  ["test", "Tests"],
  ["build", "Build & CI"],
  ["ci", "Build & CI"],
  ["chore", "Chores"],
  ["style", "Styles"],
  ["revert", "Reverts"],
]);

// Release commits are bookkeeping, not user-facing changes.
const RELEASE_COMMIT_RE = /^chore(?:\([^)]*\))?!?:\s+release\b/i;
const CONVENTIONAL_RE = /^([a-zA-Z]+)(?:\(([^)]*)\))?(!)?:\s+(.+)$/;
const BREAKING_BODY_RE = /^BREAKING[ -]CHANGE:/m;

function fail(message) {
  process.stderr.write(`ERROR: ${message}\n`);
  process.exit(1);
}

function git(args) {
  return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();
}

function today() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function latestTag(prefix) {
  try {
    return git(["describe", "--tags", "--abbrev=0", "--match", `${prefix}*.*.*`]);
  } catch {
    return "";
  }
}

function readCommits(fromRef) {
  const range = fromRef ? `${fromRef}..HEAD` : "HEAD";
  const raw = execFileSync(
    "git",
    ["log", "--no-merges", "--pretty=format:%h%x1f%s%x1f%b%x1e", range],
    { cwd: REPO_ROOT, encoding: "utf8" },
  );

  return raw
    .split("\u001e")
    .map((record) => record.replace(/^\n/, ""))
    .filter((record) => record.trim() !== "")
    .map((record) => {
      const [hash = "", subject = "", body = ""] = record.split("\u001f");
      return { hash: hash.trim(), subject: subject.trim(), body };
    });
}

function classify(commit) {
  const match = commit.subject.match(CONVENTIONAL_RE);
  const breaking = Boolean(match?.[3]) || BREAKING_BODY_RE.test(commit.body);

  if (!match) {
    return { section: "Other Changes", breaking, text: commit.subject };
  }

  const type = match[1].toLowerCase();
  const scope = (match[2] ?? "").trim();
  const description = match[4].trim();
  const section = TYPE_TO_SECTION.get(type) ?? "Other Changes";
  const text = scope ? `**${scope}:** ${description}` : description;
  return { section, breaking, text };
}

function buildGroups(commits) {
  const groups = new Map(SECTION_TITLES.map((title) => [title, []]));

  for (const commit of commits) {
    if (RELEASE_COMMIT_RE.test(commit.subject)) continue;

    const { section, breaking, text } = classify(commit);
    const bullet = `${text} (${commit.hash})`;
    groups.get(section).push(bullet);
    if (breaking && section !== "Breaking Changes") {
      groups.get("Breaking Changes").push(bullet);
    }
  }

  return groups;
}

function renderEntry({ version, date, groups, fromRef }) {
  const lines = [`## [${version}] - ${date}`, ""];
  let rendered = false;

  for (const title of SECTION_TITLES) {
    const bullets = groups.get(title);
    if (!bullets || bullets.length === 0) continue;

    lines.push(`### ${title}`, "");
    for (const bullet of bullets) lines.push(`- ${bullet}`);
    lines.push("");
    rendered = true;
  }

  if (!rendered) {
    lines.push(fromRef ? `- No changes recorded since ${fromRef}.` : "- No changes recorded.", "");
  }

  return lines.join("\n").trimEnd();
}

function upsertEntry(source, version, entry) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const escapedVersion = version.replace(/\./g, "\\.");
  const versionHeading = new RegExp(`^## \\[${escapedVersion}\\]`);
  const start = lines.findIndex((line) => versionHeading.test(line));

  if (start === -1) {
    const firstSection = lines.findIndex((line) => /^## \[/.test(line));
    if (firstSection === -1) {
      return `${source.trimEnd()}\n\n${entry}\n`;
    }
    const before = lines.slice(0, firstSection).join("\n").trimEnd();
    const after = lines.slice(firstSection).join("\n").trimEnd();
    return `${before}\n\n${entry}\n\n${after}\n`;
  }

  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^## \[/.test(lines[index])) {
      end = index;
      break;
    }
  }

  const before = lines.slice(0, start).join("\n").trimEnd();
  const after = lines.slice(end).join("\n").trimEnd();
  return after ? `${before}\n\n${entry}\n\n${after}\n` : `${before}\n\n${entry}\n`;
}

function parseArgs(argv) {
  const options = {
    version: "",
    date: today(),
    from: "",
    file: DEFAULT_FILE,
    tagPrefix: "v",
    write: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case "--version":
        options.version = argv[++index] ?? "";
        break;
      case "--date":
        options.date = argv[++index] ?? "";
        break;
      case "--from":
        options.from = argv[++index] ?? "";
        break;
      case "--file":
        options.file = argv[++index] ?? "";
        break;
      case "--tag-prefix":
        options.tagPrefix = argv[++index] ?? "";
        break;
      case "--write":
        options.write = true;
        break;
      case "--print":
        options.write = false;
        break;
      case "--help":
      case "-h":
        process.stdout.write("Usage: node scripts/changelog.mjs --version <x.y.z> [--write]\n");
        process.exit(0);
        break;
      default:
        fail(`unknown option '${arg}'`);
    }
  }

  if (!RELEASE_VERSION_RE.test(options.version)) {
    fail("--version must be a release version (x.y.z)");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(options.date)) {
    fail("--date must be YYYY-MM-DD");
  }

  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const fromRef = options.from || latestTag(options.tagPrefix);
  const groups = buildGroups(readCommits(fromRef));
  const entry = renderEntry({ version: options.version, date: options.date, groups, fromRef });

  if (!options.write) {
    process.stdout.write(`${entry}\n`);
    return;
  }

  const source = fs.existsSync(options.file)
    ? fs.readFileSync(options.file, "utf8")
    : CHANGELOG_HEADER;
  fs.writeFileSync(options.file, upsertEntry(source, options.version, entry));
  process.stderr.write(
    `Updated ${path.relative(REPO_ROOT, options.file)} with ${options.version}\n`,
  );
}

main();
