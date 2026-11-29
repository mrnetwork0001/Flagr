import { FlagsmithExperimentDefinition } from './types.js';

/**
 * The experiment catalog: what Flagr asks Flagsmith to run.
 *
 * This file is the single source of truth for `npm run flagsmith:bootstrap`, which creates each
 * entry in Flagsmith with the real CLI: a multivariate flag whose value is the control arm's
 * remote config, one keyed variant per challenger, one Flagsmith metric per metric below, and an
 * experiment that splits traffic by the weights given here. Nothing in this file is evaluated
 * locally: assignment, exposure and results all come from Flagsmith.
 */

export interface CatalogVariant {
  /** Flagsmith variant key. The control arm is the flag's own value, reported by Flagsmith as `control`. */
  key: string;
  label: string;
  description: string;
  /** Share of experiment traffic, in percent. All arms of a feature sum to 100. */
  weight: number;
  /** Remote config for this arm. Stored in Flagsmith as the flag (or variant) value, as JSON. */
  config: Record<string, unknown>;
}

export interface CatalogFeature {
  feature_name: string;
  description: string;
  control: CatalogVariant;
  variants: CatalogVariant[];
}

/**
 * A plain on/off flag that arms the guardrail sentinel. Turn it off in Flagsmith and the sentinel
 * keeps reporting breaches but stops acting on them.
 */
export const SENTINEL_FLAG = 'flagr_sentinel_armed';

/** The variant key Flagsmith uses for the control arm in exposures and results. */
export const FLAGSMITH_CONTROL_KEY = 'control';

/**
 * A plain on/off flag whose value is a delay in milliseconds. While it is on, the upsell agent
 * waits that long before every answer: a real, flag-controlled fault for the sentinel to catch.
 */
export const FAULT_FLAG = 'flagr_concierge_fault';
export const FAULT_DELAY_MS = 18_000;
/**
 * A concierge answer slower than this is abandoned and counted as a timeout. Model latency has a
 * long tail (answers of 10 to 15 seconds were measured on slow days), so the budget is generous;
 * the default fault delay uses most of it, which makes the faulted arm time out for real.
 */
export const CONCIERGE_TIMEOUT_MS = 20_000;

