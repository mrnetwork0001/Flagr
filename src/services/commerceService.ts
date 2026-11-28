import { FlagsmithEngineClient } from '../flagsmith/flagsmithClient.js';
import { FlagsmithEvaluatedFlag } from '../flagsmith/types.js';

export interface CheckoutExecutionResponse {
  order_id: string;
  identity_id: string;
  evaluated_flag: FlagsmithEvaluatedFlag;
  pipeline_executed: string;
  validation_steps_run: string[];
  line_items: Array<{ sku: string; title: string; amount_usd: number }>;
  discount_applied_pct: number;
  total_charged_usd: number;
  sla_warranty_attached: boolean;
  status: 'COMPLETED' | 'PAYMENT_VALIDATION_ERROR';
  tracked_events: string[];
  executed_at: string;
}

export interface PricingQuoteResponse {
  quote_id: string;
  identity_id: string;
  evaluated_flag: FlagsmithEvaluatedFlag;
  pricing_model: string;
  requested_seats: number;
  monthly_price_usd: number;
  annual_acv_usd: number;
  estimated_eng_hours_saved_yr: number;
  estimated_roi_multiple: number;
  upgrade_committed: boolean;
  tracked_events: string[];
  executed_at: string;
}

export interface AiConciergeExecutionResponse {
  request_id: string;
  identity_id: string;
  evaluated_flag: FlagsmithEvaluatedFlag;
  model_tier: string;
  strategy_executed: string;
  measured_latency_ms: number;
  sla_breached: boolean;
  recommendation_headline: string;
  spec_matrix: Array<{ tier: string; throughput: string; edge_eval_p99: string; fit_score: string }>;
  converted: boolean;
  tracked_events: string[];
  executed_at: string;
}

export class CommerceExecutionService {
  private orderSeq = 9000;

  constructor(private readonly client: FlagsmithEngineClient) {}

  /**
   * Executes the feature-flagged Checkout Pipeline (`exp_checkout_architecture`).
   * Each variant executes a distinct backend pricing, bundle, and validation workflow.
   */
  public executeCheckout(params: {
    identityId: string;
    traits?: Record<string, string | number | boolean>;
    includeAiBundle?: boolean;
    simulatePaymentFault?: boolean;
  }): CheckoutExecutionResponse {
    const traits = params.traits || {};
    const evaluated = this.client.evaluateFlag(
      'exp_checkout_architecture',
      params.identityId,
      traits,
      { recordExposure: true }
    );

    const orderId = `ORD-${++this.orderSeq}`;
    const tracked: string[] = [];

    if (params.simulatePaymentFault) {
      this.client.trackEvent('checkout_error_triggered', {
        identityId: params.identityId,
        traits,
        value: 1,
        featureName: 'exp_checkout_architecture',
      });
      tracked.push('checkout_error_triggered (val=1)');
      return {
        order_id: orderId,
        identity_id: params.identityId,
        evaluated_flag: evaluated,
        pipeline_executed: `${evaluated.variant_key}:fault_handler`,
        validation_steps_run: ['1. Card BIN check', '2. 3DS Challenge Timeout (504)'],
        line_items: [{ sku: 'CLOUD-INF-PRO', title: 'Cloud Inference Engine Pro', amount_usd: 124 }],
        discount_applied_pct: 0,
        total_charged_usd: 0,
        sla_warranty_attached: false,
        status: 'PAYMENT_VALIDATION_ERROR',
        tracked_events: tracked,
        executed_at: new Date().toISOString(),
      };
    }

    let pipeline = 'three_step_sequential_pipeline';
    let stepsRun = [
      '1. Shipping & Tax Jurisdiction Validation',
      '2. Corporate Billing VAT Verification',
      '3. Final Order Settlement',
    ];
    const items: Array<{ sku: string; title: string; amount_usd: number }> = [
      { sku: 'CLOUD-INF-PRO', title: 'Cloud Inference Engine Pro', amount_usd: 124 },
    ];
    let discountPct = Number(evaluated.config_payload.dynamic_bundle_discount_pct || 0);
    let slaWarranty = Boolean(evaluated.config_payload.trust_telemetry_badge);

    if (evaluated.variant_key === 'variant_a_ai_drawer') {
      pipeline = 'ai_express_drawer_single_pass';
      stepsRun = ['1. 1-Tap Identity Autofill + AI Smart-Bundle Settlement'];
      if (params.includeAiBundle !== false) {
        items.push({
          sku: 'EDGE-CACHE-AI',
          title: 'AI Dedicated Edge Cache Pack (Smart Bundle)',
          amount_usd: 68,
        });
      } else {
        discountPct = 0;
      }
    } else if (evaluated.variant_key === 'variant_b_one_click_trust') {
      pipeline = 'one_click_social_proof_instant_pay';
      stepsRun = ['1. Cryptographic 1-Click Wallet Settlement + SLA Protection'];
      items.push({
        sku: 'SLA-9999-SHIELD',
        title: '99.99% Uptime SLA Guarantee Add-On',
        amount_usd: 21,
      });
    }

    const rawSubtotal = items.reduce((acc, it) => acc + it.amount_usd, 0);
    const totalCharged = Number((rawSubtotal * (1 - discountPct / 100)).toFixed(2));

    // Track real events into Flagsmith Experimentation
    for (let i = 0; i < stepsRun.length; i++) {
      this.client.trackEvent('checkout_steps_interacted', {
        identityId: params.identityId,
        traits,
        value: 1,
        featureName: 'exp_checkout_architecture',
      });
    }
    tracked.push(`checkout_steps_interacted (count=${stepsRun.length})`);

    this.client.trackEvent('checkout_completed', {
      identityId: params.identityId,
      traits,
      value: 1,
      featureName: 'exp_checkout_architecture',
    });
    tracked.push('checkout_completed (val=1)');

    this.client.trackEvent('order_revenue_usd', {
      identityId: params.identityId,
      traits,
      value: totalCharged,
      featureName: 'exp_checkout_architecture',
    });
    tracked.push(`order_revenue_usd (val=$${totalCharged})`);

    return {
      order_id: orderId,
      identity_id: params.identityId,
      evaluated_flag: evaluated,
      pipeline_executed: pipeline,
      validation_steps_run: stepsRun,
      line_items: items,
      discount_applied_pct: discountPct,
      total_charged_usd: totalCharged,
      sla_warranty_attached: slaWarranty,
      status: 'COMPLETED',
      tracked_events: tracked,
      executed_at: new Date().toISOString(),
    };
  }

