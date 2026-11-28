import { describe, it, expect } from 'vitest';
import { FlagsmithEngineClient } from '../src/flagsmith/flagsmithClient.js';
import { BayesianExperimentEngine } from '../src/bayesian/bayesianEngine.js';

describe('BayesianExperimentEngine — Conjugate Posteriors, Continuous Metrics & SRM Math', () => {
  it('1. computes higher Bayesian win probability as challenger conversion rate increases over control', () => {
    const client = new FlagsmithEngineClient();
    const bayesian = new BayesianExperimentEngine();

    // Force 100% traffic to control first to feed 60 control exposures with 12 conversions (20%)
    client.updateMultivariateWeights('exp_pricing_packaging_engine', {
      control_tier_cards: 100,
      variant_usage_slider: 0,
    });
    for (let i = 0; i < 60; i++) {
      const id = `ctrl_user_${i}`;
      client.evaluateFlag('exp_pricing_packaging_engine', id, {}, { recordExposure: true });
      if (i < 12) {
        client.trackEvent('plan_upgrade_completed', {
          identityId: id,
          value: 1,
          featureName: 'exp_pricing_packaging_engine',
        });
      }
    }

    // Now route 100% to variant_usage_slider to feed 60 challenger exposures with 27 conversions (45%)
    client.updateMultivariateWeights('exp_pricing_packaging_engine', {
      control_tier_cards: 0,
      variant_usage_slider: 100,
    });
    for (let i = 0; i < 60; i++) {
      const id = `var_user_${i}`;
      client.evaluateFlag('exp_pricing_packaging_engine', id, {}, { recordExposure: true });
      if (i < 27) {
        client.trackEvent('plan_upgrade_completed', {
          identityId: id,
          value: 1,
          featureName: 'exp_pricing_packaging_engine',
        });
      }
    }

    // Restore 50/50 weights for report evaluation
    client.updateMultivariateWeights('exp_pricing_packaging_engine', {
      control_tier_cards: 50,
      variant_usage_slider: 50,
    });

    const exp = client.getExperimentByFeature('exp_pricing_packaging_engine')!;
    const report = bayesian.evaluateExperiment(
      exp,
      client.getEnvironmentDocument(),
      client.getExposures(),
      client.getTrackedEvents()
    );

    const stats = report.metric_reports['m_plan_upgrade_completed'];
    const ctrl = stats.find((s) => s.variant_key === 'control_tier_cards')!;
    const chall = stats.find((s) => s.variant_key === 'variant_usage_slider')!;

    expect(ctrl.observed_rate_or_mean).toBe(20);
    expect(chall.observed_rate_or_mean).toBe(45);
    expect(chall.chance_to_beat_control_pct).toBeGreaterThan(99);
    expect(chall.credible_interval_95[0]).toBeGreaterThan(ctrl.credible_interval_95[0]);
  });

  it('2. respects DECREASE metric direction so lower response_latency_ms beats higher control latency', () => {
    const client = new FlagsmithEngineClient();
    const bayesian = new BayesianExperimentEngine();

    // Control arm: 350ms latency
    client.updateMultivariateWeights('exp_ai_concierge_strategy', {
      control_generic_rag: 100,
      variant_a_spec_matrix: 0,
      variant_b_aggressive_upsell: 0,
    });
    for (let i = 0; i < 30; i++) {
      const id = `lat_ctrl_${i}`;
      client.evaluateFlag('exp_ai_concierge_strategy', id, {}, { recordExposure: true });
      client.trackEvent('response_latency_ms', {
        identityId: id,
        value: 350,
        featureName: 'exp_ai_concierge_strategy',
      });
    }

    // Variant A arm: faster 240ms latency
    client.updateMultivariateWeights('exp_ai_concierge_strategy', {
      control_generic_rag: 0,
      variant_a_spec_matrix: 100,
      variant_b_aggressive_upsell: 0,
    });
    for (let i = 0; i < 30; i++) {
      const id = `lat_vara_${i}`;
      client.evaluateFlag('exp_ai_concierge_strategy', id, {}, { recordExposure: true });
      client.trackEvent('response_latency_ms', {
        identityId: id,
        value: 240,
        featureName: 'exp_ai_concierge_strategy',
      });
    }

    const exp = client.getExperimentByFeature('exp_ai_concierge_strategy')!;
    const report = bayesian.evaluateExperiment(
      exp,
      client.getEnvironmentDocument(),
      client.getExposures(),
      client.getTrackedEvents()
    );

    const latStats = report.metric_reports['m_response_latency_mean'];
    const varA = latStats.find((s) => s.variant_key === 'variant_a_spec_matrix')!;
    expect(varA.observed_rate_or_mean).toBe(240);
    expect(varA.chance_to_beat_control_pct).toBeGreaterThan(95);
  });

  it('3. verifies balanced 3-arm traffic produces high SRM p-value and srmDetected=false', () => {
    const bayesian = new BayesianExperimentEngine();
    const balancedExposures = Array.from({ length: 99 }, (_, i) => ({
      id: `bal_${i}`,
      experiment_id: 'exp-01-checkout',
      feature_name: 'exp_checkout_architecture',
      variant_key:
        i % 3 === 0
          ? 'control_three_step'
          : i % 3 === 1
          ? 'variant_a_ai_drawer'
          : 'variant_b_one_click_trust',
      identity_id: `u_${i}`,
      traits: {},
      allocation_reason: 'MULTIVARIATE_HASH_BUCKET',
      hash_bucket_pct: 50,
      timestamp: new Date().toISOString(),
    }));

    const srm = bayesian.computeSRMTest(
      [
        { key: 'control_three_step', weight: 34 },
        { key: 'variant_a_ai_drawer', weight: 33 },
        { key: 'variant_b_one_click_trust', weight: 33 },
      ],
      balancedExposures
    );

    expect(srm.chiSquare).toBeLessThan(0.5);
    expect(srm.pValue).toBeGreaterThan(0.8);
    expect(srm.srmDetected).toBe(false);
  });

  it('4. generates normalized 33-point KDE posterior density curves with peak y = 1.0', () => {
    const client = new FlagsmithEngineClient();
    const bayesian = new BayesianExperimentEngine();

    for (let i = 0; i < 40; i++) {
      client.evaluateFlag('exp_checkout_architecture', `kde_u_${i}`, {}, { recordExposure: true });
    }

    const exp = client.getExperimentByFeature('exp_checkout_architecture')!;
    const report = bayesian.evaluateExperiment(
      exp,
      client.getEnvironmentDocument(),
      client.getExposures(),
      client.getTrackedEvents()
    );

    const curve = report.metric_reports['m_checkout_completed'][0].posterior_curve;
    expect(curve.length).toBe(33);
    const maxY = Math.max(...curve.map((pt) => pt.y));
    expect(maxY).toBe(1);
  });

  it('5. computes segment cohort lift across plan_tier, geo_region, and device_type traits', () => {
    const client = new FlagsmithEngineClient();
    const bayesian = new BayesianExperimentEngine();

    for (let i = 0; i < 45; i++) {
      const id = `seg_u_${i}`;
      const traits = {
        plan_tier: i % 2 === 0 ? 'enterprise' : 'growth',
        geo_region: 'EU',
        device_type: 'mobile',
      };
      client.evaluateFlag('exp_checkout_architecture', id, traits, { recordExposure: true });
      if (i % 2 === 0) {
        client.trackEvent('checkout_completed', {
          identityId: id,
          traits,
          value: 1,
          featureName: 'exp_checkout_architecture',
        });
      }
    }

    const exp = client.getExperimentByFeature('exp_checkout_architecture')!;
    const report = bayesian.evaluateExperiment(
      exp,
      client.getEnvironmentDocument(),
      client.getExposures(),
      client.getTrackedEvents()
    );

    expect(report.segment_cohorts.length).toBeGreaterThanOrEqual(3);
    const euCohort = report.segment_cohorts.find(
      (c) => c.trait_key === 'geo_region' && c.trait_value === 'EU'
    );
    expect(euCohort).toBeDefined();
    expect(euCohort!.total_exposures).toBe(45);
  });
});