export const FEATURE_CATALOG: CatalogFeature[] = [
  {
    feature_name: 'exp_checkout_architecture',
    description:
      'Checkout architecture: classic 3-step form vs AI-guided express drawer vs one-click social-proof pay.',
    control: {
      key: 'control_three_step',
      label: 'Control: 3-Step Form Checkout',
      description: 'Baseline sequential Shipping -> Billing -> Final Review checkout form.',
      weight: 34,
      config: {
        layout: 'multi_step_form',
        steps: 3,
        cta_text: 'Continue to Billing',
        express_autofill: false,
        dynamic_bundle_discount_pct: 0,
        trust_telemetry_badge: false,
        accent_theme: 'slate',
      },
    },
    variants: [
      {
        key: 'variant_a_ai_drawer',
        label: 'Variant A: AI-Guided Express Drawer',
        description:
          'Single-drawer express checkout with an AI smart-bundle recommendation and 1-tap identity autofill.',
        weight: 33,
        config: {
          layout: 'ai_express_drawer',
          steps: 1,
          cta_text: 'Instant Complete with AI Bundle',
          express_autofill: true,
          dynamic_bundle_discount_pct: 12,
          trust_telemetry_badge: true,
          accent_theme: 'indigo',
        },
      },
      {
        key: 'variant_b_one_click_trust',
        label: 'Variant B: One-Click Social-Proof Pay',
        description: 'One-click wallet pay with peer purchase proof and an SLA protection badge.',
        weight: 33,
        config: {
          layout: 'one_click_trust_pay',
          steps: 1,
          cta_text: '1-Click Instant Authorize',
          express_autofill: true,
          dynamic_bundle_discount_pct: 5,
          trust_telemetry_badge: true,
          accent_theme: 'emerald',
        },
      },
    ],
  },
  {
    feature_name: 'exp_pricing_packaging_engine',
    description: 'Pricing page: static 3-tier cards vs interactive usage-anchored ROI calculator.',
    control: {
      key: 'control_tier_cards',
      label: 'Control: Static 3-Tier Cards',
      description: 'Starter ($49), Growth ($149) and Enterprise ($499) static comparison matrix.',
      weight: 50,
      config: {
        pricing_ui: 'static_tier_matrix',
        annual_default: false,
        roi_estimator: false,
        base_growth_price_usd: 149,
        highlight_badge: 'Most Popular',
      },
    },
    variants: [
      {
        key: 'variant_usage_slider',
        label: 'Variant A: Usage-Anchored ROI Slider',
        description: 'Interactive seat slider with a live engineering-hours-saved ROI estimate.',
        weight: 50,
        config: {
          pricing_ui: 'interactive_usage_roi_slider',
          annual_default: true,
          roi_estimator: true,
          base_growth_price_usd: 189,
          highlight_badge: 'Guaranteed 4.2x ROI',
        },
      },
    ],
  },
  {
    feature_name: 'exp_ai_concierge_strategy',
    description:
      'AI concierge routing: generic RAG vs spec-matrix architect agent vs heavy upsell agent (guardrail monitored).',
    control: {
      key: 'control_generic_rag',
      label: 'Control: Standard RAG Assistant',
      description: 'Baseline conversational FAQ assistant with standard product lookup.',
      weight: 34,
      config: {
        model_tier: 'flagr-standard-rag-v1',
        system_strategy: 'helpful_faq',
        expected_latency_ms: 310,
        auto_inject_coupon: false,
        spec_comparison_table: false,
      },
    },
    variants: [
      {
        key: 'variant_a_spec_matrix',
        label: 'Variant A: Spec-Matrix Architect Agent',
        description: 'Deterministic workload-to-tier comparison matrix with latency and throughput benchmarks.',
        weight: 33,
        config: {
          model_tier: 'flagr-spec-architect-v2',
          system_strategy: 'deterministic_spec_matrix',
          expected_latency_ms: 285,
          auto_inject_coupon: false,
          spec_comparison_table: true,
        },
      },
      {
        key: 'variant_b_aggressive_upsell',
        label: 'Variant B: Heavy Reasoning Upsell Agent',
        description: 'Multi-step upsell prompt that pushes high-margin add-ons (watched for latency and errors).',
        weight: 33,
        config: {
          model_tier: 'flagr-deep-upsell-reasoner',
          system_strategy: 'aggressive_multi_step_upsell',
          expected_latency_ms: 520,
          auto_inject_coupon: true,
          spec_comparison_table: false,
        },
      },
    ],
  },
];

export function getCatalogFeature(featureName: string): CatalogFeature | undefined {
  return FEATURE_CATALOG.find((f) => f.feature_name === featureName);
}

/** All arms of a feature, control first. */
export function getCatalogArms(featureName: string): CatalogVariant[] {
  const feature = getCatalogFeature(featureName);
  return feature ? [feature.control, ...feature.variants] : [];
}

