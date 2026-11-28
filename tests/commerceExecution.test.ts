import { describe, it, expect, beforeEach } from 'vitest';
import { FlagsmithEngineClient } from '../src/flagsmith/flagsmithClient.js';
import { CommerceExecutionService } from '../src/services/commerceService.js';

describe('CommerceExecutionService — Feature-Flagged Checkout, Pricing & AI Concierge Pipelines', () => {
  let client: FlagsmithEngineClient;
  let commerce: CommerceExecutionService;

  beforeEach(() => {
    client = new FlagsmithEngineClient();
    commerce = new CommerceExecutionService(client);
  });

  it('1. executes AI Express Drawer checkout pipeline with 12% Smart-Bundle discount for VIP segment', () => {
    const res = commerce.executeCheckout({
      identityId: 'usr_vip_checkout_01',
      traits: { vip_fast_track: true, plan_tier: 'growth' },
      includeAiBundle: true,
    });

    expect(res.status).toBe('COMPLETED');
    expect(res.evaluated_flag.variant_key).toBe('variant_a_ai_drawer');
    expect(res.evaluated_flag.allocation_reason).toBe('SEGMENT_OVERRIDE');
    expect(res.pipeline_executed).toBe('ai_express_drawer_single_pass');
    expect(res.discount_applied_pct).toBe(12);
    expect(res.line_items.length).toBe(2);
    // (124 + 68) * 0.88 = 168.96
    expect(res.total_charged_usd).toBe(168.96);
  });

  it('2. records checkout_error_triggered guardrail telemetry on payment validation fault', () => {
    const res = commerce.executeCheckout({
      identityId: 'usr_fault_test_02',
      traits: { plan_tier: 'starter' },
      simulatePaymentFault: true,
    });

    expect(res.status).toBe('PAYMENT_VALIDATION_ERROR');
    expect(res.total_charged_usd).toBe(0);
    const errEvents = client
      .getTrackedEvents()
      .filter((e) => e.event_name === 'checkout_error_triggered');
    expect(errEvents.length).toBe(1);
    expect(errEvents[0].identity_id).toBe('usr_fault_test_02');
  });

  it('3. routes Enterprise >= 25 seat identities to Usage-Anchored ROI Calculator and tracks ACV upgrade', () => {
    const quote = commerce.executePricingQuote({
      identityId: 'usr_ent_40_seats',
      traits: { plan_tier: 'enterprise', seat_count: 40 },
      requestedSeats: 40,
      commitUpgrade: true,
    });

    expect(quote.evaluated_flag.variant_key).toBe('variant_usage_slider');
    expect(quote.evaluated_flag.matched_segment).toBe('enterprise_high_seat_segment');
    expect(quote.annual_acv_usd).toBe(3920);
    expect(quote.estimated_eng_hours_saved_yr).toBe(720);
    expect(quote.upgrade_committed).toBe(true);

    const acvEvents = client
      .getTrackedEvents()
      .filter((e) => e.event_name === 'acv_committed_usd');
    expect(acvEvents.length).toBe(1);
    expect(acvEvents[0].value).toBe(3920);
  });

  it('4. executes AI Concierge recommendation and tracks response_latency_ms + conversion', () => {
    const res = commerce.executeAiConcierge({
      identityId: 'usr_concierge_healthy_01',
      traits: { plan_tier: 'growth' },
      convertRecommendation: true,
      simulateLatencySpike: false,
    });

    expect(res.sla_breached).toBe(false);
    expect(res.measured_latency_ms).toBeLessThan(850);
    expect(res.converted).toBe(true);
    expect(res.tracked_events).toContain('concierge_assisted_conversion (val=1)');
  });

  it('5. flags SLA breach and records concierge_timeout_or_error when latency exceeds 850ms guardrail', () => {
    const res = commerce.executeAiConcierge({
      identityId: 'usr_concierge_spike_02',
      traits: { plan_tier: 'growth' },
      convertRecommendation: true,
      simulateLatencySpike: true,
    });

    expect(res.sla_breached).toBe(true);
    expect(res.measured_latency_ms).toBeGreaterThan(850);
    expect(res.converted).toBe(false);
    expect(res.tracked_events).toContain('concierge_timeout_or_error (val=1)');
  });
});
