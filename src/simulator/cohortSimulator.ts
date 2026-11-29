import { ExperimentBackend } from '../flagsmith/flagsmithClient.js';
import type { CommerceExecutionService } from '../services/commerceService.js';

type Traits = Record<string, string | number | boolean>;

/**
 * Simulated visitors. The hackathon allows simulated traffic, and this is where it comes from.
 *
 * Only the visitors' behaviour is simulated (how likely each arm is to convert and how much they
 * spend). Which arm a visitor gets is decided by Flagsmith: every visitor is a real identity
 * evaluated through the Flagsmith SDK, and every conversion is a real event sent to Flagsmith.
 *
 * The AI concierge is not simulated. A visitor who opens it asks one of the questions below, a
 * real model answers through the storefront's own code path, and the latency Flagsmith receives
 * is the time that call took.
 */
const QUESTIONS = [
  'Which plan fits a team of 12 engineers that needs an uptime guarantee?',
  'We are 4 people today and expect to be 30 within a year. Where should we start?',
  'What does the Enterprise plan cost per year, and what do the add-ons add to it?',
  'Is the edge cache pack worth it for a team of 9?',
  'We need the cheapest option for a 6 person team. What is it?',
  'Our team has 40 engineers. Which plan and add-ons do you suggest?',
];
export class PersonaCohortSimulator {
  private sessionCounter = 0;
  private riskyDrawerVisits = 0;
  private prngState = 20261128;
  /** Makes identities unique across server restarts and experiment rounds. */
  private readonly runTag = Date.now().toString(36);

  /**
   * @param commerce The storefront service. Needed for the AI concierge, which is only exercised
   *                 when a model is configured.
   */
  constructor(
    private readonly backend: ExperimentBackend,
    private readonly commerce: CommerceExecutionService | null = null,
    private readonly concurrency = 8,
    private readonly conciergeConcurrency = 8
  ) {}

