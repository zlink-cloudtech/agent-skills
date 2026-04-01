#!/usr/bin/env node
/**
 * Auto-push script: Automatically discovers and pushes all skills from the skills/ directory
 * to the configured registry.
 *
 * Usage:
 *   node scripts/push-skills.js [--dry-run] [--parallel N] [--registry URL] [--token TOKEN]
 *
 * Environment variables:
 *   SKILLKIT_REGISTRY - Override registry URL
 *   SKILLKIT_TOKEN    - Override registry token
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync, spawn } from "node:child_process";
import os from "node:os";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const skillsDir = path.resolve(rootDir, "skills");

// Parse command line arguments
const args = process.argv.slice(2);
const isDryRun = args.includes("--dry-run");
const parallelMatch = args.find((arg) => arg.startsWith("--parallel="));
const maxParallel = parallelMatch ? parseInt(parallelMatch.split("=")[1], 10) : 1;
const registryMatch = args.find((arg) => arg.startsWith("--registry="));
const tokenMatch = args.find((arg) => arg.startsWith("--token="));

// Read ~/.skillkitrc.json for defaults
let fileConfig = {};
try {
  const configPath = path.join(os.homedir(), ".skillkitrc.json");
  const content = fs.readFileSync(configPath, "utf-8");
  fileConfig = JSON.parse(content);
} catch {
  // Config file doesn't exist or is invalid
}

// Determine final registry and token (with priority: CLI args > env vars > config file > defaults)
const registry = registryMatch
  ? registryMatch.split("=")[1]
  : process.env.SKILLKIT_REGISTRY || fileConfig.registry || "https://registry.skills.zlink.dev";

const token = tokenMatch
  ? tokenMatch.split("=")[1]
  : process.env.SKILLKIT_TOKEN || fileConfig.token || "";

const colors = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  blue: "\x1b[34m",
};

function log(message, color) {
  const prefix = color ? color : "";
  const reset = prefix ? colors.reset : "";
  console.log(`${prefix}${message}${reset}`);
}

function findSkills() {
  const skills = [];

  if (!fs.existsSync(skillsDir)) {
    log(`Skills directory not found: ${skillsDir}`, colors.yellow);
    return skills;
  }

  // Scan: skills/<author>/<skill-name>/
  const authors = fs.readdirSync(skillsDir);

  for (const author of authors) {
    if (author.startsWith(".")) continue;

    const authorPath = path.resolve(skillsDir, author);
    const stat = fs.statSync(authorPath);
    if (!stat.isDirectory()) continue;

    const skillNames = fs.readdirSync(authorPath);

    for (const skillName of skillNames) {
      const skillPath = path.resolve(authorPath, skillName);
      const stat = fs.statSync(skillPath);
      if (!stat.isDirectory()) continue;

      const manifestPath = path.resolve(skillPath, "skill.json");

      // Check if skill.json exists
      if (!fs.existsSync(manifestPath)) {
        log(`  ⚠ Skipping ${author}/${skillName} (no skill.json found)`, colors.yellow);
        continue;
      }

      // Read and parse manifest
      let manifest;
      try {
        const content = fs.readFileSync(manifestPath, "utf-8");
        manifest = JSON.parse(content);
      } catch (err) {
        log(`  ⚠ Skipping ${author}/${skillName} (invalid skill.json)`, colors.yellow);
        continue;
      }

      skills.push({
        author,
        name: skillName,
        path: skillPath,
        manifest,
      });
    }
  }

  return skills;
}

async function uploadSkill(skillPath) {
  return new Promise((resolve) => {
    const cliPath = path.resolve(rootDir, "cli/dist/index.js");
    const env = {
      ...process.env,
      SKILLKIT_REGISTRY: registry,
      SKILLKIT_TOKEN: token,
    };
    const cli = spawn("node", [cliPath, "upload", skillPath], {
      cwd: rootDir,
      stdio: "pipe",
      env,
    });

    let stdout = "";
    let stderr = "";

    cli.stdout?.on("data", (data) => {
      stdout += data.toString();
    });

    cli.stderr?.on("data", (data) => {
      stderr += data.toString();
    });

    cli.on("close", (code) => {
      if (code === 0) {
        resolve({ success: true, message: stdout.trim() });
      } else {
        resolve({ success: false, message: stderr.trim() || stdout.trim() });
      }
    });

    cli.on("error", (err) => {
      resolve({ success: false, message: err.message });
    });
  });
}

async function pushSkillsSequential(skills) {
  let successCount = 0;
  let failureCount = 0;
  const errors = [];

  for (const skill of skills) {
    const skillRef = `${skill.author}/${skill.name}@${skill.manifest?.version || "?"}`;
    process.stdout.write(`→ Pushing ${skillRef}... `);

    if (isDryRun) {
      log("(dry-run, skipped)", colors.dim);
      successCount++;
      continue;
    }

    try {
      const result = await uploadSkill(skill.path);
      if (result.success) {
        log(result.message, colors.green);
        successCount++;
      } else {
        log(`FAILED`, colors.red);
        log(`  ${result.message}`, colors.red);
        failureCount++;
        errors.push({ skill: skillRef, error: result.message });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log(`ERROR`, colors.red);
      log(`  ${message}`, colors.red);
      failureCount++;
      errors.push({ skill: skillRef, error: message });
    }
  }

  // Print summary
  console.log("");
  if (isDryRun) {
    log(`[DRY RUN] Would push ${skills.length} skill(s)`, colors.blue);
  } else {
    log(`Summary: ${successCount} pushed, ${failureCount} failed`, colors.blue);
    if (errors.length > 0) {
      log("Errors:", colors.red);
      for (const err of errors) {
        log(`  - ${err.skill}: ${err.error}`, colors.red);
      }
    }
  }
}

async function pushSkillsParallel(skills, concurrency) {
  let successCount = 0;
  let failureCount = 0;
  const errors = [];

  const results = await Promise.allSettled(skills.map((skill) => uploadSkill(skill.path)));

  for (let i = 0; i < skills.length; i++) {
    const skill = skills[i];
    const skillRef = `${skill.author}/${skill.name}@${skill.manifest?.version || "?"}`;
    const result = results[i];

    if (isDryRun) {
      log(`✓ ${skillRef} (dry-run)`, colors.dim);
      successCount++;
      continue;
    }

    if (result.status === "fulfilled") {
      const uploadResult = result.value;
      if (uploadResult.success) {
        log(`✓ ${skillRef}`, colors.green);
        successCount++;
      } else {
        log(`✗ ${skillRef}`, colors.red);
        failureCount++;
        errors.push({ skill: skillRef, error: uploadResult.message });
      }
    } else {
      log(`✗ ${skillRef}`, colors.red);
      failureCount++;
      errors.push({ skill: skillRef, error: result.reason });
    }
  }

  // Print summary
  console.log("");
  if (isDryRun) {
    log(`[DRY RUN] Would push ${skills.length} skill(s)`, colors.blue);
  } else {
    log(`Summary: ${successCount} pushed, ${failureCount} failed`, colors.blue);
    if (errors.length > 0) {
      log("Errors:", colors.red);
      for (const err of errors) {
        log(`  - ${err.skill}: ${err.error}`, colors.red);
      }
    }
  }
}

async function main() {
  log("🚀 Skill Registry Push Tool", colors.blue);
  console.log("");

  // Show configuration
  log("Configuration:", colors.blue);
  log(`  Registry: ${registry}`, colors.dim);
  log(
    `  Token: ${token ? token.slice(0, 3) + "*".repeat(Math.max(0, token.length - 3)) : "(not set)"}`,
    colors.dim,
  );
  console.log("");

  // Check if CLI is built
  const cliDistDir = path.resolve(rootDir, "cli/dist");
  if (!fs.existsSync(cliDistDir)) {
    log("Building CLI...", colors.blue);
    try {
      execSync("pnpm --filter=@zlink-cloudtech/skillkit build", {
        cwd: rootDir,
        stdio: "inherit",
      });
    } catch {
      log("Failed to build CLI", colors.red);
      process.exit(1);
    }
  }

  // Discover skills
  log("Discovering skills...", colors.blue);
  const skills = findSkills();

  if (skills.length === 0) {
    log("No skills found to push", colors.yellow);
    return;
  }

  log(`Found ${skills.length} skill(s):`, colors.green);
  for (const skill of skills) {
    const version = skill.manifest?.version || "?";
    log(`  - ${skill.author}/${skill.name}@${version}`);
  }
  console.log("");

  if (isDryRun) {
    log(`[DRY RUN MODE] Will not actually push any skills`, colors.yellow);
    console.log("");
  }

  // Push skills
  log(`Pushing with concurrency=${maxParallel}...`, colors.blue);
  if (maxParallel === 1) {
    await pushSkillsSequential(skills);
  } else {
    await pushSkillsParallel(skills, maxParallel);
  }
}

main().catch((err) => {
  log(`Fatal error: ${err.message}`, colors.red);
  process.exit(1);
});