export function createDefaultExperiments(): FlagsmithExperimentDefinition[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'exp-01-checkout',
      feature_name: 'exp_checkout_architecture',
      title: 'Checkout: form, express drawer or one-click pay',
      hypothesis:
        'Replacing the three-step checkout form with an AI-guided express drawer or with one-click pay raises the purchase rate and the average order value, without pushing payment errors past 4.5%.',
      surface: 'CHECKOUT_FLOW',
      status: 'NOT_STARTED',
      control_variant_key: 'control_three_step',
      min_sample_size_per_arm: 60,
      win_probability_threshold: 95.0,
      created_at: now,
      updated_at: now,
      metrics: [
        {
          id: 'm_checkout_completed',
          event_name: 'checkout_completed',
          label: 'Purchase rate',
          unit: '%',
          aggregation: 'OCCURRENCE',
          direction: 'INCREASE',
          role: 'PRIMARY',
          description: 'Percentage of exposed identities completing a verified purchase (event `checkout_completed`).',
        },
        {
          id: 'm_order_revenue_mean',
          event_name: 'order_revenue_usd',
          label: 'Average order value',
          unit: '$',
          aggregation: 'MEAN',
          direction: 'INCREASE',
          role: 'SECONDARY',
          description: 'Mean USD revenue per exposed checkout session (event `order_revenue_usd`, with a value).',
        },
        {
          id: 'm_order_revenue_sum',
          event_name: 'order_revenue_usd',
          label: 'Revenue',
          unit: '$',
          aggregation: 'SUM',
          direction: 'INCREASE',
          role: 'SECONDARY',
          description: 'Cumulative USD order value generated across each variant cohort.',
        },
        {
          id: 'm_checkout_steps_count',
          event_name: 'checkout_steps_interacted',
          label: 'Steps per visitor',
          unit: 'events',
          aggregation: 'COUNT',
          direction: 'INCREASE',
          role: 'SECONDARY',
          description: 'Total micro-step interaction count tracked per variant arm.',
        },
        {
          id: 'm_checkout_error_rate',
          event_name: 'checkout_error_triggered',
          label: 'Payment errors',
          unit: '%',
          aggregation: 'OCCURRENCE',
          direction: 'DECREASE',
          role: 'GUARDRAIL',
          guardrail_threshold: 4.5,
          description: 'Guardrail metric: payment validation or timeout errors must remain below 4.5% of exposed identities.',
        },
      ],
    },
    {
      id: 'exp-02-pricing',
      feature_name: 'exp_pricing_packaging_engine',
      title: 'Pricing: tier cards or usage slider',
      hypothesis:
        'Showing a usage slider with a return-on-investment estimate, instead of three fixed tier cards, raises the share of visitors who upgrade and the contract value they commit to.',
      surface: 'PRICING_ENGINE',
      status: 'NOT_STARTED',
      control_variant_key: 'control_tier_cards',
      min_sample_size_per_arm: 60,
      win_probability_threshold: 95.0,
      created_at: now,
      updated_at: now,
      metrics: [
        {
          id: 'm_plan_upgrade_completed',
          event_name: 'plan_upgrade_completed',
          label: 'Upgrade rate',
          unit: '%',
          aggregation: 'OCCURRENCE',
          direction: 'INCREASE',
          role: 'PRIMARY',
          description: 'Percentage of exposed identities upgrading to a paid Growth or Enterprise subscription.',
        },
        {
          id: 'm_acv_committed_mean',
          event_name: 'acv_committed_usd',
          label: 'Contract value',
          unit: '$',
          aggregation: 'MEAN',
          direction: 'INCREASE',
          role: 'SECONDARY',
          description: 'Mean committed annual contract value per exposed identity.',
        },
      ],
    },
    {
      id: 'exp-03-concierge',
      feature_name: 'exp_ai_concierge_strategy',
      title: 'AI concierge: which agent answers',
      hypothesis:
        'Routing buyers\' technical questions to a spec-matrix agent raises assisted conversions, while mean response latency stays under 12 seconds and timeouts and errors stay under 4.5%.',
      surface: 'AI_CONCIERGE',
      status: 'NOT_STARTED',
      control_variant_key: 'control_generic_rag',
      min_sample_size_per_arm: 60,
      win_probability_threshold: 95.0,
      created_at: now,
      updated_at: now,
      metrics: [
        {
          id: 'm_concierge_conversion',
          event_name: 'concierge_assisted_conversion',
          label: 'Assisted conversions',
          unit: '%',
          aggregation: 'OCCURRENCE',
          direction: 'INCREASE',
          role: 'PRIMARY',
          description: 'Percentage of AI Concierge users who convert after receiving an agent recommendation.',
        },
        {
          id: 'm_response_latency_mean',
          event_name: 'response_latency_ms',
          label: 'Response latency',
          unit: 'ms',
          aggregation: 'MEAN',
          direction: 'DECREASE',
          role: 'GUARDRAIL',
          guardrail_threshold: 12000,
          description: 'Guardrail: mean measured response time of the model call must not exceed 12 seconds.',
        },
        {
          id: 'm_concierge_error_rate',
          event_name: 'concierge_timeout_or_error',
          label: 'Timeouts and errors',
          unit: '%',
          aggregation: 'OCCURRENCE',
          direction: 'DECREASE',
          role: 'GUARDRAIL',
          guardrail_threshold: 4.5,
          description: 'Guardrail: answers that time out or fail must stay under 4.5% of visitors.',
        },
      ],
    },
  ];
}
