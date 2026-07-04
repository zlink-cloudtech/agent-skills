import { Command } from "commander";
import { registerDownload } from "./commands/download.js";
import { registerUpload } from "./commands/upload.js";
import { registerList } from "./commands/list.js";
import { registerShow } from "./commands/show.js";
import { registerInit } from "./commands/init.js";
import { registerConfig } from "./commands/config.js";
import { registerSync } from "./commands/sync.js";
import { registerInstalled } from "./commands/installed.js";
import { registerAdd } from "./commands/add.js";
import { registerDelete } from "./commands/delete.js";
import { registerCompletion } from "./commands/completion.js";
import { registerPack } from "./commands/pack.js";
import { checkForUpdates } from "./lib/update-notifier.js";
import { checkForSkillUpdates } from "./lib/skill-update-checker.js";

// Ensure built-in update-checker plugins are registered at startup.
import "./lib/update-checker-plugin.js";
import "./lib/update-checker-npm-registry.js";

const program = new Command();

program.name("skillkit").description("Agent skills package manager").version("1.0.25-dev-5688f2db");

registerDownload(program);
registerUpload(program);
registerPack(program);
registerList(program);
registerShow(program);
registerInit(program);
registerConfig(program);
registerSync(program);
registerInstalled(program);
registerAdd(program);
registerDelete(program);
registerCompletion(program);

program.parseAsync(process.argv).then(() => {
  // Skip update check when the user is managing config — avoids a noticeable
  // delay on fast commands like `config set-release-token`.
  const subcommand = process.argv[2];
  if (subcommand === "config") return;
  return Promise.all([checkForUpdates(), checkForSkillUpdates()]);
});
