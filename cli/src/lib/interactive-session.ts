import { randomUUID } from "node:crypto";
import type { AgentName } from "./agent-paths.js";

/** All valid steps in the interactive download flow */
export type SessionStep =
  | "agent-select"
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
  step: SessionStep;
  selectedSkillRefs: string[];
  /** ISO 8601 timestamp set after successful catalog fetch; empty string until then */
  catalogLoadedAt: string;
}

/** Allowed forward transitions */
const VALID_TRANSITIONS: Record<SessionStep, SessionStep[]> = {
  "agent-select": ["skill-select"],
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
}

/**
 * Factory: create a new InteractiveDownloadSession.
 * When an agent is pre-provided (e.g. from --agent flag), the initial step
 * advances to skill-select since agent selection is already resolved.
 */
export function createSession(opts?: CreateSessionOptions): InteractiveDownloadSession {
  const hasAgent = !!opts?.agent;
  return {
    sessionId: randomUUID(),
    agent: opts?.agent,
    step: hasAgent ? "skill-select" : "agent-select",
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
