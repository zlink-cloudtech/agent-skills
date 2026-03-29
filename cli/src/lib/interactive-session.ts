import { randomUUID } from "node:crypto";
import type { AgentName } from "./agent-paths.js";

/** All valid steps in the interactive download flow */
export type SessionStep =
  | "agent-select"
  | "install-type-select"
  | "skill-select"
  | "review"
  | "confirm"
  | "installing"
  | "completed"
  | "cancelled"
  | "failed";

/** Represents one terminal-driven run of interactive `skillkit download` mode */
export interface InteractiveDownloadSession {
  sessionId: string;
  agent?: AgentName;
  /** true = global (home dir), false = project-local; undefined when --output overrides path */
  global?: boolean;
  step: SessionStep;
  selectedSkillRefs: string[];
  /** ISO 8601 timestamp set after successful catalog fetch; empty string until then */
  catalogLoadedAt: string;
}

/** Allowed forward transitions */
const VALID_TRANSITIONS: Record<SessionStep, SessionStep[]> = {
  "agent-select": ["install-type-select"],
  "install-type-select": ["skill-select"],
  "skill-select": ["review"],
  review: ["confirm"],
  confirm: ["installing", "cancelled"],
  installing: ["completed", "failed"],
  completed: [],
  cancelled: [],
  failed: [],
};

export interface CreateSessionOptions {
  /** Pre-selected agent — skips agent-select step */
  agent?: AgentName;
  /** Pre-resolved global flag (true/false) — skips install-type-select step */
  global?: boolean;
  /** Explicit output path — also skips install-type-select step (output overrides both agent and global) */
  output?: string;
}

/**
 * Factory: create a new InteractiveDownloadSession.
 * Initial step is determined by which parameters are already resolved:
 * - Both agent and install type (global flag or --output) known → "skill-select"
 * - Only agent known → "install-type-select" (install scope still needs selection)
 * - Neither known → "agent-select"
 */
export function createSession(opts?: CreateSessionOptions): InteractiveDownloadSession {
  const hasAgent = !!opts?.agent;
  const hasInstallType = opts?.global !== undefined || !!opts?.output;

  let step: SessionStep;
  if (hasAgent && hasInstallType) {
    step = "skill-select";
  } else if (hasAgent) {
    step = "install-type-select";
  } else {
    step = "agent-select";
  }

  return {
    sessionId: randomUUID(),
    agent: opts?.agent,
    global: opts?.global,
    step,
    selectedSkillRefs: [],
    catalogLoadedAt: "",
  };
}

/**
 * Pure state-transition helper. Returns a new session with the updated step.
 * Throws if the transition is not valid from the current step.
 */
export function transitionTo(
  session: InteractiveDownloadSession,
  nextStep: SessionStep,
): InteractiveDownloadSession {
  const allowed = VALID_TRANSITIONS[session.step];
  if (!allowed.includes(nextStep)) {
    throw new Error(
      `Invalid transition: "${session.step}" → "${nextStep}". ` +
        `Allowed from "${session.step}": [${allowed.join(", ") || "none"}]`,
    );
  }
  return { ...session, step: nextStep };
}
