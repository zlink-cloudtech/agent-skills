import { describe, it, expect } from "vitest";
import {
  createSession,
  transitionTo,
  type InteractiveDownloadSession,
} from "../../cli/src/lib/interactive-session.js";

/**
 * Phase 2 — Foundation tests for InteractiveDownloadSession state machine
 * T003: All valid state transitions and invalid transition guards.
 */
describe("InteractiveDownloadSession state machine", () => {
  describe("createSession()", () => {
    it("creates a session with initial step agent-select and empty selections", () => {
      const session = createSession();
      expect(session.sessionId).toBeTruthy();
      expect(session.step).toBe("agent-select");
      expect(session.selectedSkillRefs).toEqual([]);
      expect(session.catalogLoadedAt).toBe("");
    });

    it("creates a session with preselected agent when provided", () => {
      const session = createSession({ agent: "claude" });
      expect(session.agent).toBe("claude");
      expect(session.step).toBe("skill-select"); // skips agent-select if already set
    });

    it("creates a session without agent when not provided", () => {
      const session = createSession();
      expect(session.agent).toBeUndefined();
    });
  });

  describe("transitionTo() — valid transitions", () => {
    it("transitions agent-select → skill-select", () => {
      const session = createSession();
      const next = transitionTo(session, "skill-select");
      expect(next.step).toBe("skill-select");
    });

    it("transitions skill-select → review", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "skill-select",
        agent: "copilot",
      };
      const next = transitionTo(session, "review");
      expect(next.step).toBe("review");
    });

    it("transitions review → confirm", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "review",
        agent: "copilot",
      };
      const next = transitionTo(session, "confirm");
      expect(next.step).toBe("confirm");
    });

    it("transitions confirm → installing", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "confirm",
        agent: "copilot",
      };
      const next = transitionTo(session, "installing");
      expect(next.step).toBe("installing");
    });

    it("transitions confirm → cancelled", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "confirm",
        agent: "copilot",
      };
      const next = transitionTo(session, "cancelled");
      expect(next.step).toBe("cancelled");
    });

    it("transitions installing → completed", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "installing",
        agent: "copilot",
      };
      const next = transitionTo(session, "completed");
      expect(next.step).toBe("completed");
    });

    it("transitions installing → failed", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "installing",
        agent: "copilot",
      };
      const next = transitionTo(session, "failed");
      expect(next.step).toBe("failed");
    });
  });

  describe("transitionTo() — invalid transitions", () => {
    it("throws when transitioning from agent-select to confirm (skip not allowed)", () => {
      const session = createSession();
      expect(() => transitionTo(session, "confirm")).toThrow();
    });

    it("throws when transitioning from agent-select to installing (skip not allowed)", () => {
      const session = createSession();
      expect(() => transitionTo(session, "installing")).toThrow();
    });

    it("throws when transitioning from completed to any step", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "completed",
        agent: "copilot",
      };
      expect(() => transitionTo(session, "review")).toThrow();
    });

    it("throws when transitioning from cancelled to any step", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "cancelled",
        agent: "copilot",
      };
      expect(() => transitionTo(session, "confirm")).toThrow();
    });

    it("throws when transitioning from failed to any step (no retry)", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "failed",
        agent: "copilot",
      };
      expect(() => transitionTo(session, "completed")).toThrow();
    });

    it("throws when transitioning from review backward to skill-select", () => {
      const session: InteractiveDownloadSession = {
        ...createSession(),
        step: "review",
        agent: "copilot",
      };
      expect(() => transitionTo(session, "skill-select")).toThrow();
    });
  });

  describe("session immutability", () => {
    it("returns a new session object without mutating the original", () => {
      const session = createSession();
      const next = transitionTo(session, "skill-select");
      expect(session.step).toBe("agent-select"); // original unchanged
      expect(next.step).toBe("skill-select");
      expect(next).not.toBe(session);
    });
  });
});
