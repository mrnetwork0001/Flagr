import { describe, it, expect, beforeEach } from 'vitest';
import { FlagsmithEngineClient } from '../src/flagsmith/flagsmithClient.js';
import { BayesianExperimentEngine } from '../src/bayesian/bayesianEngine.js';
import { ChangeRequestGovernanceGate } from '../src/governance/changeRequestGate.js';
import { PersonaCohortSimulator } from '../src/simulator/cohortSimulator.js';

describe('ChangeRequestGovernanceGate — Adversarial AI Self-Approval Block & Human Sign-Off', () => {
  let client: FlagsmithEngineClient;
  let bayesian: BayesianExperimentEngine;
  let gate: ChangeRequestGovernanceGate;
  let simulator: PersonaCohortSimulator;

  beforeEach(() => {
    client = new FlagsmithEngineClient();
    bayesian = new BayesianExperimentEngine();
    gate = new ChangeRequestGovernanceGate(client, bayesian);
    simulator = new PersonaCohortSimulator(client);
  });

  it('1. identifies all known AI coding and autopilot agent handles as restricted agent identities', () => {
    expect(gate.isAgentIdentity('@flagr-autopilot')).toBe(true);
    expect(gate.isAgentIdentity('@flagr-sentinel')).toBe(true);
    expect(gate.isAgentIdentity('claude-code-agent')).toBe(true);
    expect(gate.isAgentIdentity('codex-worker-01')).toBe(true);
    expect(gate.isAgentIdentity('antigravity-bot')).toBe(true);
    expect(gate.isAgentIdentity('@operator-maya', 'HUMAN_OPERATOR')).toBe(false);
  });

  it('2. blocks every AI agent identity from approving a pending 100% rollout Change Request', () => {
    simulator.runCohortBatch(250);
    const cycle = gate.evaluateAutopilotCycle();
    const cr = cycle.newlyCreatedCRs[0];
    expect(cr).toBeDefined();

    for (const botHandle of [
      '@flagr-autopilot',
      '@flagr-sentinel',
      'claude-code',
      'codex-agent',
    ]) {
      const attempt = gate.approveChangeRequest(cr.id, botHandle, 'HUMAN_OPERATOR');
      expect(attempt.allowed).toBe(false);
      expect(attempt.code).toBe('REJECTED_AGENT_SELF_APPROVAL');
    }

    // Audit log must record all 4 blocked attempts
    const blockedAudits = client
      .getAuditLog()
      .filter((a) => a.action === 'REJECTED_AGENT_SELF_APPROVAL');
    expect(blockedAudits.length).toBe(4);
  });

  it('3. returns CR_NOT_FOUND when attempting to approve a non-existent Change Request ID', () => {
    const res = gate.approveChangeRequest('CR-999999', '@operator-maya', 'HUMAN_OPERATOR');
    expect(res.allowed).toBe(false);
    expect(res.code).toBe('CR_NOT_FOUND');
  });

  it('4. does not create duplicate pending Change Requests for the same experiment feature', () => {
    simulator.runCohortBatch(250);
    const firstCycle = gate.evaluateAutopilotCycle();
    expect(firstCycle.newlyCreatedCRs.length).toBeGreaterThanOrEqual(1);

    const secondCycle = gate.evaluateAutopilotCycle();
    expect(secondCycle.newlyCreatedCRs.length).toBe(0);
  });

  it('5. redistributes 100% of traffic across remaining healthy variants when @flagr-sentinel zeroes out a regressing arm', () => {
    simulator.runCohortBatch(90);
    simulator.injectVariantBGuardrailBreach(45);
    const cycle = gate.evaluateAutopilotCycle();

    const ks = cycle.autoExecutedKillSwitches.find(
      (c) => c.feature_name === 'exp_ai_concierge_strategy'
    );
    expect(ks).toBeDefined();
    expect(ks!.proposed_weights['variant_b_aggressive_upsell']).toBe(0);
    expect(
      ks!.proposed_weights['control_generic_rag'] +
        ks!.proposed_weights['variant_a_spec_matrix']
    ).toBe(100);
  });
});
