import { Command } from "commander";
import { registerConfig } from "./commands/config.js";

const program = new Command();

program.name("{{BIN_NAME}}").description("{{NAME}} CLI").version("0.1.0");

registerConfig(program);

program.parseAsync(process.argv);