  /**
   * Executes the feature-flagged Pricing & Packaging Engine (`exp_pricing_packaging_engine`).
   */
  public executePricingQuote(params: {
    identityId: string;
    traits?: Record<string, string | number | boolean>;
    requestedSeats?: number;
    commitUpgrade?: boolean;
  }): PricingQuoteResponse {
    const traits = params.traits || {};
    const seats = Math.max(1, Number(params.requestedSeats || traits.seat_count || 15));
    const evaluated = this.client.evaluateFlag(
      'exp_pricing_packaging_engine',
      params.identityId,
      { ...traits, seat_count: seats },
      { recordExposure: true }
    );

    const isUsageSlider = evaluated.variant_key === 'variant_usage_slider';
    const monthlyPrice = isUsageSlider
      ? Math.round(seats * 8.15 + 45)
      : seats >= 25
      ? 499
      : seats >= 8
      ? 149
      : 49;
    const annualAcv = isUsageSlider ? Math.round(seats * 98) : monthlyPrice * 12;
    const hoursSaved = seats * 18;
    const dollarValueSaved = hoursSaved * 85;
    const roiMultiple = Number((dollarValueSaved / Math.max(1, annualAcv)).toFixed(1));

    const tracked: string[] = [];
    if (params.commitUpgrade) {
      this.client.trackEvent('plan_upgrade_completed', {
        identityId: params.identityId,
        traits: { ...traits, seat_count: seats },
        value: 1,
        featureName: 'exp_pricing_packaging_engine',
      });
      this.client.trackEvent('acv_committed_usd', {
        identityId: params.identityId,
        traits: { ...traits, seat_count: seats },
        value: annualAcv,
        featureName: 'exp_pricing_packaging_engine',
      });
      tracked.push('plan_upgrade_completed (val=1)', `acv_committed_usd (val=$${annualAcv})`);
    }

    return {
      quote_id: `QTE-${++this.orderSeq}`,
      identity_id: params.identityId,
      evaluated_flag: evaluated,
      pricing_model: isUsageSlider
        ? 'Usage-Anchored Interactive ROI Calculator'
        : 'Static 3-Tier Subscription Matrix',
      requested_seats: seats,
      monthly_price_usd: monthlyPrice,
      annual_acv_usd: annualAcv,
      estimated_eng_hours_saved_yr: hoursSaved,
      estimated_roi_multiple: roiMultiple,
      upgrade_committed: Boolean(params.commitUpgrade),
      tracked_events: tracked,
      executed_at: new Date().toISOString(),
    };
  }

