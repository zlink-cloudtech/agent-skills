/**
 * Upstream adapters entry point. Importing this module registers the built-in adapters.
 * To add an adapter, implement `UpstreamAdapter` in its own module, call
 * `registerUpstreamAdapter(type, factory)` there, and import it below.
 */
import "./github.js";
import "./npm.js";

export * from "./adapter.js";
