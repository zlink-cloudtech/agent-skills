import figlet from "figlet";
import chalk from "chalk";

/**
 * Render an ASCII art header using figlet.
 * Returns a multi-line string: ASCII art name followed by a version line.
 *
 * @param name    Product or brand name to render as ASCII art
 * @param version CLI package version string (e.g. "0.1.8")
 */
export function renderHeader(name: string, version: string): string {
  const ascii = figlet.textSync(name, {
    font: "Standard",
    horizontalLayout: "default",
    verticalLayout: "default",
  });
  const versionLine = chalk.dim(`v${version}`);
  return `${chalk.cyan(ascii)}\n${versionLine}\n`;
}
