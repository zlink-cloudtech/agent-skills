import { Option, type Command } from "commander";

/** Output format selected with the global `--output-format` option. */
export type OutputFormat = "text" | "json";

const OUTPUT_FORMATS: readonly OutputFormat[] = ["text", "json"];

/**
 * Register the global `--output-format <format>` option on a command.
 *
 * The option is attached to the root program and to every leaf command so both
 * positions work: `skillkit --output-format json list` and
 * `skillkit list --output-format json`.
 */
export function addOutputFormatOption(command: Command): Command {
  command.addOption(
    new Option("--output-format <format>", 'output format: "text" (default) or "json"').choices([
      ...OUTPUT_FORMATS,
    ]),
  );
  return command;
}

/**
 * Resolve the effective output format by walking up the command chain.
 * The nearest command that explicitly received the option wins, so a flag
 * placed before or after the subcommand name both work.
 */
export function resolveOutputFormat(command: Command): OutputFormat {
  let current: Command | null = command;
  while (current) {
    const opts = current.opts() as { outputFormat?: string };
    if (Object.prototype.hasOwnProperty.call(opts, "outputFormat")) {
      return opts.outputFormat === "json" ? "json" : "text";
    }
    current = current.parent ?? null;
  }
  return "text";
}

/** Options for {@link Output.fail}. */
export interface OutputFailureOptions {
  /** Stable machine-readable error code included in JSON output. */
  code?: string;
  /** Partial result data included alongside the error in JSON output. */
  data?: unknown;
}

/**
 * Writes command output in the selected format.
 *
 * In text mode every helper behaves like the previous per-command output code.
 * In JSON mode:
 *   - progress/notice lines move to stderr so stdout carries exactly one JSON document;
 *   - {@link emit} writes the success document;
 *   - {@link fail} writes the error document and sets a non-zero exit code.
 */
export class Output {
  readonly format: OutputFormat;
  private readonly commandName: string;

  constructor(command: Command, commandName: string) {
    this.format = resolveOutputFormat(command);
    this.commandName = commandName;
  }

  /** True when JSON output was requested. */
  get isJson(): boolean {
    return this.format === "json";
  }

  /** Human-readable command output: stdout normally, stderr in JSON mode. */
  info(text: string): void {
    if (this.isJson) {
      process.stderr.write(text);
    } else {
      process.stdout.write(text);
    }
  }

  /** Diagnostics and warnings. Always written to stderr. */
  warn(text: string): void {
    process.stderr.write(text);
  }

  /** Write the success document. No-op in text mode. */
  emit(data: unknown): void {
    if (!this.isJson) return;
    process.stdout.write(
      JSON.stringify({ success: true, command: this.commandName, data }, null, 2) + "\n",
    );
  }

  /**
   * Report a command failure: the message goes to stderr in text mode, or into a
   * JSON error document on stdout in JSON mode. Always sets a non-zero exit code.
   */
  fail(message: string, options: OutputFailureOptions = {}): void {
    if (this.isJson) {
      const error: { message: string; code?: string } = {
        message: message.replace(/^Error:\s*/, "").trimEnd(),
      };
      if (options.code) error.code = options.code;
      const payload: Record<string, unknown> = {
        success: false,
        command: this.commandName,
        error,
      };
      if (options.data !== undefined) payload.data = options.data;
      process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
    } else {
      process.stderr.write(message.endsWith("\n") ? message : message + "\n");
    }
    process.exitCode = 1;
  }
}

/** Mask a secret value so it can never leak through structured output. */
export function maskSecret(value: unknown): unknown {
  if (typeof value === "string" && value.length > 0) return "<redacted>";
  return value;
}
