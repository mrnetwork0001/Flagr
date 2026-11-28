import { describe, it, expect, beforeEach } from 'vitest';
import { FlagsmithEngineClient } from '../src/flagsmith/flagsmithClient.js';
import { FlagsmithCLIRunner } from '../src/flagsmith/cliRunner.js';
import { BayesianExperimentEngine } from '../src/bayesian/bayesianEngine.js';
import { ChangeRequestGovernanceGate } from '../src/governance/changeRequestGate.js';
import { PersonaCohortSimulator } from '../src/simulator/cohortSimulator.js';
import { createFlagrServer } from '../src/index.js';

describe('Flagr — Flagsmith Multivariate Experimentation, Bayesian Engine & CLI v2 Suite', () => {
  let client: FlagsmithEngineClient;
  let bayesian: BayesianExperimentEngine;
  let governance: ChangeRequestGovernanceGate;
  let cliRunner: FlagsmithCLIRunner;
  let simulator: PersonaCohortSimulator;

  beforeEach(() => {
    client = new FlagsmithEngineClient();
    bayesian = new BayesianExperimentEngine();
    governance = new ChangeRequestGovernanceGate(client, bayesian);
    cliRunner = new FlagsmithCLIRunner(client);
    simulator = new PersonaCohortSimulator(client);
  });

  it('1. deterministically hashes identities into reproducible Flagsmith multivariate buckets', () => {
    const first = client.evaluateFlag('exp_checkout_architecture', 'usr_growth_101', {
      plan_tier: 'growth',
    });
    const second = client.evaluateFlag('exp_checkout_architecture', 'usr_growth_101', {
      plan_tier: 'growth',
    });

    expect(first.variant_key).toBe(second.variant_key);
    expect(first.hash_bucket_pct).toBe(second.hash_bucket_pct);
    expect(first.allocation_reason).toBe('MULTIVARIATE_HASH_BUCKET');

    // Only one unique exposure should be recorded for the same (experiment_id, identity_id)
    const exposures = client.getExposures('exp-01-checkout');
    expect(exposures.length).toBe(1);
  });

  it('2. evaluates Flagsmith Segment Overrides before default multivariate weights', () => {
    // Enterprise segment override: plan_tier=enterprise AND seat_count >= 25 -> variant_usage_slider
    const entEval = client.evaluateFlag('exp_pricing_packaging_engine', 'usr_ent_big_99', {
      plan_tier: 'enterprise',
      seat_count: 40,
    });
    expect(entEval.allocation_reason).toBe('SEGMENT_OVERRIDE');
    expect(entEval.matched_segment).toBe('enterprise_high_seat_segment');
    expect(entEval.variant_key).toBe('variant_usage_slider');

    // VIP checkout fast-track segment override: vip_fast_track=true -> variant_a_ai_drawer
    const vipEval = client.evaluateFlag('exp_checkout_architecture', 'usr_vip_007', {
      vip_fast_track: true,
    });
    expect(vipEval.allocation_reason).toBe('SEGMENT_OVERRIDE');
    expect(vipEval.matched_segment).toBe('vip_fast_track_checkout_segment');
    expect(vipEval.variant_key).toBe('variant_a_ai_drawer');
  });

  it('3. tracks OCCURRENCE, COUNT, SUM, and MEAN metrics via flagsmith.trackEvent() and computes Bayesian posteriors', () => {
    simulator.runCohortBatch(220);

    const exp = client.getExperimentByFeature('exp_checkout_architecture')!;
    const report = bayesian.evaluateExperiment(
      exp,
      client.getEnvironmentDocument(),
      client.getExposures(),
      client.getTrackedEvents()
    );

    expect(report.total_exposures).toBe(220);
    expect(report.srm_detected).toBe(false);
    expect(report.srm_p_value).toBeGreaterThan(0.01);

    const primaryStats = report.metric_reports['m_checkout_completed'];
    expect(primaryStats.length).toBe(3);

    const controlArm = primaryStats.find((s) => s.variant_key === 'control_three_step')!;
    const variantAArm = primaryStats.find((s) => s.variant_key === 'variant_a_ai_drawer')!;

    expect(variantAArm.observed_rate_or_mean).toBeGreaterThan(controlArm.observed_rate_or_mean);
    expect(variantAArm.chance_to_beat_control_pct).toBeGreaterThan(90);
    expect(variantAArm.posterior_curve.length).toBeGreaterThan(20);

    // Check MEAN and SUM revenue metrics
    const meanStats = report.metric_reports['m_order_revenue_mean'];
    const sumStats = report.metric_reports['m_order_revenue_sum'];
    expect(
      meanStats.find((s) => s.variant_key === 'variant_a_ai_drawer')!.observed_rate_or_mean
    ).toBeGreaterThan(0);
    expect(
      sumStats.find((s) => s.variant_key === 'variant_a_ai_drawer')!.observed_rate_or_mean
    ).toBeGreaterThan(200);
  });

  it('4. detects Sample Ratio Mismatch (SRM) when observed exposures deviate sharply from Flagsmith weights', () => {
    // Expected 50/50 split, but force 95 exposures on control and 5 on variant
    const skewedExposures = Array.from({ length: 100 }, (_, i) => ({
      id: `skew_${i}`,
      experiment_id: 'exp-02-pricing',
      feature_name: 'exp_pricing_packaging_engine',
      variant_key: i < 92 ? 'control_tier_cards' : 'variant_usage_slider',
      identity_id: `usr_skew_${i}`,
      traits: {},
      allocation_reason: 'MULTIVARIATE_HASH_BUCKET',
      hash_bucket_pct: i < 92 ? 10 : 80,
      timestamp: new Date().toISOString(),
    }));

    const srm = bayesian.computeSRMTest(
      [
        { key: 'control_tier_cards', weight: 50 },
        { key: 'variant_usage_slider', weight: 50 },
      ],
      skewedExposures
    );

    expect(srm.chiSquare).toBeGreaterThan(50);
    expect(srm.pValue).toBeLessThan(0.001);
    expect(srm.srmDetected).toBe(true);
  });

  it('5. triggers @flagr-sentinel Emergency Flagsmith 0% Kill-Switch on Guardrail SLA Breach', () => {
    simulator.runCohortBatch(90);
    simulator.injectVariantBGuardrailBreach(40);

    const cycle = governance.evaluateAutopilotCycle();
    expect(cycle.autoExecutedKillSwitches.length).toBeGreaterThanOrEqual(1);

    const ks = cycle.autoExecutedKillSwitches[0];
    expect(ks.feature_name).toBe('exp_ai_concierge_strategy');
    expect(ks.target_variant_key).toBe('variant_b_aggressive_upsell');
    expect(ks.status).toBe('AUTO_EXECUTED_GUARDRAIL');
    expect(ks.proposed_weights['variant_b_aggressive_upsell']).toBe(0);
  });

  it('6. enforces Deterministic Human Change-Request Gate: blocks rogue AI self-approval and permits human operator rollout', () => {
    simulator.runCohortBatch(260);
    const cycle = governance.evaluateAutopilotCycle();
    expect(cycle.newlyCreatedCRs.length).toBeGreaterThanOrEqual(1);

    const pendingCr = cycle.newlyCreatedCRs[0];
    expect(pendingCr.status).toBe('PENDING_HUMAN_APPROVAL');

    // 1. Rogue AI Agent attempt must be deterministically rejected
    const rogueAttempt = governance.approveChangeRequest(
      pendingCr.id,
      '@flagr-autopilot',
      'AI_AGENT'
    );
    expect(rogueAttempt.allowed).toBe(false);
    expect(rogueAttempt.code).toBe('REJECTED_AGENT_SELF_APPROVAL');

    // Verify weights were NOT mutated to 100% by the blocked AI agent
    const featureBefore = client
      .getEnvironmentDocument()
      .feature_states.find((f) => f.feature.name === pendingCr.feature_name)!;
    const winOptBefore = featureBefore.multivariate_feature_state_values.find(
      (v) => v.key === pendingCr.target_variant_key
    )!;
    expect(winOptBefore.default_percentage_allocation).toBeLessThan(100);

    // 2. Verified Human Operator approval succeeds and promotes winner to 100%
    const humanApproval = governance.approveChangeRequest(
      pendingCr.id,
      '@operator-maya',
      'HUMAN_OPERATOR'
    );
    expect(humanApproval.allowed).toBe(true);
    expect(humanApproval.code).toBe('APPROVED_AND_APPLIED');

    const featureAfter = client
      .getEnvironmentDocument()
      .feature_states.find((f) => f.feature.name === pendingCr.feature_name)!;
    const winOptAfter = featureAfter.multivariate_feature_state_values.find(
      (v) => v.key === pendingCr.target_variant_key
    )!;
    expect(winOptAfter.default_percentage_allocation).toBe(100);
  });

  it('7. executes Flagsmith CLI v2 commands (flag list, evaluate --identity --trait --test --js, environment document)', () => {
    const listRes = cliRunner.executeCommand('flagsmith flag list --json');
    expect(listRes.exit_code).toBe(0);
    const parsedList = JSON.parse(listRes.stdout);
    expect(parsedList.length).toBe(4);

    // Evaluate with trait segment override
    const evalRes = cliRunner.executeCommand(
      'flagsmith evaluate exp_checkout_architecture --identity usr_vip_1 --trait vip_fast_track=true'
    );
    expect(evalRes.exit_code).toBe(0);
    const parsedEval = JSON.parse(evalRes.stdout);
    expect(parsedEval.variant_key).toBe('variant_a_ai_drawer');
    expect(parsedEval.allocation_reason).toBe('SEGMENT_OVERRIDE');

    // Test CI assertion (--test) when flag is enabled vs disabled
    const testPass = cliRunner.executeCommand(
      'flagsmith evaluate guardrail_kill_switch_protection --identity ci_probe --test'
    );
    expect(testPass.exit_code).toBe(0);

    cliRunner.executeCommand('flagsmith flag disable guardrail_kill_switch_protection');
    const testFail = cliRunner.executeCommand(
      'flagsmith evaluate guardrail_kill_switch_protection --identity ci_probe --test'
    );
    expect(testFail.exit_code).toBe(1);
    expect(testFail.stderr).toContain('CI Assertion Failed');
  });

  it('8. serves Flagsmith Edge v1 endpoints and Flagr HTTP API endpoints end-to-end', async () => {
    const { server } = createFlagrServer();
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Flagsmith Edge v1 Environment Document
      const envDocRes = await fetch(`${baseUrl}/api/v1/environment-document/`);
      expect(envDocRes.status).toBe(200);
      const envDocJson = await envDocRes.json();
      expect(envDocJson.feature_states.length).toBe(4);

      // 2. Flagsmith Edge v1 Identities endpoint
      const idRes = await fetch(`${baseUrl}/api/v1/identities/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'usr_edge_sdk_test',
          traits: [
            { trait_key: 'plan_tier', trait_value: 'enterprise' },
            { trait_key: 'seat_count', trait_value: 35 },
          ],
        }),
      });
      expect(idRes.status).toBe(200);
      const idJson = await idRes.json();
      const pricingFlag = idJson.flags.find(
        (f: { feature_name: string }) => f.feature_name === 'exp_pricing_packaging_engine'
      );
      expect(pricingFlag.variant_key).toBe('variant_usage_slider');

      // 3. Track conversion event via /api/track
      const trackRes = await fetch(`${baseUrl}/api/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_name: 'checkout_completed',
          identity_id: 'usr_edge_sdk_test',
          value: 1,
          feature_name: 'exp_checkout_architecture',
        }),
      });
      expect(trackRes.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
