import { FlagsmithEngineClient } from '../flagsmith/flagsmithClient.js';

export class PersonaCohortSimulator {
  private sessionCounter = 1000;
  private prngState = 20261128;

  constructor(private readonly client: FlagsmithEngineClient) {}

  private nextRand(): number {
    let t = (this.prngState += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Simulates `count` realistic user sessions evaluating all 3 multivariate experiments
   * and firing real `flagsmith.trackEvent()` calls based on variant behavioral parameters.
   */
  public runCohortBatch(
    count = 150,
    options: { targetFeature?: string; injectGuardrailAnomaly?: boolean } = {}
  ): {
    sessionsProcessed: number;
    exposuresRecorded: number;
    eventsTracked: number;
  } {
    const startExposures = this.client.getExposures().length;
    const startEvents = this.client.getTrackedEvents().length;

    const tiers = ['starter', 'growth', 'enterprise'] as const;
    const regions = ['NA', 'EU', 'APAC'] as const;
    const devices = ['desktop', 'mobile'] as const;

    for (let i = 0; i < count; i++) {
      this.sessionCounter++;
      const tier = tiers[this.sessionCounter % 3];
      const region = regions[(this.sessionCounter * 7) % 3];
      const device = devices[(this.sessionCounter * 13) % 2 === 0 ? 0 : 1];
      const seatCount = tier === 'enterprise' ? 10 + (this.sessionCounter % 20) : tier === 'growth' ? 8 : 2;
      const identityId = `usr_${tier.slice(0, 3)}_${region.toLowerCase()}_${this.sessionCounter}`;

      const traits: Record<string, string | number | boolean> = {
        plan_tier: tier,
        geo_region: region,
        device_type: device,
        seat_count: seatCount,
        vip_fast_track: false,
      };

      // -----------------------------------------------------------------------
      // Experiment 1: exp_checkout_architecture
      // -----------------------------------------------------------------------
      if (!options.targetFeature || options.targetFeature === 'exp_checkout_architecture') {
        const evalCheckout = this.client.evaluateFlag(
          'exp_checkout_architecture',
          identityId,
          traits,
          { recordExposure: true }
        );

        // Behavioral conversion probabilities & AOV by variant
        let convProb = 0.21;
        let baseAov = 118;
        let stepsCount = 3;
        let errorProb = 0.006;

        if (evalCheckout.variant_key === 'variant_a_ai_drawer') {
          convProb = 0.385; // Strong winning variant
          baseAov = 168;
          stepsCount = 5;
          errorProb = 0.004;
        } else if (evalCheckout.variant_key === 'variant_b_one_click_trust') {
          convProb = 0.275;
          baseAov = 136;
          stepsCount = 4;
          errorProb = 0.007;
        }

        // Track micro-step interactions (COUNT aggregation)
        for (let s = 0; s < stepsCount; s++) {
          if (this.nextRand() < 0.72) {
            this.client.trackEvent('checkout_steps_interacted', {
              identityId,
              traits,
              value: 1,
              featureName: 'exp_checkout_architecture',
            });
          }
        }

        // Check guardrail payment error
        if (this.nextRand() < errorProb) {
          this.client.trackEvent('checkout_error_triggered', {
            identityId,
            traits,
            value: 1,
            featureName: 'exp_checkout_architecture',
          });
        } else if (this.nextRand() < convProb) {
          const jitter = (this.nextRand() - 0.5) * 36;
          const orderValue = Number(Math.max(49, baseAov + jitter).toFixed(2));
          this.client.trackEvent('checkout_completed', {
            identityId,
            traits,
            value: 1,
            featureName: 'exp_checkout_architecture',
          });
          this.client.trackEvent('order_revenue_usd', {
            identityId,
            traits,
            value: orderValue,
            featureName: 'exp_checkout_architecture',
          });
        }
      }

      // -----------------------------------------------------------------------
      // Experiment 2: exp_pricing_packaging_engine
      // -----------------------------------------------------------------------
      if (!options.targetFeature || options.targetFeature === 'exp_pricing_packaging_engine') {
        const evalPricing = this.client.evaluateFlag(
          'exp_pricing_packaging_engine',
          identityId,
          traits,
          { recordExposure: true }
        );

        let upgradeProb = 0.18;
        let baseAcv = 1788;
        if (evalPricing.variant_key === 'variant_usage_slider') {
          upgradeProb = 0.335; // Winning variant
          baseAcv = 2490;
        }

        if (this.nextRand() < upgradeProb) {
          const acv = Number(
            (baseAcv * (tier === 'enterprise' ? 1.8 : 1.0) + (this.nextRand() - 0.5) * 320).toFixed(2)
          );
          this.client.trackEvent('plan_upgrade_completed', {
            identityId,
            traits,
            value: 1,
            featureName: 'exp_pricing_packaging_engine',
          });
          this.client.trackEvent('acv_committed_usd', {
            identityId,
            traits,
            value: acv,
            featureName: 'exp_pricing_packaging_engine',
          });
        }
      }

      // -----------------------------------------------------------------------
      // Experiment 3: exp_ai_concierge_strategy
      // -----------------------------------------------------------------------
      if (!options.targetFeature || options.targetFeature === 'exp_ai_concierge_strategy') {
        const evalConcierge = this.client.evaluateFlag(
          'exp_ai_concierge_strategy',
          identityId,
          traits,
          { recordExposure: true }
        );

        let convProb = 0.22;
        let latencyMs = 315 + (this.nextRand() - 0.5) * 55;
        let errProb = 0.005;

        if (evalConcierge.variant_key === 'variant_a_spec_matrix') {
          convProb = 0.395; // Strong winning variant with low latency
          latencyMs = 280 + (this.nextRand() - 0.5) * 45;
          errProb = 0.004;
        } else if (evalConcierge.variant_key === 'variant_b_aggressive_upsell') {
          convProb = 0.25;
          latencyMs = options.injectGuardrailAnomaly
            ? 1180 + this.nextRand() * 240 // Breaches 850ms guardrail!
            : 540 + (this.nextRand() - 0.5) * 90;
          errProb = options.injectGuardrailAnomaly ? 0.14 : 0.009;
        }

        this.client.trackEvent('response_latency_ms', {
          identityId,
          traits,
          value: Number(latencyMs.toFixed(0)),
          featureName: 'exp_ai_concierge_strategy',
        });

        if (this.nextRand() < errProb) {
          this.client.trackEvent('concierge_timeout_or_error', {
            identityId,
            traits,
            value: 1,
            featureName: 'exp_ai_concierge_strategy',
          });
        } else if (this.nextRand() < convProb) {
          this.client.trackEvent('concierge_assisted_conversion', {
            identityId,
            traits,
            value: 1,
            featureName: 'exp_ai_concierge_strategy',
          });
        }
      }
    }

    return {
      sessionsProcessed: count,
      exposuresRecorded: this.client.getExposures().length - startExposures,
      eventsTracked: this.client.getTrackedEvents().length - startEvents,
    };
  }

  /**
   * Injects a realistic latency + error regression specifically on `variant_b_aggressive_upsell`
   * in `exp_ai_concierge_strategy` so `@flagr-sentinel` triggers an emergency Flagsmith Kill-Switch.
   */
  public injectVariantBGuardrailBreach(sessions = 45): {
    sessionsInjected: number;
    targetVariant: string;
    featureName: string;
  } {
    let injected = 0;
    let attempts = 0;
    while (injected < sessions && attempts < sessions * 8) {
      attempts++;
      this.sessionCounter++;
      const identityId = `usr_chaos_probe_${this.sessionCounter}`;
      const traits = {
        plan_tier: 'growth',
        geo_region: 'NA',
        device_type: 'desktop',
      };

      // Check which bucket this identity falls into before recording exposure
      const preview = this.client.evaluateFlag(
        'exp_ai_concierge_strategy',
        identityId,
        traits,
        { recordExposure: false }
      );
      if (preview.variant_key !== 'variant_b_aggressive_upsell') continue;

      // Record exposure and degraded latency/timeout telemetry
      this.client.evaluateFlag('exp_ai_concierge_strategy', identityId, traits, {
        recordExposure: true,
      });
      this.client.trackEvent('response_latency_ms', {
        identityId,
        traits,
        value: Number((1240 + this.nextRand() * 290).toFixed(0)),
        featureName: 'exp_ai_concierge_strategy',
      });
      if (this.nextRand() < 0.22) {
        this.client.trackEvent('concierge_timeout_or_error', {
          identityId,
          traits,
          value: 1,
          featureName: 'exp_ai_concierge_strategy',
        });
      }
      injected++;
    }

    return {
      sessionsInjected: injected,
      targetVariant: 'variant_b_aggressive_upsell',
      featureName: 'exp_ai_concierge_strategy',
    };
  }

  public reset(): void {
    this.sessionCounter = 1000;
    this.prngState = 20261128;
  }
}
