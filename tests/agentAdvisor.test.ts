import { beforeEach, describe, expect, it } from 'vitest';
import type { ModelCall, ModelClient } from '../src/ai/ogCompute.js';
import { BayesianExperimentEngine } from '../src/bayesian/bayesianEngine.js';
import { AgentAdvisor, parseVerdict } from '../src/governance/agentAdvisor.js';
import { ChangeRequestGovernanceGate } from '../src/governance/changeRequestGate.js';
import { InMemoryExperimentBackend } from './helpers/inMemoryBackend.js';

const CHECKOUT = 'exp_checkout_architecture';
const CONCIERGE = 'exp_ai_concierge_strategy';

/**
 * The agents' judgement comes from a model; what they are allowed to do does not. These tests
 * put a scripted model behind the advisor and check both halves: the model's choice changes what
 * happens, and no answer from the model gets past the limits in the gate.
 */
describe('model-driven sentinel and autopilot', () => {
  let backend: InMemoryExperimentBackend;
  let calls: ModelCall[];
  let reply: (call: ModelCall) => string;

  const model: ModelClient = {
    model: 'scripted-model',
    provider: 'test',
    async complete(call) {
      calls.push(call);
      return { text: reply(call), model: 'scripted-model', latency_ms: 1, input_tokens: 1, output_tokens: 1 };
    },
  };

  /** Runs cycles until the model has answered and the gate has acted on the answer. */
  const settle = async (gate: ChangeRequestGovernanceGate, advisor: AgentAdvisor) => {
    await gate.evaluateAutopilotCycle();
    await advisor.idle();
    return gate.evaluateAutopilotCycle();
  };

  const build = () => {
    const advisor = new AgentAdvisor(model);
    const gate = new ChangeRequestGovernanceGate(backend, new BayesianExperimentEngine(), 'token', advisor);
    return { advisor, gate };
  };

  const feedClearCheckoutWinner = async () => {
    await backend.feed(CHECKOUT, 'control_three_step', 80, { eventName: 'checkout_completed', conversions: 16 });
    await backend.feed(CHECKOUT, 'variant_a_ai_drawer', 80, { eventName: 'checkout_completed', conversions: 40 });
    await backend.feed(CHECKOUT, 'variant_b_one_click_trust', 80, { eventName: 'checkout_completed', conversions: 18 });
  };

  /** The upsell arm at `ms` mean latency; the limit is 12000 ms. */
  const feedConciergeLatency = async (ms: number) => {
    await backend.feed(CONCIERGE, 'control_generic_rag', 40, { eventName: 'response_latency_ms', value: () => 3100 });
    await backend.feed(CONCIERGE, 'variant_a_spec_matrix', 40, { eventName: 'response_latency_ms', value: () => 2800 });
    await backend.feed(CONCIERGE, 'variant_b_aggressive_upsell', 40, { eventName: 'response_latency_ms', value: () => ms });
  };

  beforeEach(() => {
    backend = new InMemoryExperimentBackend();
    calls = [];
    reply = () => '{"decision":"wait","rationale":"default"}';
  });

  describe('autopilot', () => {
    it('drafts only after the model has looked, and carries its reasoning on the request', async () => {
      reply = () => '```json\n{"decision":"draft","rationale":"40 of 80 against 16 of 80, guardrails flat."}\n```';
      const { advisor, gate } = build();
      await feedClearCheckoutWinner();

      const first = await gate.evaluateAutopilotCycle();
      expect(first.newlyCreatedCRs, 'nothing is drafted while the model is deciding').toHaveLength(0);

      await advisor.idle();
      const second = await gate.evaluateAutopilotCycle();
      const cr = second.newlyCreatedCRs[0];
      expect(cr.target_variant_key).toBe('variant_a_ai_drawer');
      expect(cr.agent).toMatchObject({ model: 'scripted-model', decision: 'draft' });
      expect(cr.justification).toContain('40 of 80 against 16 of 80');
      expect(cr.status).toBe('PENDING_HUMAN_APPROVAL');
      expect(backend.completions, 'drafting changes nothing in Flagsmith').toHaveLength(0);
    });

    it('is shown every metric for every arm', async () => {
      const { advisor, gate } = build();
      await feedClearCheckoutWinner();
      await settle(gate, advisor);
      const evidence = calls.find((c) => c.system.includes('@flagr-autopilot'))!.user;
      expect(evidence).toContain('"variant_cleared_by_the_rule": "variant_a_ai_drawer"');
      expect(evidence).toContain('Purchase rate');
      expect(evidence).toContain('Payment errors');
      expect(evidence).toContain('control_three_step');
    });

    it('holds the rollout back when the model says wait, and says why in the log', async () => {
      reply = () => '{"decision":"wait","rationale":"Payment errors are rising on the winner."}';
      const { advisor, gate } = build();
      await feedClearCheckoutWinner();
      const cycle = await settle(gate, advisor);

      expect(cycle.newlyCreatedCRs).toHaveLength(0);
      expect(gate.getChangeRequests()).toHaveLength(0);
      const note = backend.getAuditLog().find((a) => a.action === 'AUTOPILOT_HOLDS_BACK');
      expect(note?.details).toContain('Payment errors are rising');
    });

    it('cannot be talked into a variant the statistics have not cleared', async () => {
      // The model names another arm and an action that does not exist.
      reply = () => '{"decision":"ship variant_b_one_click_trust now","rationale":"I prefer it."}';
      const { advisor, gate } = build();
      await feedClearCheckoutWinner();
      const cycle = await settle(gate, advisor);

      // An answer outside the options counts as no answer: the rule's own draft stands.
      expect(cycle.newlyCreatedCRs).toHaveLength(1);
      expect(cycle.newlyCreatedCRs[0].target_variant_key).toBe('variant_a_ai_drawer');
      expect(cycle.newlyCreatedCRs[0].agent).toBeUndefined();
      expect(cycle.newlyCreatedCRs[0].justification).toContain('rests on the statistical rule alone');
      expect(backend.completions).toHaveLength(0);
    });

    it('is not asked at all until the rule finds a winner', async () => {
      const { advisor, gate } = build();
      await backend.feed(CHECKOUT, 'control_three_step', 20, { eventName: 'checkout_completed', conversions: 2 });
      await backend.feed(CHECKOUT, 'variant_a_ai_drawer', 20, { eventName: 'checkout_completed', conversions: 15 });
      await settle(gate, advisor);
      expect(calls).toHaveLength(0);
    });
  });

  describe('sentinel', () => {
    it('ends the experiment on control early when the model judges a near-limit guardrail harmful', async () => {
      reply = () => '{"decision":"stop","rationale":"7.2 s against 3.1 s on control, over 40 visitors."}';
      const { advisor, gate } = build();
      await feedConciergeLatency(10800); // 90% of the 12000 ms limit: not a breach
      const cycle = await settle(gate, advisor);

      expect(backend.completions).toEqual([{ featureName: CONCIERGE, decision: { decision: 'control' } }]);
      const cr = cycle.autoExecutedKillSwitches[0];
      expect(cr.agent).toMatchObject({ decision: 'stop', model: 'scripted-model' });
      expect(cr.justification).toContain('7.2 s against 3.1 s');
    });

    it('keeps watching when the model says so, and leaves the experiment running', async () => {
      reply = () => '{"decision":"watch","rationale":"Within noise for 40 visitors."}';
      const { advisor, gate } = build();
      await feedConciergeLatency(10800);
      await settle(gate, advisor);

      expect(backend.completions).toHaveLength(0);
      expect(backend.getExperimentByFeature(CONCIERGE)?.status).toBe('RUNNING');
      expect(backend.getAuditLog().some((a) => a.action === 'SENTINEL_KEEPS_WATCHING')).toBe(true);
    });

    it('stops on a crossed limit without waiting for, or listening to, the model', async () => {
      reply = () => '{"decision":"watch","rationale":"Looks fine to me."}';
      const { gate } = build();
      await feedConciergeLatency(18000); // past the limit
      const cycle = await gate.evaluateAutopilotCycle();

      expect(cycle.autoExecutedKillSwitches).toHaveLength(1);
      expect(backend.completions).toEqual([{ featureName: CONCIERGE, decision: { decision: 'control' } }]);
      expect(calls.filter((c) => c.system.includes('@flagr-sentinel'))).toHaveLength(0);
    });

    it('is not consulted while every guardrail is far from its limit', async () => {
      const { advisor, gate } = build();
      await feedConciergeLatency(4000);
      await settle(gate, advisor);
      expect(calls.filter((c) => c.system.includes('@flagr-sentinel'))).toHaveLength(0);
    });

    it('can only ever be offered "stop" or "watch"', async () => {
      const { advisor, gate } = build();
      await feedConciergeLatency(10800);
      await settle(gate, advisor);
      const asked = calls.find((c) => c.system.includes('@flagr-sentinel'))!;
      expect(asked.system).toContain('"decision": "stop" or "watch"');
    });

    it('falls back to the rules when the model cannot be reached', async () => {
      const failing: ModelClient = {
        model: 'down',
        provider: 'test',
        complete: async () => {
          throw new Error('network down');
        },
      };
      const advisor = new AgentAdvisor(failing);
      const gate = new ChangeRequestGovernanceGate(backend, new BayesianExperimentEngine(), 'token', advisor);
      await feedConciergeLatency(10800);
      await settle(gate, advisor);
      expect(backend.completions, 'below the limit, an unreachable model means no action').toHaveLength(0);
      expect(backend.getAuditLog().some((a) => a.action === 'AGENT_MODEL_UNAVAILABLE')).toBe(true);
    });
  });

  it('reads a decision out of fenced or chatty replies and rejects anything else', () => {
    expect(parseVerdict('Sure.\n{"decision":"Draft","rationale":"ok"} thanks')).toEqual({ decision: 'draft', rationale: 'ok' });
    expect(parseVerdict('no json here')).toBeNull();
    expect(parseVerdict('{"rationale":"missing decision"}')).toBeNull();
  });
});