  /**
   * Executes the feature-flagged AI Concierge Routing Strategy (`exp_ai_concierge_strategy`).
   */
  public executeAiConcierge(params: {
    identityId: string;
    traits?: Record<string, string | number | boolean>;
    query?: string;
    convertRecommendation?: boolean;
    simulateLatencySpike?: boolean;
  }): AiConciergeExecutionResponse {
    const traits = params.traits || {};
    const evaluated = this.client.evaluateFlag(
      'exp_ai_concierge_strategy',
      params.identityId,
      traits,
      { recordExposure: true }
    );

    const modelTier = String(evaluated.config_payload.model_tier || 'flagr-standard-rag-v1');
    const strategy = String(evaluated.config_payload.system_strategy || 'helpful_faq');

    let latencyMs = 312;
    let headline =
      'Standard FAQ Answer: Both Growth and Enterprise tiers support multi-region edge flag evaluation.';
    let matrix = [
      { tier: 'Growth', throughput: '25k req/s', edge_eval_p99: '2.4ms', fit_score: '84%' },
    ];

    if (evaluated.variant_key === 'variant_a_spec_matrix') {
      latencyMs = 278;
      headline =
        'Deterministic Workload Spec Match: Growth Cluster + Local Environment Document Evaluation achieves 1.8ms p99 at 40k req/s.';
      matrix = [
        { tier: 'Starter', throughput: '5k req/s', edge_eval_p99: '4.1ms', fit_score: '42%' },
        {
          tier: 'Growth Cluster (Recommended)',
          throughput: '45k req/s',
          edge_eval_p99: '1.8ms',
          fit_score: '98%',
        },
        { tier: 'Enterprise Dedicated', throughput: '250k req/s', edge_eval_p99: '0.9ms', fit_score: '91%' },
      ];
    } else if (evaluated.variant_key === 'variant_b_aggressive_upsell') {
      latencyMs = params.simulateLatencySpike ? 1390 : 580;
      headline =
        'Deep Upsell Reasoner: We strongly recommend upgrading to Dedicated Multi-Region Enterprise ($1,499/mo) + Custom Tamper-Proof Audit Add-On.';
      matrix = [
        {
          tier: 'Enterprise Multi-Region Upsell',
          throughput: '250k req/s',
          edge_eval_p99: '0.9ms',
          fit_score: '74%',
        },
      ];
    }

    if (params.simulateLatencySpike) {
      latencyMs = 1420;
    }

    const slaBreached = latencyMs > 850;
    const tracked: string[] = [];

    this.client.trackEvent('response_latency_ms', {
      identityId: params.identityId,
      traits,
      value: latencyMs,
      featureName: 'exp_ai_concierge_strategy',
    });
    tracked.push(`response_latency_ms (val=${latencyMs}ms)`);

    if (slaBreached) {
      this.client.trackEvent('concierge_timeout_or_error', {
        identityId: params.identityId,
        traits,
        value: 1,
        featureName: 'exp_ai_concierge_strategy',
      });
      tracked.push('concierge_timeout_or_error (val=1)');
    } else if (params.convertRecommendation) {
      this.client.trackEvent('concierge_assisted_conversion', {
        identityId: params.identityId,
        traits,
        value: 1,
        featureName: 'exp_ai_concierge_strategy',
      });
      tracked.push('concierge_assisted_conversion (val=1)');
    }

    return {
      request_id: `REQ-${++this.orderSeq}`,
      identity_id: params.identityId,
      evaluated_flag: evaluated,
      model_tier: modelTier,
      strategy_executed: strategy,
      measured_latency_ms: latencyMs,
      sla_breached: slaBreached,
      recommendation_headline: headline,
      spec_matrix: matrix,
      converted: Boolean(params.convertRecommendation && !slaBreached),
      tracked_events: tracked,
      executed_at: new Date().toISOString(),
    };
  }
}
