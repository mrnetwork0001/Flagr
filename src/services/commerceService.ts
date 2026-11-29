import { ExperimentBackend } from '../flagsmith/flagsmithClient.js';
import { FlagsmithEvaluatedFlag } from '../flagsmith/types.js';
import { CONCIERGE_TIMEOUT_MS } from '../flagsmith/catalog.js';
import { ModelCallError, type ModelClient } from '../ai/ogCompute.js';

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
  /** The prompt strategy this arm's Flagsmith config selected. */
  strategy_executed: string;
  question: string;
  /** The model's answer, or null when it timed out or failed. */
  answer: string | null;
  status: 'ANSWERED' | 'TIMEOUT' | 'ERROR';
  error: string | null;
  /** The model that answered and who served it. */
  model: string;
  provider: string;
  /** Wall-clock time from the question to the answer (or to giving up), measured on the server. */
  measured_latency_ms: number;
  /** Part of that time added by the fault flag in Flagsmith (0 when the flag is off). */
  fault_delay_ms: number;
  output_tokens: number | null;
  sla_breached: boolean;
  converted: boolean;
  tracked_events: string[];
  executed_at: string;
}

/** The demo shop's own catalog: the same plans and add-ons the pricing and checkout code sell. */
const SHOP_FACTS = `Shop catalog (the only facts you may use):
- Starter plan: $49 per month, for teams of up to 7 seats.
- Growth plan: $149 per month, for teams of 8 to 24 seats.
- Enterprise plan: $499 per month, for teams of 25 seats or more.
- Add-on: AI Dedicated Edge Cache Pack, $68.
- Add-on: 99.99% Uptime SLA Guarantee, $21.
If the buyer asks for something the catalog does not state, say so plainly.`;

/**
 * One prompt per arm. The arm's remote config in Flagsmith carries `system_strategy`; this table
 * turns it into what the model is actually asked to do. The upsell strategy asks for more
 * reasoning and a longer answer, so it is slower for a real reason.
 */
// The token limits leave room for the model's own reasoning: a limit that is too tight comes back
// as an empty answer, which is counted as an error like any other failure.
const STRATEGIES: Record<string, { system: string; maxTokens: number }> = {
  helpful_faq: {
    system: `You are the shop's assistant. Answer the buyer's question in at most two short sentences. Plain text.\n\n${SHOP_FACTS}`,
    maxTokens: 700,
  },
  deterministic_spec_matrix: {
    system: `You are the shop's solutions architect. Reply with exactly four lines of plain text: one line per plan as "Plan | price | who it fits", then a last line starting "Best fit:" naming one plan for this buyer and why in a few words.\n\n${SHOP_FACTS}`,
    maxTokens: 900,
  },
  aggressive_multi_step_upsell: {
    system: `You are the shop's senior sales engineer. Work through the buyer's needs in four numbered steps, then recommend the largest plan you can honestly justify together with both add-ons, and close with the total monthly cost. At most 110 words, plain text.\n\n${SHOP_FACTS}`,
    maxTokens: 1000,
  },
};

