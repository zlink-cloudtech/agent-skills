#!/usr/bin/env node
// Entry point — must remain CJS-compatible shebang wrapper.
// Delegates to the compiled ESM index.
import("../dist/index.js");
