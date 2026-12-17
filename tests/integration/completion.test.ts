import { describe, it, expect, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerCompletion } from "../../cli/src/commands/completion.js";

/**
 * skillkit completion — shell completion script generation
 */
describe("skillkit completion", () => {
  async function runCompletion(args: string[]): Promise<{ stdout: string; stderr: string }> {
    let stdout = "";
    let stderr = "";
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdout += String(chunk);
      return true;
    });
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderr += String(chunk);
      return true;
    });
    const program = new Command().exitOverride();
    registerCompletion(program);
    try {
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }
    return { stdout, stderr };
  }

  afterEach(() => {
    process.exitCode = undefined;
  });

  it("AC1: `completion bash` outputs a bash completion script", async () => {
    const { stdout } = await runCompletion(["completion", "bash"]);

    expect(stdout).toContain("_skillkit_completion");
    expect(stdout).toContain("complete -F _skillkit_completion skillkit");
  });

  it("AC2: bash completion script includes all top-level commands", async () => {
    const { stdout } = await runCompletion(["completion", "bash"]);

    const commands = [
      "download",
      "publish",
      "pack",
      "list",
      "show",
      "init",
      "config",
      "sync",
      "installed",
      "unpublish",
      "update",
      "completion",
    ];
    for (const cmd of commands) {
      expect(stdout).toContain(cmd);
    }
    expect(stdout).not.toContain("upload");
    expect(stdout).not.toContain("delete");
  });

  it("AC3: bash completion script includes agent options", async () => {
    const { stdout } = await runCompletion(["completion", "bash"]);

    expect(stdout).toContain("copilot");
    expect(stdout).toContain("claude");
    expect(stdout).toContain("roo");
    expect(stdout).toContain("costrict");
    expect(stdout).toContain("dsh");
  });

  it("AC4: `completion` with no argument defaults to bash", async () => {
    const { stdout: withBash } = await runCompletion(["completion", "bash"]);
    const { stdout: withDefault } = await runCompletion(["completion"]);

    expect(withDefault).toBe(withBash);
  });

  it("AC5: `completion zsh` outputs a zsh completion script", async () => {
    const { stdout } = await runCompletion(["completion", "zsh"]);

    expect(stdout).toContain("#compdef skillkit");
    expect(stdout).toContain("_skillkit()");
    expect(stdout).toContain("_arguments");
    expect(stdout).toContain("_describe");
  });

  it("AC5b: zsh completion script includes all top-level commands and excludes legacy names", async () => {
    const { stdout } = await runCompletion(["completion", "zsh"]);

    const commands = [
      "download",
      "publish",
      "pack",
      "list",
      "show",
      "init",
      "config",
      "add",
      "sync",
      "installed",
      "unpublish",
      "update",
      "completion",
      "help",
    ];
    for (const cmd of commands) {
      expect(stdout).toContain(cmd);
    }
    expect(stdout).not.toContain("upload");
    expect(stdout).not.toContain("delete");
  });

  it("AC5c: zsh completion script includes agent values and command options", async () => {
    const { stdout } = await runCompletion(["completion", "zsh"]);

    for (const agent of ["copilot", "claude", "roo", "costrict", "hermes", "dsh"]) {
      expect(stdout).toContain(agent);
    }
    for (const option of [
      "--agent",
      "--output",
      "--global",
      "--force",
      "--no-auth",
      "--out",
      "--search",
      "--config",
      "--output-format",
    ]) {
      expect(stdout).toContain(option);
    }
    expect(stdout).toContain("set-release-token");
    expect(stdout).toContain("set-update-protocol");
    expect(stdout).toContain("github-release");
    expect(stdout).toContain("npm-registry");
    expect(stdout).toContain("_values 'value' true false");
    expect(stdout).toContain("'init:Create a .skillkit.yaml template");
  });

  it("AC5d: zsh completion lists bash and zsh shells and keeps parameter expansions", async () => {
    const { stdout } = await runCompletion(["completion", "zsh"]);

    expect(stdout).toContain("'bash:Bash completion script' 'zsh:Zsh completion script'");
    expect(stdout).toContain('_arguments "${specs[@]}"');
  });

  it("AC7: unsupported shell prints error and sets non-zero exit code", async () => {
    const { stderr } = await runCompletion(["completion", "csh"]);

    expect(stderr).toContain("unsupported shell");
    expect(stderr).toContain("csh");
    expect(stderr).toContain("Supported shells: bash, zsh");
    expect(process.exitCode).toBe(1);
  });

  it("AC8: bash completion filters out already-used options", async () => {
    const { stdout } = await runCompletion(["completion", "bash"]);

    // Verify the filter function exists
    expect(stdout).toContain("_filter_used_options");
    expect(stdout).toContain("used_opts+=");
  });

  it("AC9: bash completion includes expected command and option surfaces", async () => {
    const { stdout } = await runCompletion(["completion", "bash"]);

    expect(stdout).toContain("add");
    expect(stdout).toContain("pack");
    expect(stdout).toContain("--global");
    expect(stdout).toContain("--output-format");
    expect(stdout).toContain("text json");
    expect(stdout).toContain("--no-auth");
    expect(stdout).toContain("--out");
    expect(stdout).toContain("set-release-token");
    expect(stdout).toContain("set-update-protocol");
    expect(stdout).toContain("github-release");
    expect(stdout).toContain("npm-registry");
    expect(stdout).toContain("_skillkit_list_local_skills");
    expect(stdout).toMatch(/download\)[\s\S]*?_skillkit_list_local_skills/);
    expect(stdout).toMatch(/add\)[\s\S]*?_skillkit_list_local_skills/);
    expect(stdout).toMatch(/show\)[\s\S]*?_skillkit_list_local_skills/);
    expect(stdout).toMatch(/unpublish\)[\s\S]*?--force/);
  });

  it("AC10: both shells complete the global --output-format option and its values", async () => {
    for (const shell of ["bash", "zsh"]) {
      const { stdout } = await runCompletion(["completion", shell]);
      expect(stdout).toContain("--output-format");
      expect(stdout).toContain("text json");
    }
  });
});
