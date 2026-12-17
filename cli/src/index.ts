import { Command } from "commander";
import { registerDownload } from "./commands/download.js";
import { registerPublish } from "./commands/publish.js";
import { registerList } from "./commands/list.js";
import { registerShow } from "./commands/show.js";
import { registerInit } from "./commands/init.js";
import { registerConfig } from "./commands/config.js";
import { registerSync } from "./commands/sync.js";
import { registerInstalled } from "./commands/installed.js";
import { registerAdd } from "./commands/add.js";
import { registerUnpublish } from "./commands/unpublish.js";
import { registerCompletion } from "./commands/completion.js";
import { registerPack } from "./commands/pack.js";
import { registerUpdate } from "./commands/update.js";
import { addOutputFormatOption } from "./lib/output.js";
import { checkForUpdates } from "./lib/update-notifier.js";
import { checkForSkillUpdates } from "./lib/skill-update-checker.js";

// Ensure built-in update-checker plugins are registered at startup.
import "./lib/update-checker-plugin.js";
import "./lib/update-checker-npm-registry.js";

const program = new Command();

program.name("skillkit").description("Agent skills package manager").version("1.10.0");

// Global option: accepted before the subcommand (skillkit --output-format json list)
// and, because every command registers it too, after it (skillkit list --output-format json).
addOutputFormatOption(program);

registerDownload(program);
registerPublish(program);
registerPack(program);
registerList(program);
registerShow(program);
registerInit(program);
registerConfig(program);
registerSync(program);
registerInstalled(program);
registerAdd(program);
registerUnpublish(program);
registerUpdate(program);
registerCompletion(program);

program.parseAsync(process.argv).then(() => {
  // Skip update check when the user is managing config — avoids a noticeable
  // delay on fast commands like `config set-release-token`.
  const subcommand = process.argv[2];
  if (subcommand === "config") return;
  return Promise.all([checkForUpdates(), checkForSkillUpdates()]);
});
