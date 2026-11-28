import { beforeEach, describe, expect, it } from 'vitest';
import { BayesianExperimentEngine } from '../src/bayesian/bayesianEngine.js';
import { InMemoryExperimentBackend } from './helpers/inMemoryBackend.js';

const PRICING = 'exp_pricing_packaging_engine';
const CONCIERGE = 'exp_ai_concierge_strategy';
const CHECKOUT = 'exp_checkout_architecture';

describe('live read (Bayesian engine)', () => {
  let backend: InMemoryExperimentBackend;
  const engine = new BayesianExperimentEngine();

  const report = (feature: string) =>
    engine.evaluateExperiment(
      backend.getExperimentByFeature(feature)!,
      backend.getEnvironmentDocument(),
      backend.getExposures(),
      backend.getTrackedEvents()
    );

  beforeEach(() => {
    backend = new InMemoryExperimentBackend();
  });

  it('gives a clearly better arm a high chance to beat control, and a positive lift', async () => {
    await backend.feed(PRICING, 'control_tier_cards', 60, { eventName: 'plan_upgrade_completed', conversions: 12 });
    await backend.feed(PRICING, 'variant_usage_slider', 60, { eventName: 'plan_upgrade_completed', conversions: 27 });

    const stats = report(PRICING).metric_reports['m_plan_upgrade_completed'];
    const control = stats.find((s) => s.variant_key === 'control_tier_cards')!;
    const challenger = stats.find((s) => s.variant_key === 'variant_usage_slider')!;

    expect(control.observed_rate_or_mean).toBeCloseTo(20, 1);
    expect(challenger.observed_rate_or_mean).toBeCloseTo(45, 1);
    expect(challenger.chance_to_beat_control_pct).toBeGreaterThan(99);
    expect(challenger.expected_lift_pct).toBeGreaterThan(50);
    expect(challenger.credible_interval_95[0]).toBeLessThan(45);
    expect(challenger.credible_interval_95[1]).toBeGreaterThan(45);
  });

  it('is undecided when two arms convert the same', async () => {
    await backend.feed(PRICING, 'control_tier_cards', 80, { eventName: 'plan_upgrade_completed', conversions: 20 });
    await backend.feed(PRICING, 'variant_usage_slider', 80, { eventName: 'plan_upgrade_completed', conversions: 20 });

    const r = report(PRICING);
    const challenger = r.metric_reports['m_plan_upgrade_completed'].find((s) => s.variant_key === 'variant_usage_slider')!;
    expect(challenger.chance_to_beat_control_pct).toBeGreaterThan(35);
    expect(challenger.chance_to_beat_control_pct).toBeLessThan(65);
    expect(r.recommended_action).toBe('CONTINUE_TESTING');
    expect(r.winning_variant_key).toBeNull();
  });

  it('treats lower as better for latency, and flags an arm past its guardrail', async () => {
    await backend.feed(CONCIERGE, 'control_generic_rag', 40, { eventName: 'response_latency_ms', value: (i) => 3100 + (i % 5) });
    await backend.feed(CONCIERGE, 'variant_a_spec_matrix', 40, { eventName: 'response_latency_ms', value: (i) => 2700 + (i % 5) });
    await backend.feed(CONCIERGE, 'variant_b_aggressive_upsell', 40, { eventName: 'response_latency_ms', value: (i) => 12500 + (i % 5) });

    const r = report(CONCIERGE);
    const stats = r.metric_reports['m_response_latency_mean'];
    const faster = stats.find((s) => s.variant_key === 'variant_a_spec_matrix')!;
    const slower = stats.find((s) => s.variant_key === 'variant_b_aggressive_upsell')!;

    expect(faster.chance_to_beat_control_pct).toBeGreaterThan(95);
    expect(faster.guardrail_breached).toBe(false);
    expect(slower.chance_to_beat_control_pct).toBeLessThan(5);
    expect(slower.guardrail_breached).toBe(true);
    expect(r.recommended_action).toBe('KILL_SWITCH_TRIGGERED');
    expect(r.guardrail_breach_details).toContain('variant_b_aggressive_upsell');
  });

  it('passes a split that matches the configured weights', async () => {
    await backend.feed(CHECKOUT, 'control_three_step', 68);
    await backend.feed(CHECKOUT, 'variant_a_ai_drawer', 66);
    await backend.feed(CHECKOUT, 'variant_b_one_click_trust', 66);

    const r = report(CHECKOUT);
    expect(r.srm_detected).toBe(false);
    expect(r.srm_p_value).toBeGreaterThan(0.9);
  });

  it('flags a sample ratio mismatch and refuses to name a winner on it', async () => {
    // Configured 34/33/33, observed 150/30/30.
    await backend.feed(CHECKOUT, 'control_three_step', 150, { eventName: 'checkout_completed', conversions: 15 });
    await backend.feed(CHECKOUT, 'variant_a_ai_drawer', 70, { eventName: 'checkout_completed', conversions: 50 });
    await backend.feed(CHECKOUT, 'variant_b_one_click_trust', 70, { eventName: 'checkout_completed', conversions: 10 });

    const r = report(CHECKOUT);
    expect(r.srm_detected).toBe(true);
    expect(r.srm_p_value).toBeLessThan(0.005);
    expect(r.recommended_action).toBe('CONTINUE_TESTING');
  });

  it('draws a posterior curve for every arm, normalised to a peak of 1', async () => {
    await backend.feed(PRICING, 'control_tier_cards', 60, { eventName: 'plan_upgrade_completed', conversions: 12 });
    await backend.feed(PRICING, 'variant_usage_slider', 60, { eventName: 'plan_upgrade_completed', conversions: 27 });

    for (const arm of report(PRICING).metric_reports['m_plan_upgrade_completed']) {
      expect(arm.posterior_curve.length).toBeGreaterThan(10);
      expect(Math.max(...arm.posterior_curve.map((p) => p.y))).toBeCloseTo(1, 5);
    }
  });

  it('is deterministic: the same data gives the same numbers', async () => {
    await backend.feed(PRICING, 'control_tier_cards', 60, { eventName: 'plan_upgrade_completed', conversions: 14 });
    await backend.feed(PRICING, 'variant_usage_slider', 60, { eventName: 'plan_upgrade_completed', conversions: 22 });
    const a = report(PRICING).metric_reports['m_plan_upgrade_completed'];
    const b = report(PRICING).metric_reports['m_plan_upgrade_completed'];
    expect(a.map((s) => s.chance_to_beat_control_pct)).toEqual(b.map((s) => s.chance_to_beat_control_pct));
  });

  it('counts an identity once however many times it converts', async () => {
    backend.assign(PRICING, 'repeat-buyer', 'variant_usage_slider');
    await backend.evaluateFlag(PRICING, 'repeat-buyer');
    for (let i = 0; i < 5; i++) {
      backend.trackEvent('plan_upgrade_completed', { identityId: 'repeat-buyer', featureName: PRICING });
    }
    const arm = report(PRICING).metric_reports['m_plan_upgrade_completed'].find(
      (s) => s.variant_key === 'variant_usage_slider'
    )!;
    expect(arm.exposures).toBe(1);
    expect(arm.unique_conversions).toBe(1);
  });
});
