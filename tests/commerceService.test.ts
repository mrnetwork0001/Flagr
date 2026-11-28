import { beforeEach, describe, expect, it } from 'vitest';
import { CommerceExecutionService } from '../src/services/commerceService.js';
import { InMemoryExperimentBackend } from './helpers/inMemoryBackend.js';
import { ModelCallError, type ModelClient } from '../src/ai/ogCompute.js';

describe('storefront code paths behind the experiment flags', () => {
  let backend: InMemoryExperimentBackend;
  let commerce: CommerceExecutionService;

  beforeEach(() => {
    backend = new InMemoryExperimentBackend();
    commerce = new CommerceExecutionService(backend);
  });

  const eventsFor = (identityId: string) =>
    backend.getTrackedEvents().filter((e) => e.identity_id === identityId).map((e) => e.event_name);

  it('runs the express drawer checkout with the bundle discount from the arm config', async () => {
    backend.assign('exp_checkout_architecture', 'buyer-a', 'variant_a_ai_drawer');
    const order = await commerce.executeCheckout({ identityId: 'buyer-a' });

    expect(order.status).toBe('COMPLETED');
    expect(order.pipeline_executed).toBe('ai_express_drawer_single_pass');
    expect(order.discount_applied_pct).toBe(12);
    expect(order.line_items.map((l) => l.sku)).toContain('EDGE-CACHE-AI');
    expect(order.total_charged_usd).toBeCloseTo((124 + 68) * 0.88, 2);
    expect(eventsFor('buyer-a')).toEqual(['checkout_steps_interacted', 'checkout_completed', 'order_revenue_usd']);
  });

  it('runs the three-step checkout for control, with no discount', async () => {
    backend.assign('exp_checkout_architecture', 'buyer-c', 'control_three_step');
    const order = await commerce.executeCheckout({ identityId: 'buyer-c' });

    expect(order.pipeline_executed).toBe('three_step_sequential_pipeline');
    expect(order.validation_steps_run).toHaveLength(3);
    expect(order.discount_applied_pct).toBe(0);
    expect(order.total_charged_usd).toBe(124);
  });

  it('records a guardrail event, and no revenue, when payment fails', async () => {
    backend.assign('exp_checkout_architecture', 'buyer-f', 'variant_b_one_click_trust');
    const order = await commerce.executeCheckout({ identityId: 'buyer-f', simulatePaymentFault: true });

    expect(order.status).toBe('PAYMENT_VALIDATION_ERROR');
    expect(order.total_charged_usd).toBe(0);
    expect(eventsFor('buyer-f')).toEqual(['checkout_error_triggered']);
  });

  it('prices by usage for the slider arm and commits ACV only on upgrade', async () => {
    backend.assign('exp_pricing_packaging_engine', 'team-1', 'variant_usage_slider');
    const quote = await commerce.executePricingQuote({ identityId: 'team-1', requestedSeats: 40 });
    expect(quote.pricing_model).toContain('Usage-Anchored');
    expect(quote.annual_acv_usd).toBe(40 * 98);
    expect(eventsFor('team-1')).toEqual([]);

    await commerce.executePricingQuote({ identityId: 'team-1', requestedSeats: 40, commitUpgrade: true });
    expect(eventsFor('team-1')).toEqual(['plan_upgrade_completed', 'acv_committed_usd']);
  });

  /** A stand-in for the model: answers after `delayMs`, or never within the caller's timeout. */
  const fakeModel = (delayMs: number): ModelClient => ({
    model: 'test-model',
    provider: 'test',
    async complete(call) {
      if (delayMs >= call.timeoutMs) {
        await new Promise((r) => setTimeout(r, call.timeoutMs));
        throw new ModelCallError('No answer in time.', 'timeout', call.timeoutMs);
      }
      await new Promise((r) => setTimeout(r, delayMs));
      return { text: `answer to: ${call.user}`, model: 'test-model', latency_ms: delayMs, input_tokens: 10, output_tokens: 5 };
    },
  });

  it('refuses to run the concierge without a model instead of inventing an answer', async () => {
    await expect(commerce.executeAiConcierge({ identityId: 'asker-0' })).rejects.toThrow(/needs a model/);
    expect(backend.getExposures()).toHaveLength(0);
  });

  it('sends the measured latency of a real answer, and the conversion', async () => {
    const withModel = new CommerceExecutionService(backend, fakeModel(30), 200);
    backend.assign('exp_ai_concierge_strategy', 'asker-1', 'variant_a_spec_matrix');
    const ok = await withModel.executeAiConcierge({ identityId: 'asker-1', query: 'Which plan?', convertRecommendation: true });

    expect(ok.status).toBe('ANSWERED');
    expect(ok.answer).toBe('answer to: Which plan?');
    expect(ok.strategy_executed).toBe('deterministic_spec_matrix');
    expect(ok.measured_latency_ms).toBeGreaterThanOrEqual(25);
    expect(ok.converted).toBe(true);
    expect(eventsFor('asker-1')).toEqual(['response_latency_ms', 'concierge_assisted_conversion']);
    const sent = backend.getTrackedEvents().find((e) => e.identity_id === 'asker-1' && e.event_name === 'response_latency_ms');
    expect(sent?.value).toBe(ok.measured_latency_ms);
  });

  it('delays only the upsell arm while the fault flag is on, and records the timeout', async () => {
    const withModel = new CommerceExecutionService(backend, fakeModel(30), 120);
    backend.faultDelayMs = 200; // longer than the 120 ms budget

    backend.assign('exp_ai_concierge_strategy', 'asker-2', 'variant_b_aggressive_upsell');
    const slow = await withModel.executeAiConcierge({ identityId: 'asker-2', convertRecommendation: true });
    expect(slow.status).toBe('TIMEOUT');
    expect(slow.answer).toBeNull();
    expect(slow.fault_delay_ms).toBe(200);
    expect(slow.measured_latency_ms).toBeGreaterThanOrEqual(115);
    expect(slow.converted).toBe(false);
    expect(eventsFor('asker-2')).toEqual(['response_latency_ms', 'concierge_timeout_or_error']);

    backend.assign('exp_ai_concierge_strategy', 'asker-3', 'control_generic_rag');
    const fine = await withModel.executeAiConcierge({ identityId: 'asker-3' });
    expect(fine.status).toBe('ANSWERED');
    expect(fine.fault_delay_ms).toBe(0);
  });

  it('records a timeout when the model itself is too slow', async () => {
    const withModel = new CommerceExecutionService(backend, fakeModel(500), 80);
    backend.assign('exp_ai_concierge_strategy', 'asker-4', 'control_generic_rag');
    const slow = await withModel.executeAiConcierge({ identityId: 'asker-4' });
    expect(slow.status).toBe('TIMEOUT');
    expect(eventsFor('asker-4')).toEqual(['response_latency_ms', 'concierge_timeout_or_error']);
  });
});
