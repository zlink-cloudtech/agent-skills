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
  });

  it("AC4: `completion` with no argument defaults to bash", async () => {
    const { stdout: withBash } = await runCompletion(["completion", "bash"]);
    const { stdout: withDefault } = await runCompletion(["completion"]);

    expect(withDefault).toBe(withBash);
  });

  it("AC5: `completion zsh` outputs a zsh completion script", async () => {
    const { stdout } = await runCompletion(["completion", "zsh"]);

    expect(stdout).toContain("#compdef skillkit");
    expect(stdout).toContain("_skillkit");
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
      "sync",
      "installed",
      "unpublish",
      "completion",
    ];
    for (const cmd of commands) {
      expect(stdout).toContain(cmd);
    }
    expect(stdout).not.toContain("upload");
    expect(stdout).not.toContain("delete");
  });

  it("AC6: `completion fish` outputs a fish completion script", async () => {
    const { stdout } = await runCompletion(["completion", "fish"]);

    expect(stdout).toContain("complete -c skillkit");
  });

  it("AC6b: fish completion script includes all top-level commands and excludes legacy names", async () => {
    const { stdout } = await runCompletion(["completion", "fish"]);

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
      "completion",
    ];
    for (const cmd of commands) {
      expect(stdout).toContain(cmd);
    }
    expect(stdout).not.toContain("upload");
    expect(stdout).not.toContain("delete");
  });

  it("AC7: unsupported shell prints error and sets non-zero exit code", async () => {
    const { stderr } = await runCompletion(["completion", "csh"]);

    expect(stderr).toContain("unsupported shell");
    expect(stderr).toContain("csh");
    expect(process.exitCode).toBe(1);
  });

  it("AC-PS1: `completion powershell` outputs a powershell completion script", async () => {
    const { stdout } = await runCompletion(["completion", "powershell"]);

    expect(stdout).toContain("Register-ArgumentCompleter");
    expect(stdout).toContain("-Native -CommandName skillkit");
  });

  it("AC-PS2: powershell completion script includes all top-level commands", async () => {
    const { stdout } = await runCompletion(["completion", "powershell"]);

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
      "completion",
    ];
    for (const cmd of commands) {
      expect(stdout).toContain(cmd);
    }
    expect(stdout).not.toContain("upload");
    expect(stdout).not.toContain("delete");
  });

  it("AC-PS2b: legacy completion command names are absent in all shells", async () => {
    const [bash, zsh, fish, ps] = await Promise.all([
      runCompletion(["completion", "bash"]).then((r) => r.stdout),
      runCompletion(["completion", "zsh"]).then((r) => r.stdout),
      runCompletion(["completion", "fish"]).then((r) => r.stdout),
      runCompletion(["completion", "powershell"]).then((r) => r.stdout),
    ]);

    for (const out of [bash, zsh, fish, ps]) {
      expect(out).not.toContain("upload");
      expect(out).not.toContain("delete");
    }
  });

  it("AC-PS3: powershell completion script includes agent values", async () => {
    const { stdout } = await runCompletion(["completion", "powershell"]);

    expect(stdout).toContain("copilot");
    expect(stdout).toContain("claude");
    expect(stdout).toContain("roo");
    expect(stdout).toContain("costrict");
  });

  it("AC-PS4: powershell completion script includes --global flag for download", async () => {
    const { stdout } = await runCompletion(["completion", "powershell"]);

    expect(stdout).toContain("--global");
  });

  it("AC-PS5: powershell completion script includes set-update-protocol, github-release, npm-registry", async () => {
    const { stdout } = await runCompletion(["completion", "powershell"]);

    expect(stdout).toContain("set-update-protocol");
    expect(stdout).toContain("github-release");
    expect(stdout).toContain("npm-registry");
  });

  it("AC-PS6: powershell completion script includes set-release-token", async () => {
    const { stdout } = await runCompletion(["completion", "powershell"]);

    expect(stdout).toContain("set-release-token");
  });

  it("AC8: bash completion filters out already-used options", async () => {
    const { stdout } = await runCompletion(["completion", "bash"]);

    // Verify the filter function exists
    expect(stdout).toContain("_filter_used_options");
    expect(stdout).toContain("used_opts+=");
  });

  it("AC9: fish completion excludes already-used options with __fish_option_seen", async () => {
    const { stdout } = await runCompletion(["completion", "fish"]);

    // Verify fish completion uses deduplication
    expect(stdout).toContain("not __fish_option_seen --agent");
    expect(stdout).toContain("not __fish_option_seen --output");
    expect(stdout).toContain("not __fish_option_seen --global");
    expect(stdout).toContain("not __fish_option_seen --force");
    expect(stdout).toContain("not __fish_option_seen --config");
  });

  it("AC10: --global flag is present for `download` in all four shell completion scripts", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("--global");
    expect(zsh).toContain("--global");
    expect(fish).toContain("--global");
    expect(ps).toContain("--global");
  });

  it("AC10b: `pack` command is present in all four shell completion scripts", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("pack");
    expect(zsh).toContain("pack");
    expect(fish).toContain("pack");
    expect(ps).toContain("pack");
  });

  it("AC10c: publish and pack completion include their new path-related flags", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("--no-auth");
    expect(bash).toContain("--out");
    expect(zsh).toContain("--no-auth");
    expect(zsh).toContain("--out");
    expect(fish).toContain("--no-auth");
    expect(fish).toContain("--out");
    expect(ps).toContain("--no-auth");
    expect(ps).toContain("--out");
  });

  it("AC11: shell-choice suggestions in generated scripts include powershell", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);

    expect(bash).toContain('compgen -W "bash zsh fish powershell"');
    expect(zsh).toContain("powershell:PowerShell completion script");
    expect(fish).toContain('complete -c skillkit -n "__fish_seen_subcommand_from completion" -a "bash zsh fish powershell"');
  });

  it("AC12: unpublish force help wording uses unpublish terminology in zsh and fish", async () => {
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);

    expect(zsh).toContain("--force[confirm unpublish]");
    expect(fish).toContain('complete -c skillkit -n "__fish_seen_subcommand_from unpublish; and not __fish_option_seen --force" -l force -d "Confirm unpublish"');
    expect(zsh).not.toContain("confirm deletion");
    expect(fish).not.toContain("Confirm deletion");
  });

  it("AC11: `show` command completes skill refs from registry in all four shell completion scripts", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    // bash: show case should call the combined helper (registry + local)
    expect(bash).toMatch(/show\)[\s\S]*?_skillkit_list_skills/);
    expect(bash).toMatch(/show\)[\s\S]*?_skillkit_list_local_skills/);
    // zsh: show case should use _skillkit_complete_all_refs (registry + local)
    expect(zsh).toContain("show)");
    expect(zsh).toMatch(/show\)[\s\S]*?_skillkit_complete_all_refs/);
    // fish: show should have skill ref completion (registry + local)
    expect(fish).toContain("__fish_seen_subcommand_from show");
    expect(fish).toMatch(/__fish_seen_subcommand_from show[\s\S]*?__skillkit_all_refs/);
    // powershell: show case should call skill ref helpers
    expect(ps).toMatch(/'show'[\s\S]*?Get-SkillkitRefs/);
    expect(ps).toMatch(/'show'[\s\S]*?Get-LocalSkillkitRefs/);
  });

  it("AC12: `costrict` agent is present in all four shell completion scripts for --agent option", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("costrict");
    expect(zsh).toContain("costrict");
    expect(fish).toContain("costrict");
    expect(ps).toContain("costrict");
  });

  it("AC13: config completion includes set-release-token in all shells", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("set-release-token");
    expect(zsh).toContain("set-release-token");
    expect(fish).toContain("set-release-token");
    expect(ps).toContain("set-release-token");
  });

  it("AC14: config completion includes set-update-protocol in all shells", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("set-update-protocol");
    expect(zsh).toContain("set-update-protocol");
    expect(fish).toContain("set-update-protocol");
    expect(ps).toContain("set-update-protocol");
  });

  it("AC15: set-update-protocol completion includes github-release in all shells", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("github-release");
    expect(zsh).toContain("github-release");
    expect(fish).toContain("github-release");
    expect(ps).toContain("github-release");
  });

  it("AC15b: set-update-protocol completion includes npm-registry in all shells", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("npm-registry");
    expect(zsh).toContain("npm-registry");
    expect(fish).toContain("npm-registry");
    expect(ps).toContain("npm-registry");
  });

  it("AC16: config completion includes show subcommand in all shells", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("show");
    expect(zsh).toContain("show");
    expect(fish).toContain("show");
    expect(ps).toContain("show");
  });

  it("AC16b: config completion includes cooldown commands in all shells", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    expect(bash).toContain("set-update-cooldown");
    expect(bash).toContain("set-cooldown-threshold");
    expect(bash).toContain("set-cooldown-duration");
    expect(bash).toContain("reset-update-cooldown");
    expect(zsh).toContain("set-update-cooldown");
    expect(zsh).toContain("set-cooldown-threshold");
    expect(zsh).toContain("set-cooldown-duration");
    expect(zsh).toContain("reset-update-cooldown");
    expect(fish).toContain("set-update-cooldown");
    expect(fish).toContain("set-cooldown-threshold");
    expect(fish).toContain("set-cooldown-duration");
    expect(fish).toContain("reset-update-cooldown");
    expect(ps).toContain("set-update-cooldown");
    expect(ps).toContain("set-cooldown-threshold");
    expect(ps).toContain("set-cooldown-duration");
    expect(ps).toContain("reset-update-cooldown");
  });

  it("AC17: `add` command is present and completes skill refs + --agent + --config in all shells", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    // command listed in top-level commands
    expect(bash).toContain("add");
    expect(zsh).toContain("add:Add a skill dependency to .skillkit.yaml");
    expect(fish).toContain("-a add");
    expect(ps).toContain("add");

    // skill ref completion
    expect(bash).toMatch(/add\)[\s\S]*?_skillkit_list_skills/);
    expect(zsh).toMatch(/add\)[\s\S]*?_skillkit_complete_all_refs/);
    expect(fish).toContain("__fish_seen_subcommand_from add");
    expect(ps).toMatch(/'add'[\s\S]*?Get-SkillkitRefs/);

    // --agent option
    expect(bash).toMatch(/add\)[\s\S]*?--agent/);
    expect(zsh).toMatch(/add\)[\s\S]*?--agent/);
    expect(fish).toContain("__fish_seen_subcommand_from add; and not __fish_option_seen --agent");
    expect(ps).toMatch(/'add'[\s\S]*?--agent/);

    // --config option
    expect(bash).toMatch(/add\)[\s\S]*?--config/);
    expect(zsh).toMatch(/add\)[\s\S]*?--config/);
    expect(fish).toContain("__fish_seen_subcommand_from add; and not __fish_option_seen --config");
    expect(ps).toMatch(/'add'[\s\S]*?--config/);
  });

  it("AC18: `download`, `add`, and `show` complete local skill refs (local: prefix) in all shells", async () => {
    const { stdout: bash } = await runCompletion(["completion", "bash"]);
    const { stdout: zsh } = await runCompletion(["completion", "zsh"]);
    const { stdout: fish } = await runCompletion(["completion", "fish"]);
    const { stdout: ps } = await runCompletion(["completion", "powershell"]);

    // bash: local skill helper exists and is called for download + add + show
    expect(bash).toContain("_skillkit_list_local_skills");
    expect(bash).toMatch(/download\)[\s\S]*?_skillkit_list_local_skills/);
    expect(bash).toMatch(/add\)[\s\S]*?_skillkit_list_local_skills/);
    expect(bash).toMatch(/show\)[\s\S]*?_skillkit_list_local_skills/);

    // zsh: local ref helper and all-refs combiner exist and are used for download + add + show
    expect(zsh).toContain("_skillkit_complete_local_ref");
    expect(zsh).toContain("_skillkit_complete_all_refs");
    expect(zsh).toMatch(/download\)[\s\S]*?_skillkit_complete_all_refs/);
    expect(zsh).toMatch(/add\)[\s\S]*?_skillkit_complete_all_refs/);
    expect(zsh).toMatch(/show\)[\s\S]*?_skillkit_complete_all_refs/);

    // fish: local skills helper and all-refs combiner exist and are used for download + add + show
    expect(fish).toContain("__skillkit_local_skills");
    expect(fish).toContain("__skillkit_all_refs");
    expect(fish).toMatch(/__fish_seen_subcommand_from download[\s\S]*?__skillkit_all_refs/);
    expect(fish).toMatch(/__fish_seen_subcommand_from add[\s\S]*?__skillkit_all_refs/);
    expect(fish).toMatch(/__fish_seen_subcommand_from show[\s\S]*?__skillkit_all_refs/);

    // powershell: local skill helper exists and is called for download + add + show
    expect(ps).toContain("Get-LocalSkillkitRefs");
    expect(ps).toMatch(/'download'[\s\S]*?Get-LocalSkillkitRefs/);
    expect(ps).toMatch(/'add'[\s\S]*?Get-LocalSkillkitRefs/);
    expect(ps).toMatch(/'show'[\s\S]*?Get-LocalSkillkitRefs/);
  });

  it("unpublish command includes --force option in all shell completions", async () => {
    const [bash, zsh, fish, ps] = await Promise.all([
      runCompletion(["completion", "bash"]).then((r) => r.stdout),
      runCompletion(["completion", "zsh"]).then((r) => r.stdout),
      runCompletion(["completion", "fish"]).then((r) => r.stdout),
      runCompletion(["completion", "powershell"]).then((r) => r.stdout),
    ]);

    // bash: unpublish case with --force
    expect(bash).toMatch(/unpublish\)[\s\S]*?--force/);
    // zsh: unpublish case with --force
    expect(zsh).toMatch(/unpublish\)[\s\S]*?--force/);
    // fish: unpublish --force option
    expect(fish).toMatch(/__fish_seen_subcommand_from unpublish[\s\S]*?--force/);
    // powershell: unpublish case with --force
    expect(ps).toMatch(/'unpublish'[\s\S]*?--force/);
  });
});