export const CONCIERGE_SLA_MS = 12_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class CommerceExecutionService {
  private orderSeq = 9000;

  /**
   * @param model Answers the AI concierge's questions. Without one the concierge refuses to run:
   *              Flagr does not make answers or latencies up.
   */
  constructor(
    private readonly client: ExperimentBackend,
    private readonly model: ModelClient | null = null,
    private readonly timeoutMs = CONCIERGE_TIMEOUT_MS
  ) {}

  public get conciergeAvailable(): boolean {
    return this.model !== null;
  }

  /**
   * Runs the checkout pipeline for whichever arm of `exp_checkout_architecture` Flagsmith assigns
   * this identity. The bundle discount and trust badge come from the arm's remote config, which is
   * the flag value stored in Flagsmith. Conversions are sent to Flagsmith as events.
   */
  public async executeCheckout(params: {
    identityId: string;
    traits?: Record<string, string | number | boolean>;
    includeAiBundle?: boolean;
    simulatePaymentFault?: boolean;
  }): Promise<CheckoutExecutionResponse> {
    const traits = params.traits || {};
    const evaluated = await this.client.evaluateFlag(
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

    // Conversion events for this experiment's Flagsmith metrics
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
  public async executePricingQuote(params: {
    identityId: string;
    traits?: Record<string, string | number | boolean>;
    requestedSeats?: number;
    commitUpgrade?: boolean;
  }): Promise<PricingQuoteResponse> {
    const traits = params.traits || {};
    const seats = Math.max(1, Number(params.requestedSeats || traits.seat_count || 15));
    const evaluated = await this.client.evaluateFlag(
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
   * Answers a buyer's question with a real model call, using the prompt strategy of whichever arm
   * of `exp_ai_concierge_strategy` Flagsmith assigns this identity.
   *
   * The latency sent to Flagsmith is the measured wall-clock time of this request. While the
   * `flagr_concierge_fault` flag is on in Flagsmith, the upsell arm really waits before calling
   * the model; an answer that does not arrive within the timeout is abandoned and recorded as a
   * timeout.
   */
  public async executeAiConcierge(params: {
    identityId: string;
    traits?: Record<string, string | number | boolean>;
    query?: string;
    convertRecommendation?: boolean;
  }): Promise<AiConciergeExecutionResponse> {
    if (!this.model) {
      throw new Error(
        'The AI concierge needs a model. Put OG_COMPUTE_API_KEY in .env (see .env.example) and restart Flagr.'
      );
    }
    const traits = params.traits || {};
    const question = (params.query || 'Which plan fits a team of 12 engineers that needs an uptime guarantee?')
      .trim()
      .slice(0, 500);
    const evaluated = await this.client.evaluateFlag(
      'exp_ai_concierge_strategy',
      params.identityId,
      traits,
      { recordExposure: true }
    );

    const strategyKey = String(evaluated.config_payload.system_strategy || 'helpful_faq');
    const strategy = STRATEGIES[strategyKey] || STRATEGIES.helpful_faq;

    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const faultDelay =
      evaluated.variant_key === 'variant_b_aggressive_upsell' ? await this.client.getConciergeFaultDelayMs() : 0;

    let answer: string | null = null;
    let status: AiConciergeExecutionResponse['status'] = 'ANSWERED';
    let error: string | null = null;
    let modelName = this.model.model;
    let outputTokens: number | null = null;

    if (faultDelay > 0) await sleep(Math.min(faultDelay, this.timeoutMs));
    const remaining = this.timeoutMs - elapsed();
    if (remaining <= 0) {
      status = 'TIMEOUT';
      error = `No answer within ${this.timeoutMs} ms.`;
    } else {
      try {
        const reply = await this.model.complete({
          system: strategy.system,
          user: question,
          maxTokens: strategy.maxTokens,
          timeoutMs: remaining,
        });
        answer = reply.text;
        modelName = reply.model;
        outputTokens = reply.output_tokens;
      } catch (err) {
        status = err instanceof ModelCallError && err.kind === 'timeout' ? 'TIMEOUT' : 'ERROR';
        error = status === 'TIMEOUT' ? `No answer within ${this.timeoutMs} ms.` : err instanceof Error ? err.message : String(err);
      }
    }
    const latencyMs = elapsed();
    const tracked: string[] = [];
    if (status !== 'ANSWERED') {
      // Worth seeing on the console: these are real failures, and they move a guardrail.
      console.warn(`[concierge] ${evaluated.variant_key} ${status} after ${latencyMs} ms: ${error}`);
    }

    this.client.trackEvent('response_latency_ms', {
      identityId: params.identityId,
      traits,
      value: latencyMs,
      featureName: 'exp_ai_concierge_strategy',
    });
    tracked.push(`response_latency_ms (val=${latencyMs}ms)`);

    const converted = status === 'ANSWERED' && Boolean(params.convertRecommendation);
    if (status !== 'ANSWERED') {
      this.client.trackEvent('concierge_timeout_or_error', {
        identityId: params.identityId,
        traits,
        value: 1,
        featureName: 'exp_ai_concierge_strategy',
      });
      tracked.push('concierge_timeout_or_error (val=1)');
    } else if (converted) {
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
      strategy_executed: strategyKey,
      question,
      answer,
      status,
      error,
      model: modelName,
      provider: this.model.provider,
      measured_latency_ms: latencyMs,
      fault_delay_ms: faultDelay,
      output_tokens: outputTokens,
      sla_breached: latencyMs > CONCIERGE_SLA_MS,
      converted,
      tracked_events: tracked,
      executed_at: new Date().toISOString(),
    };
  }

  /** Records that a buyer acted on an answer they already received. */
  public recordConciergeConversion(identityId: string, traits: Record<string, string | number | boolean> = {}): void {
    this.client.trackEvent('concierge_assisted_conversion', {
      identityId,
      traits,
      value: 1,
      featureName: 'exp_ai_concierge_strategy',
    });
  }
}
