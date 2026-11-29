import { ModelClient } from '../ai/ogCompute.js';

/**
 * The judgement of Flagr's two agents, made by a real model.
 *
 * The model never acts. It is shown the evidence and asked to choose between the options the
 * rules in `changeRequestGate.ts` currently allow; the gate then does what was chosen, or
 * nothing. So the model can hold a rollout back or stop a variant early, but it cannot widen its
 * own authority: the rules decide which options exist at all.
 *
 * Calls run in the background. A decision is made once per evidence fingerprint and reused until
 * the evidence moves, so a page request never waits for a model.
 */

export type AgentRole = 'sentinel' | 'autopilot';

export interface AgentVerdict {
  role: AgentRole;
  /** One of the options offered, or null when the model failed or answered outside them. */
  decision: string | null;
  rationale: string;
  model: string;
  provider: string;
  latency_ms: number;
  decided_at: string;
  error: string | null;
}

const ROLE_PROMPT: Record<AgentRole, string> = {
  sentinel:
    'You are @flagr-sentinel, the guardrail agent of an A/B testing system built on Flagsmith. ' +
    'You protect users from a harmful variant. Your only power is to end the experiment on control, ' +
    'which sends every user back to the known-good version; you can never roll a variant out. ' +
    'A guardrail metric on one variant is close to its limit but has not crossed it. Decide whether the evidence already ' +
    'shows real harm to users ("stop") or whether it is still compatible with noise and should be watched ("watch"). ' +
    'Stopping a healthy experiment wastes it; leaving a harmful one running hurts users.',
  autopilot:
    'You are @flagr-autopilot, the rollout agent of an A/B testing system built on Flagsmith. ' +
    'You cannot change what users are served. You can only draft a change request that a human must approve, ' +
    'and that human is also checked against Flagsmith\'s own results. The statistical rule says one variant is ahead on the primary metric. ' +
    'Decide whether the full picture supports asking a human now ("draft") or whether something in the evidence means it is too early ("wait"): ' +
    'for example a guardrail trending the wrong way, a sample that is still small, or arms of very unequal size.',
};

export class AgentAdvisor {
  private readonly verdicts = new Map<string, AgentVerdict>();
  private readonly inFlight = new Set<string>();
  private history: AgentVerdict[] = [];

  constructor(
    private readonly model: ModelClient,
    /** Called when a background decision arrives, so the gate can act on it. */
    private onVerdict: () => void = () => undefined,
    private readonly timeoutMs = 45_000
  ) {}

  public setOnVerdict(fn: () => void): void {
    this.onVerdict = fn;
  }

  public describe(): { provider: string; model: string } {
    return { provider: this.model.provider, model: this.model.model };
  }

  public recent(): AgentVerdict[] {
    return this.history.slice(0, 20);
  }

  /** Past decisions saved by an earlier run, shown again; they are not reused as answers. */
  public restoreHistory(saved: AgentVerdict[]): void {
    if (Array.isArray(saved) && this.history.length === 0) this.history = saved.slice(0, 50);
  }

  /**
   * Returns the decision for this question and evidence if one has been made. Otherwise starts
   * asking the model and returns null; the caller does nothing this cycle and is called again
   * when the answer arrives.
   */
  public consult(
    role: AgentRole,
    key: string,
    fingerprint: string,
    options: readonly string[],
    evidence: unknown
  ): AgentVerdict | null {
    const id = `${role}:${key}:${fingerprint}`;
    const known = this.verdicts.get(id);
    if (known) return known;
    if (this.inFlight.has(id)) return null;
    this.inFlight.add(id);
    void this.ask(role, options, evidence)
      .then((verdict) => {
        this.verdicts.set(id, verdict);
        this.history.unshift(verdict);
        this.history = this.history.slice(0, 50);
      })
      .finally(() => {
        this.inFlight.delete(id);
        this.onVerdict();
      });
    return null;
  }

  /** Resolves when no decision is being made. For tests and orderly shutdown. */
  public async idle(): Promise<void> {
    while (this.inFlight.size > 0) await new Promise((resolve) => setTimeout(resolve, 5));
  }

  private async ask(role: AgentRole, options: readonly string[], evidence: unknown): Promise<AgentVerdict> {
    const base = {
      role,
      model: this.model.model,
      provider: this.model.provider,
      decided_at: new Date().toISOString(),
    };
    try {
      const reply = await this.model.complete({
        system:
          `${ROLE_PROMPT[role]}\n\nReply with one JSON object and nothing else: ` +
          `{"decision": ${options.map((o) => `"${o}"`).join(' or ')}, "rationale": "<two sentences at most, citing the numbers you relied on>"}`,
        user: `Evidence:\n${JSON.stringify(evidence, null, 1)}`,
        // Room for the model's own reasoning before the JSON; a tight limit truncates the answer.
        maxTokens: 3000,
        timeoutMs: this.timeoutMs,
      });
      const parsed = parseVerdict(reply.text);
      const decision = parsed && options.includes(parsed.decision) ? parsed.decision : null;
      return {
        ...base,
        model: reply.model,
        decision,
        rationale: decision ? parsed!.rationale : '',
        latency_ms: reply.latency_ms,
        error: decision ? null : `The model did not choose one of: ${options.join(', ')}.`,
      };
    } catch (err) {
      return {
        ...base,
        decision: null,
        rationale: '',
        latency_ms: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

/** Pulls `{"decision", "rationale"}` out of a reply that may be wrapped in a code fence or prose. */
export function parseVerdict(text: string): { decision: string; rationale: string } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1)) as { decision?: unknown; rationale?: unknown };
    if (typeof obj.decision !== 'string') return null;
    return {
      decision: obj.decision.trim().toLowerCase(),
      rationale: typeof obj.rationale === 'string' ? obj.rationale.trim().slice(0, 600) : '',
    };
  } catch {
    return null;
  }
}