  private nextRand(): number {
    let t = (this.prngState += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private isRunning(featureName: string): boolean {
    return this.backend.getExperimentByFeature(featureName)?.status === 'RUNNING';
  }

  /**
   * Sends `count` simulated visitors through every running experiment (or only `targetFeature`),
   * then flushes the SDK's event buffer so Flagsmith has everything.
   */
  public async runCohortBatch(
    count = 150,
    options: { targetFeature?: string; everyoneAsksConcierge?: boolean; riskyWinner?: boolean } = {}
  ): Promise<{ sessionsProcessed: number; exposuresRecorded: number; eventsTracked: number; conciergeCalls: number }> {
    const startExposures = this.backend.getExposures().length;
    const startEvents = this.backend.getTrackedEvents().length;

    const wants = (feature: string) =>
      (!options.targetFeature || options.targetFeature === feature) && this.isRunning(feature);
    const runCheckout = wants('exp_checkout_architecture');
    const runPricing = wants('exp_pricing_packaging_engine');
    const runConcierge = wants('exp_ai_concierge_strategy') && Boolean(this.commerce?.conciergeAvailable);

    // Model calls take seconds, so they run beside the visits with their own limit.
    const conciergeQueue: Array<() => Promise<void>> = [];
    let conciergeFailures = 0;

    const tiers = ['starter', 'growth', 'enterprise'] as const;
    const regions = ['NA', 'EU', 'APAC'] as const;
    const devices = ['desktop', 'mobile'] as const;

    const visit = async (): Promise<void> => {
      const n = ++this.sessionCounter;
      const tier = tiers[n % 3];
      const region = regions[(n * 7) % 3];
      const device = devices[(n * 13) % 2 === 0 ? 0 : 1];
      const seatCount = tier === 'enterprise' ? 10 + (n % 20) : tier === 'growth' ? 8 : 2;
      const identityId = `sim_${this.runTag}_${tier.slice(0, 3)}_${region.toLowerCase()}_${n}`;
      const traits: Traits = {
        plan_tier: tier,
        geo_region: region,
        device_type: device,
        seat_count: seatCount,
      };

      if (runCheckout) {
        const flag = await this.backend.evaluateFlag('exp_checkout_architecture', identityId, traits);
        let convProb = 0.21;
        let baseAov = 118;
        let stepsCount = 3;
        let errorProb = 0.006;
        if (flag.variant_key === 'variant_a_ai_drawer') {
          convProb = 0.385;
          baseAov = 168;
          stepsCount = 5;
          errorProb = 0.004;
        } else if (flag.variant_key === 'variant_b_one_click_trust') {
          convProb = 0.275;
          baseAov = 136;
          stepsCount = 4;
          errorProb = 0.007;
        }

        const track = (event: string, value: number) =>
          this.backend.trackEvent(event, { identityId, traits, value, featureName: 'exp_checkout_architecture' });

        for (let s = 0; s < stepsCount; s++) {
          if (this.nextRand() < 0.72) track('checkout_steps_interacted', 1);
        }
        // The "risky winner" scenario: the drawer still sells best, but exactly one in twenty-five of
        // its payments fails. That is under the 4.5% limit and well above control, which is the
        // kind of evidence the autopilot's model is there to weigh.
        const riskyFailure =
          options.riskyWinner && flag.variant_key === 'variant_a_ai_drawer' && ++this.riskyDrawerVisits % 25 === 0;
        if (riskyFailure || (!options.riskyWinner && this.nextRand() < errorProb)) {
          track('checkout_error_triggered', 1);
        } else if (this.nextRand() < convProb) {
          const jitter = (this.nextRand() - 0.5) * 36;
          track('checkout_completed', 1);
          track('order_revenue_usd', Number(Math.max(49, baseAov + jitter).toFixed(2)));
        }
      }

      if (runPricing) {
        const flag = await this.backend.evaluateFlag('exp_pricing_packaging_engine', identityId, traits);
        const isSlider = flag.variant_key === 'variant_usage_slider';
        const upgradeProb = isSlider ? 0.335 : 0.18;
        const baseAcv = isSlider ? 2490 : 1788;
        if (this.nextRand() < upgradeProb) {
          const acv = Number(
            (baseAcv * (tier === 'enterprise' ? 1.8 : 1.0) + (this.nextRand() - 0.5) * 320).toFixed(2)
          );
          this.backend.trackEvent('plan_upgrade_completed', {
            identityId,
            traits,
            value: 1,
            featureName: 'exp_pricing_packaging_engine',
          });
          this.backend.trackEvent('acv_committed_usd', {
            identityId,
            traits,
            value: acv,
            featureName: 'exp_pricing_packaging_engine',
          });
        }
      }

      // About one visitor in three opens the concierge; in a fault test, all of them do.
      if (runConcierge && (options.everyoneAsksConcierge || n % 3 === 0)) {
        // Whether this visitor would act on a good answer is simulated behaviour; whether they
        // get one, and how long it takes, is not.
        const peek = await this.backend.evaluateFlag('exp_ai_concierge_strategy', identityId, traits, {
          recordExposure: false,
        });
        const convProb =
          peek.variant_key === 'variant_a_spec_matrix' ? 0.395 : peek.variant_key === 'variant_b_aggressive_upsell' ? 0.25 : 0.22;
        const wouldConvert = this.nextRand() < convProb;
        const query = QUESTIONS[n % QUESTIONS.length];
        conciergeQueue.push(async () => {
          await this.commerce!
            .executeAiConcierge({ identityId, traits, query, convertRecommendation: wouldConvert })
            .catch((err) => {
              // A visitor Flagsmith could not evaluate is lost, not invented: say so.
              conciergeFailures++;
              console.warn(`[simulator] concierge visit failed for ${identityId}: ${err instanceof Error ? err.message : err}`);
            });
        });
      }
    };

    let started = 0;
    const worker = async (): Promise<void> => {
      while (started < count) {
        started++;
        await visit();
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, count) }, worker));

    let next = 0;
    const conciergeWorker = async (): Promise<void> => {
      while (next < conciergeQueue.length) await conciergeQueue[next++]();
    };
    await Promise.all(Array.from({ length: Math.min(this.conciergeConcurrency, conciergeQueue.length) }, conciergeWorker));
    await this.backend.flushEvents();

    return {
      sessionsProcessed: count,
      conciergeCalls: conciergeQueue.length - conciergeFailures,
      exposuresRecorded: this.backend.getExposures().length - startExposures,
      eventsTracked: this.backend.getTrackedEvents().length - startEvents,
    };
  }

  /**
   * A real regression, controlled by a flag: turns `flagr_concierge_fault` on in Flagsmith, sends
   * a wave of visitors who all ask the concierge, then turns the flag off again. While it is on,
   * the upsell agent waits before every model call, so the visitors Flagsmith assigns to
   * `variant_b_aggressive_upsell` get slow answers and timeouts that are measured, not invented.
   *
   * With the default delay the answers time out and the guardrail is crossed. A smaller `delayMs`
   * slows the arm without breaking it, which leaves the decision to the sentinel's model.
   */
  public async injectVariantBGuardrailBreach(sessions = 60, delayMs?: number): Promise<{
    sessionsInjected: number;
    conciergeCalls: number;
    targetVariant: string;
    featureName: string;
    faultFlag: { enabled_exit_code: number; disabled_exit_code: number };
  }> {
    if (!this.commerce?.conciergeAvailable) {
      throw new Error('The fault test needs the AI concierge, which needs OG_COMPUTE_API_KEY in .env.');
    }
    const on = await this.backend.setConciergeFault(true, delayMs);
    if (on.exit_code !== 0) throw new Error(`Could not turn the fault flag on: ${on.stderr || on.stdout}`);
    let stats;
    let off;
    try {
      stats = await this.runCohortBatch(sessions, {
        targetFeature: 'exp_ai_concierge_strategy',
        everyoneAsksConcierge: true,
      });
    } finally {
      off = await this.backend.setConciergeFault(false);
    }
    return {
      sessionsInjected: stats.sessionsProcessed,
      conciergeCalls: stats.conciergeCalls,
      targetVariant: 'variant_b_aggressive_upsell',
      featureName: 'exp_ai_concierge_strategy',
      faultFlag: { enabled_exit_code: on.exit_code, disabled_exit_code: off.exit_code },
    };
  }
}
