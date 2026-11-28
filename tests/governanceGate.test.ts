import { beforeEach, describe, expect, it } from 'vitest';
import { BayesianExperimentEngine } from '../src/bayesian/bayesianEngine.js';
import { ChangeRequestGovernanceGate } from '../src/governance/changeRequestGate.js';
import { InMemoryExperimentBackend, officialResults } from './helpers/inMemoryBackend.js';

const TOKEN = 'operator-token-for-tests';
const CHECKOUT = 'exp_checkout_architecture';
const CONCIERGE = 'exp_ai_concierge_strategy';

describe('approval gate, autopilot and sentinel', () => {
  let backend: InMemoryExperimentBackend;
  let gate: ChangeRequestGovernanceGate;

  /** 80 identities per arm, with variant A converting far better than control. */
  const feedClearCheckoutWinner = async () => {
    await backend.feed(CHECKOUT, 'control_three_step', 80, { eventName: 'checkout_completed', conversions: 16 });
    await backend.feed(CHECKOUT, 'variant_a_ai_drawer', 80, { eventName: 'checkout_completed', conversions: 40 });
    await backend.feed(CHECKOUT, 'variant_b_one_click_trust', 80, { eventName: 'checkout_completed', conversions: 18 });
  };

  const draftCheckoutRollout = async () => {
    await feedClearCheckoutWinner();
    const cycle = await gate.evaluateAutopilotCycle();
    const cr = cycle.newlyCreatedCRs.find((c) => c.feature_name === CHECKOUT);
    expect(cr, 'the autopilot should have drafted a checkout rollout').toBeDefined();
    return cr!;
  };

  const confirmInFlagsmith = (chance: number | null, opts = {}) =>
    backend.setOfficialResults(
      CHECKOUT,
      officialResults(backend.getExperimentByFeature(CHECKOUT)!, 'variant_a_ai_drawer', chance, opts)
    );

  beforeEach(() => {
    backend = new InMemoryExperimentBackend();
    gate = new ChangeRequestGovernanceGate(backend, new BayesianExperimentEngine(), TOKEN);
  });

  describe('autopilot', () => {
    it('drafts a rollout, with the exact Flagsmith CLI command, when the live read finds a winner', async () => {
      const cr = await draftCheckoutRollout();
      expect(cr.status).toBe('PENDING_HUMAN_APPROVAL');
      expect(cr.proposed_by).toBe('@flagr-autopilot');
      expect(cr.target_variant_key).toBe('variant_a_ai_drawer');
      expect(cr.cli_command).toContain('flagsmith api api/v1/environments/');
      expect(cr.cli_command).toContain('/complete/ --input -');
      expect(cr.cli_command).toContain('"rollout_decision":"variant"');
      expect(cr.proposed_weights).toEqual({
        control_three_step: 0,
        variant_a_ai_drawer: 100,
        variant_b_one_click_trust: 0,
      });
      // Drafting changes nothing in Flagsmith.
      expect(backend.completions).toHaveLength(0);
    });

    it('does not draft before every arm has the minimum sample', async () => {
      await backend.feed(CHECKOUT, 'control_three_step', 20, { eventName: 'checkout_completed', conversions: 2 });
      await backend.feed(CHECKOUT, 'variant_a_ai_drawer', 20, { eventName: 'checkout_completed', conversions: 15 });
      const cycle = await gate.evaluateAutopilotCycle();
      expect(cycle.newlyCreatedCRs).toHaveLength(0);
    });

    it('drafts once per experiment, however many cycles run', async () => {
      await draftCheckoutRollout();
      const second = await gate.evaluateAutopilotCycle();
      expect(second.newlyCreatedCRs).toHaveLength(0);
      expect(gate.getChangeRequests().filter((c) => c.feature_name === CHECKOUT)).toHaveLength(1);
    });

    it('spends a Flagsmith results refresh when a draft is not yet confirmed', async () => {
      backend.resultsAfterRecompute.set(
        CHECKOUT,
        officialResults(backend.getExperimentByFeature(CHECKOUT)!, 'variant_a_ai_drawer', 98.2)
      );
      const cr = await draftCheckoutRollout();
      expect(backend.recomputeRequests).toContain(CHECKOUT);
      expect(cr.flagsmith_confirmation?.status).toBe('CONFIRMED');
      expect(cr.flagsmith_confirmation?.chance_to_win_pct).toBe(98.2);
    });

    it('leaves Flagsmith alone while its five-minute refresh window is closed', async () => {
      confirmInFlagsmith(80, { nextRefreshAllowedAt: new Date(Date.now() + 240_000).toISOString() });
      const cr = await draftCheckoutRollout();
      expect(backend.recomputeRequests).toHaveLength(0);
      expect(cr.flagsmith_confirmation?.status).toBe('NOT_CONFIRMED');
    });
  });

  describe('approval', () => {
    it('refuses every known agent identity, even one holding the operator token', async () => {
      const cr = await draftCheckoutRollout();
      confirmInFlagsmith(99);
      for (const handle of ['@flagr-autopilot', '@flagr-sentinel', 'claude-code', '@codex-agent', '@ai-agent-7']) {
        const decision = await gate.approveChangeRequest(cr.id, handle, 'HUMAN_OPERATOR', TOKEN);
        expect(decision.code, handle).toBe('REJECTED_AGENT_SELF_APPROVAL');
        expect(decision.allowed).toBe(false);
      }
      const declared = await gate.approveChangeRequest(cr.id, '@totally-a-person', 'AI_AGENT', TOKEN);
      expect(declared.code).toBe('REJECTED_AGENT_SELF_APPROVAL');
      expect(backend.completions).toHaveLength(0);
    });

    it('refuses a self-declared human without the operator token', async () => {
      const cr = await draftCheckoutRollout();
      confirmInFlagsmith(99);
      const missing = await gate.approveChangeRequest(cr.id, '@operator', 'HUMAN_OPERATOR');
      const wrong = await gate.approveChangeRequest(cr.id, '@operator', 'HUMAN_OPERATOR', 'guess');
      expect(missing.code).toBe('REJECTED_OPERATOR_TOKEN');
      expect(wrong.code).toBe('REJECTED_OPERATOR_TOKEN');
      expect(backend.completions).toHaveLength(0);
    });

    it('refuses a valid operator while Flagsmith has no results', async () => {
      const cr = await draftCheckoutRollout();
      const decision = await gate.approveChangeRequest(cr.id, '@operator', 'HUMAN_OPERATOR', TOKEN);
      expect(decision.code).toBe('REJECTED_AWAITING_FLAGSMITH_CONFIRMATION');
      expect(decision.changeRequest?.flagsmith_confirmation?.status).toBe('AWAITING_RESULTS');
      expect(backend.completions).toHaveLength(0);
    });

    it('refuses a valid operator when Flagsmith disagrees with the live read', async () => {
      const cr = await draftCheckoutRollout();
      // The live read says "winner"; Flagsmith's own figure is below the 95% bar.
      confirmInFlagsmith(91.4, { nextRefreshAllowedAt: new Date(Date.now() + 240_000).toISOString() });
      const decision = await gate.approveChangeRequest(cr.id, '@operator', 'HUMAN_OPERATOR', TOKEN);
      expect(decision.code).toBe('REJECTED_AWAITING_FLAGSMITH_CONFIRMATION');
      expect(decision.message).toContain('91.4%');
      expect(backend.completions).toHaveLength(0);
    });

    it('refuses when Flagsmith is still collecting data for the arm', async () => {
      const cr = await draftCheckoutRollout();
      confirmInFlagsmith(null, { nextRefreshAllowedAt: new Date(Date.now() + 240_000).toISOString() });
      const decision = await gate.approveChangeRequest(cr.id, '@operator', 'HUMAN_OPERATOR', TOKEN);
      expect(decision.code).toBe('REJECTED_AWAITING_FLAGSMITH_CONFIRMATION');
      expect(decision.message).toContain('collecting data');
    });

    it('refuses when Flagsmith reports a sample ratio mismatch', async () => {
      const cr = await draftCheckoutRollout();
      confirmInFlagsmith(99.9, { srmPValue: 0.0002, nextRefreshAllowedAt: new Date(Date.now() + 240_000).toISOString() });
      const decision = await gate.approveChangeRequest(cr.id, '@operator', 'HUMAN_OPERATOR', TOKEN);
      expect(decision.code).toBe('REJECTED_AWAITING_FLAGSMITH_CONFIRMATION');
      expect(decision.message).toContain('sample ratio mismatch');
    });

    it('rolls the winner out through the Flagsmith CLI when operator and Flagsmith both agree', async () => {
      const cr = await draftCheckoutRollout();
      confirmInFlagsmith(98.6);
      const decision = await gate.approveChangeRequest(cr.id, '@operator', 'HUMAN_OPERATOR', TOKEN);

      expect(decision.code).toBe('APPROVED_AND_APPLIED');
      expect(backend.completions).toEqual([
        { featureName: CHECKOUT, decision: { decision: 'variant', variantKey: 'variant_a_ai_drawer' } },
      ]);
      expect(decision.changeRequest?.execution?.exit_code).toBe(0);
      expect(backend.getExperimentByFeature(CHECKOUT)?.status).toBe('PROMOTED_WINNER');

      const again = await gate.approveChangeRequest(cr.id, '@operator', 'HUMAN_OPERATOR', TOKEN);
      expect(again.code).toBe('CR_NOT_PENDING');
      expect(backend.completions).toHaveLength(1);
    });

    it('reports a failed CLI call instead of claiming the rollout happened', async () => {
      const cr = await draftCheckoutRollout();
      confirmInFlagsmith(98.6);
      backend.completeExitCode = 1;
      const decision = await gate.approveChangeRequest(cr.id, '@operator', 'HUMAN_OPERATOR', TOKEN);
      expect(decision.allowed).toBe(false);
      expect(decision.code).toBe('EXECUTION_FAILED');
      expect(decision.changeRequest?.status).toBe('EXECUTION_FAILED');
      expect(backend.getExperimentByFeature(CHECKOUT)?.status).toBe('RUNNING');
    });

    it('answers CR_NOT_FOUND for an unknown change request', async () => {
      const decision = await gate.approveChangeRequest('CR-0000', '@operator', 'HUMAN_OPERATOR', TOKEN);
      expect(decision.code).toBe('CR_NOT_FOUND');
    });
  });

  describe('sentinel', () => {
    const feedLatencyBreach = async () => {
      await backend.feed(CONCIERGE, 'control_generic_rag', 40, { eventName: 'response_latency_ms', value: () => 3100 });
      await backend.feed(CONCIERGE, 'variant_a_spec_matrix', 40, { eventName: 'response_latency_ms', value: () => 2800 });
      await backend.feed(CONCIERGE, 'variant_b_aggressive_upsell', 40, {
        eventName: 'response_latency_ms',
        value: (i) => 12000 + i,
      });
    };

    it('ends the experiment on control, alone, when a variant breaches a guardrail', async () => {
      await feedLatencyBreach();
      const cycle = await gate.evaluateAutopilotCycle();

      expect(backend.completions).toEqual([{ featureName: CONCIERGE, decision: { decision: 'control' } }]);
      const stop = cycle.autoExecutedKillSwitches[0];
      expect(stop.status).toBe('AUTO_EXECUTED_GUARDRAIL');
      expect(stop.proposed_by).toBe('@flagr-sentinel');
      expect(stop.cli_command).toContain('"rollout_decision":"control"');
      expect(stop.proposed_weights.control_generic_rag).toBe(100);
      expect(backend.getExperimentByFeature(CONCIERGE)?.status).toBe('GUARDRAIL_HALTED');
    });

    it('can only ever choose control: no code path lets it roll out a variant', async () => {
      await feedLatencyBreach();
      await gate.evaluateAutopilotCycle();
      await gate.evaluateAutopilotCycle();
      expect(backend.completions.every((c) => c.decision.decision === 'control')).toBe(true);
      expect(backend.completions).toHaveLength(1);
    });

    it('does not act on a handful of sessions', async () => {
      await backend.feed(CONCIERGE, 'variant_b_aggressive_upsell', 5, {
        eventName: 'response_latency_ms',
        value: () => 20000,
      });
      await gate.evaluateAutopilotCycle();
      expect(backend.completions).toHaveLength(0);
    });

    it('reports but does not act when flagr_sentinel_armed is off in Flagsmith', async () => {
      backend.sentinelArmed = false;
      await feedLatencyBreach();
      const cycle = await gate.evaluateAutopilotCycle();

      expect(backend.completions).toHaveLength(0);
      expect(cycle.autoExecutedKillSwitches).toHaveLength(0);
      expect(backend.getAuditLog()[0].action).toBe('GUARDRAIL_BREACH_SENTINEL_DISARMED');
      expect(backend.getExperimentByFeature(CONCIERGE)?.status).toBe('RUNNING');
    });

    it('withdraws a pending rollout on the experiment it stops', async () => {
      await backend.feed(CONCIERGE, 'control_generic_rag', 80, { eventName: 'concierge_assisted_conversion', conversions: 12 });
      await backend.feed(CONCIERGE, 'variant_a_spec_matrix', 80, { eventName: 'concierge_assisted_conversion', conversions: 40 });
      await backend.feed(CONCIERGE, 'variant_b_aggressive_upsell', 80, { eventName: 'concierge_assisted_conversion', conversions: 14 });
      const drafted = await gate.evaluateAutopilotCycle();
      expect(drafted.newlyCreatedCRs.map((c) => c.feature_name)).toContain(CONCIERGE);

      await backend.feed(CONCIERGE, 'variant_b_aggressive_upsell', 60, {
        eventName: 'concierge_timeout_or_error',
        conversions: 30,
      });
      await gate.evaluateAutopilotCycle();

      const remaining = gate.getChangeRequests().filter((c) => c.feature_name === CONCIERGE);
      expect(remaining.map((c) => c.status)).toEqual(['AUTO_EXECUTED_GUARDRAIL']);
    });
  });
});
