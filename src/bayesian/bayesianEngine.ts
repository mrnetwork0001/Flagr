import {
  ExperimentBayesianReport,
  FlagsmithEnvironmentDocument,
  FlagsmithExperimentDefinition,
  FlagsmithExposureEvent,
  FlagsmithMetricDefinition,
  FlagsmithTrackedEvent,
  PosteriorDensityPoint,
  SegmentCohortLift,
  VariantMetricStats,
} from '../flagsmith/types.js';

/**
 * Deterministic Mulberry32 PRNG so Bayesian Monte Carlo posterior simulations
 * are 100% reproducible for any given event count state.
 */
class DeterministicPRNG {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  public nextUniform(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public nextStandardNormal(): number {
    let u = 0;
    let v = 0;
    while (u === 0) u = this.nextUniform();
    while (v === 0) v = this.nextUniform();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  /**
   * Marsaglia and Tsang's method for Gamma(alpha, 1)
   */
  public nextGamma(alpha: number): number {
    if (alpha < 1) {
      const u = Math.max(1e-12, this.nextUniform());
      return this.nextGamma(1.0 + alpha) * Math.pow(u, 1.0 / alpha);
    }
    const d = alpha - 1.0 / 3.0;
    const c = 1.0 / Math.sqrt(9.0 * d);
    while (true) {
      let x = 0;
      let v = 0;
      do {
        x = this.nextStandardNormal();
        v = 1.0 + c * x;
      } while (v <= 0);

      v = v * v * v;
      const u = Math.max(1e-12, this.nextUniform());
      if (u < 1.0 - 0.0331 * x * x * x * x) return d * v;
      if (Math.log(u) < 0.5 * x * x + d * (1.0 - v + Math.log(v))) return d * v;
    }
  }

  public nextBeta(alpha: number, beta: number): number {
    const x = this.nextGamma(Math.max(0.5, alpha));
    const y = this.nextGamma(Math.max(0.5, beta));
    if (x + y === 0) return 0.5;
    return x / (x + y);
  }
}

export class BayesianExperimentEngine {
  private readonly monteCarloDraws = 4500;

  /**
   * Computes a complete Bayesian statistical report for an experiment from
   * live Flagsmith exposures and `flagsmith.trackEvent()` records.
   */
  public evaluateExperiment(
    experiment: FlagsmithExperimentDefinition,
    envDoc: FlagsmithEnvironmentDocument,
    exposures: FlagsmithExposureEvent[],
    trackedEvents: FlagsmithTrackedEvent[]
  ): ExperimentBayesianReport {
    const featureState = envDoc.feature_states.find(
      (f) => f.feature.name === experiment.feature_name
    );
    const mvOptions = featureState?.multivariate_feature_state_values || [];

    const expExposures = exposures.filter((e) => e.experiment_id === experiment.id);
    const expEvents = trackedEvents.filter((t) => t.experiment_id === experiment.id);

    // 1. Sample Ratio Mismatch (SRM) Chi-Square Test
    const { chiSquare, pValue, srmDetected } = this.computeSRMTest(
      mvOptions.map((o) => ({
        key: o.key,
        weight: o.default_percentage_allocation,
      })),
      expExposures
    );

    // 2. Evaluate each metric in the experiment
    const metricReports: Record<string, VariantMetricStats[]> = {};
    for (const metric of experiment.metrics) {
      metricReports[metric.id] = this.computeMetricStats(
        experiment,
        metric,
        mvOptions.map((o) => ({
          key: o.key,
          label: o.label,
          weight: o.default_percentage_allocation,
        })),
        expExposures,
        expEvents
      );
    }

    // 3. Determine winning variant & guardrail status
    const primaryMetric =
      experiment.metrics.find((m) => m.role === 'PRIMARY') || experiment.metrics[0];
    const primaryStats = metricReports[primaryMetric.id] || [];

    let guardrailBreachDetails: string | null = null;
    for (const metric of experiment.metrics.filter((m) => m.role === 'GUARDRAIL')) {
      const mStats = metricReports[metric.id] || [];
      for (const vStat of mStats) {
        if (vStat.guardrail_breached && vStat.allocated_weight_pct > 0) {
          guardrailBreachDetails = `Variant "${vStat.variant_key}" breached guardrail "${metric.label}" (${vStat.observed_rate_or_mean.toFixed(2)}${metric.unit} vs threshold ${metric.guardrail_threshold}${metric.unit})`;
          break;
        }
      }
      if (guardrailBreachDetails) break;
    }

    let winningVariantKey: string | null = null;
    let recommendedAction: ExperimentBayesianReport['recommended_action'] = 'CONTINUE_TESTING';

    if (experiment.status === 'PROMOTED_WINNER') {
      const promoted = primaryStats.find((s) => s.allocated_weight_pct === 100);
      winningVariantKey = promoted ? promoted.variant_key : null;
      recommendedAction = 'WINNER_PROMOTED';
    } else if (guardrailBreachDetails) {
      recommendedAction = 'KILL_SWITCH_TRIGGERED';
    } else {
      const controlStat = primaryStats.find(
        (s) => s.variant_key === experiment.control_variant_key
      );
      const activeChallengers = primaryStats.filter(
        (s) =>
          s.variant_key !== experiment.control_variant_key &&
          s.allocated_weight_pct > 0 &&
          !s.guardrail_breached
      );

      const bestChallenger = [...activeChallengers].sort(
        (a, b) => b.chance_to_beat_control_pct - a.chance_to_beat_control_pct
      )[0];

      const minArmSampleMet =
        (controlStat?.exposures || 0) >= experiment.min_sample_size_per_arm &&
        (bestChallenger?.exposures || 0) >= experiment.min_sample_size_per_arm;

      if (
        bestChallenger &&
        minArmSampleMet &&
        bestChallenger.chance_to_beat_control_pct >= experiment.win_probability_threshold &&
        !srmDetected
      ) {
        winningVariantKey = bestChallenger.variant_key;
        recommendedAction = 'READY_FOR_PROMOTION_CR';
      }
    }

    // 4. Segment Cohort Breakdown on Primary Metric
    const segmentCohorts = this.computeSegmentCohorts(
      experiment,
      primaryMetric,
      expExposures,
      expEvents
    );

    return {
      experiment_id: experiment.id,
      feature_name: experiment.feature_name,
      title: experiment.title,
      hypothesis: experiment.hypothesis,
      status: experiment.status,
      total_exposures: expExposures.length,
      total_tracked_events: expEvents.length,
      srm_chi_square: Number(chiSquare.toFixed(4)),
      srm_p_value: Number(pValue.toFixed(4)),
      srm_detected: srmDetected,
      primary_metric_id: primaryMetric.id,
      recommended_action: recommendedAction,
      winning_variant_key: winningVariantKey,
      guardrail_breach_details: guardrailBreachDetails,
      metric_reports: metricReports,
      segment_cohorts: segmentCohorts,
      computed_at: new Date().toISOString(),
    };
  }

  private computeMetricStats(
    experiment: FlagsmithExperimentDefinition,
    metric: FlagsmithMetricDefinition,
    variants: Array<{ key: string; label: string; weight: number }>,
    exposures: FlagsmithExposureEvent[],
    events: FlagsmithTrackedEvent[]
  ): VariantMetricStats[] {
    const metricEvents = events.filter((e) => e.event_name === metric.event_name);
    const seed =
      exposures.length * 131 +
      metricEvents.length * 97 +
      metric.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const prng = new DeterministicPRNG(seed + 17);

    // Gather raw counts and values per variant
    const rawByVariant = variants.map((v) => {
      const vExposures = exposures.filter((e) => e.variant_key === v.key);
      const vEvents = metricEvents.filter((e) => e.variant_key === v.key);
      const uniqueIdentitySet = new Set(vEvents.map((e) => e.identity_id));

      const n = vExposures.length;
      const k = Math.min(n, uniqueIdentitySet.size);
      const totalCount = vEvents.length;
      const sumVal = vEvents.reduce((acc, item) => acc + item.value, 0);

      // Compute per-exposure values for MEAN or per-event values for latency
      const isPerEventMean = metric.unit === 'ms';
      const valuesList: number[] = isPerEventMean
        ? vEvents.map((e) => e.value)
        : vExposures.map((expItem) => {
            const idEvents = vEvents.filter((e) => e.identity_id === expItem.identity_id);
            return idEvents.reduce((acc, e) => acc + e.value, 0);
          });

      const denom = Math.max(1, valuesList.length);
      const meanVal =
        valuesList.length > 0
          ? valuesList.reduce((acc, val) => acc + val, 0) / denom
          : 0;

      let variance = 0;
      if (valuesList.length > 1) {
        variance =
          valuesList.reduce((acc, val) => acc + Math.pow(val - meanVal, 2), 0) /
          (valuesList.length - 1);
      } else {
        variance = Math.max(1, meanVal * 0.15);
      }
      const stdDev = Math.sqrt(Math.max(1e-4, variance));

      let observedMetric = 0;
      if (metric.aggregation === 'OCCURRENCE') {
        observedMetric = n > 0 ? (k / n) * 100 : 0;
      } else if (metric.aggregation === 'MEAN') {
        observedMetric = meanVal;
      } else if (metric.aggregation === 'SUM') {
        observedMetric = sumVal;
      } else {
        // COUNT per exposed identity
        observedMetric = n > 0 ? totalCount / n : 0;
      }

      return {
        key: v.key,
        label: v.label,
        weight: v.weight,
        n,
        k,
        totalCount,
        sumVal,
        meanVal,
        stdDev,
        sampleSizeForMean: valuesList.length,
        observedMetric,
      };
    });

    // Draw Monte Carlo posterior samples for each variant
    const drawsByVariant: number[][] = rawByVariant.map((rv) => {
      const draws: number[] = new Array(this.monteCarloDraws);
      for (let i = 0; i < this.monteCarloDraws; i++) {
        if (metric.aggregation === 'OCCURRENCE') {
          // Beta(1 + k, 1 + n - k) expressed in percentage (0..100)
          const alpha = 1 + rv.k;
          const beta = 1 + Math.max(0, rv.n - rv.k);
          draws[i] = prng.nextBeta(alpha, beta) * 100;
        } else {
          // Normal posterior around observed mean/sum
          const effN = Math.max(1, rv.sampleSizeForMean);
          const se = rv.stdDev / Math.sqrt(effN);
          const sampledMean = Math.max(0, rv.meanVal + prng.nextStandardNormal() * se);
          if (metric.aggregation === 'SUM') {
            draws[i] = sampledMean * rv.n;
          } else if (metric.aggregation === 'COUNT') {
            const countMean = rv.n > 0 ? rv.totalCount / rv.n : 0;
            const countSe = Math.sqrt(Math.max(0.05, countMean)) / Math.sqrt(Math.max(1, rv.n));
            draws[i] = Math.max(0, countMean + prng.nextStandardNormal() * countSe);
          } else {
            draws[i] = sampledMean;
          }
        }
      }
      return draws;
    });

    const controlIdx = Math.max(
      0,
      rawByVariant.findIndex((r) => r.key === experiment.control_variant_key)
    );
    const controlDraws = drawsByVariant[controlIdx] || [];
    const higherIsBetter = metric.direction === 'INCREASE';

    // Count wins against control and wins against all
    const beatControlCounts = new Array(rawByVariant.length).fill(0);
    const beatAllCounts = new Array(rawByVariant.length).fill(0);
    const lossSums = new Array(rawByVariant.length).fill(0);
    const liftSums = new Array(rawByVariant.length).fill(0);

    for (let drawIdx = 0; drawIdx < this.monteCarloDraws; drawIdx++) {
      const ctrlVal = controlDraws[drawIdx] ?? 0;

      // Best value across all variants in this draw
      let bestIdx = 0;
      let bestVal = drawsByVariant[0]?.[drawIdx] ?? 0;
      for (let vIdx = 1; vIdx < rawByVariant.length; vIdx++) {
        const candidate = drawsByVariant[vIdx][drawIdx];
        if (
          (higherIsBetter && candidate > bestVal) ||
          (!higherIsBetter && candidate < bestVal)
        ) {
          bestVal = candidate;
          bestIdx = vIdx;
        }
      }
      beatAllCounts[bestIdx]++;

      for (let vIdx = 0; vIdx < rawByVariant.length; vIdx++) {
        const val = drawsByVariant[vIdx][drawIdx];
        if (vIdx !== controlIdx) {
          if (
            (higherIsBetter && val > ctrlVal) ||
            (!higherIsBetter && val < ctrlVal)
          ) {
            beatControlCounts[vIdx]++;
          }
        }
        // Summed here, divided once below: the lift is the ratio of posterior means. Averaging
        // a ratio per draw explodes whenever a control draw lands near zero.
        liftSums[vIdx] += val;
        lossSums[vIdx] += higherIsBetter
          ? Math.max(0, bestVal - val)
          : Math.max(0, val - bestVal);
      }
    }

    return rawByVariant.map((rv, vIdx) => {
      const sortedDraws = [...drawsByVariant[vIdx]].sort((a, b) => a - b);
      const low95 = sortedDraws[Math.floor(this.monteCarloDraws * 0.025)] ?? 0;
      const high95 = sortedDraws[Math.floor(this.monteCarloDraws * 0.975)] ?? 0;

      const chanceBeatControl =
        vIdx === controlIdx
          ? 50.0
          : (beatControlCounts[vIdx] / this.monteCarloDraws) * 100;
      const chanceBeatAll = (beatAllCounts[vIdx] / this.monteCarloDraws) * 100;
      const controlMean = liftSums[controlIdx] / this.monteCarloDraws;
      const expectedLift =
        vIdx === controlIdx || Math.abs(controlMean) < 1e-9
          ? 0
          : ((liftSums[vIdx] / this.monteCarloDraws - controlMean) / Math.abs(controlMean)) * 100;
      const expectedLoss = lossSums[vIdx] / this.monteCarloDraws;

      let guardrailBreached = false;
      if (
        metric.role === 'GUARDRAIL' &&
        metric.guardrail_threshold !== undefined &&
        rv.n >= 15
      ) {
        if (
          metric.direction === 'DECREASE' &&
          rv.observedMetric > metric.guardrail_threshold
        ) {
          guardrailBreached = true;
        } else if (
          metric.direction === 'INCREASE' &&
          rv.observedMetric < metric.guardrail_threshold
        ) {
          guardrailBreached = true;
        }
      }

      const posteriorCurve = this.buildPosteriorDensityCurve(sortedDraws);

      return {
        variant_key: rv.key,
        variant_label: rv.label,
        allocated_weight_pct: rv.weight,
        exposures: rv.n,
        unique_conversions: rv.k,
        total_event_count: rv.totalCount,
        sum_value: Number(rv.sumVal.toFixed(2)),
        mean_value: Number(rv.meanVal.toFixed(2)),
        std_dev: Number(rv.stdDev.toFixed(2)),
        observed_rate_or_mean: Number(rv.observedMetric.toFixed(2)),
        credible_interval_95: [Number(low95.toFixed(2)), Number(high95.toFixed(2))],
        chance_to_beat_control_pct: Number(chanceBeatControl.toFixed(1)),
        chance_to_beat_all_pct: Number(chanceBeatAll.toFixed(1)),
        expected_lift_pct: Number(expectedLift.toFixed(1)),
        expected_loss: Number(expectedLoss.toFixed(3)),
        guardrail_breached: guardrailBreached,
        posterior_curve: posteriorCurve,
      };
    });
  }

  private buildPosteriorDensityCurve(sortedDraws: number[]): PosteriorDensityPoint[] {
    if (sortedDraws.length === 0) return [];
    const bins = 32;
    const minX = sortedDraws[Math.floor(sortedDraws.length * 0.005)] ?? sortedDraws[0];
    const maxX =
      sortedDraws[Math.floor(sortedDraws.length * 0.995)] ??
      sortedDraws[sortedDraws.length - 1];
    const span = Math.max(0.5, maxX - minX);
    const step = span / bins;
    const bandwidth = Math.max(0.15, span * 0.11);

    const points: PosteriorDensityPoint[] = [];
    let maxY = 1e-6;

    // Subsample 300 sorted quantiles for fast Gaussian KDE evaluation
    const kdeSamples: number[] = [];
    const stride = Math.max(1, Math.floor(sortedDraws.length / 300));
    for (let i = 0; i < sortedDraws.length; i += stride) {
      kdeSamples.push(sortedDraws[i]);
    }

    for (let b = 0; b <= bins; b++) {
      const x = minX + b * step;
      let density = 0;
      for (let j = 0; j < kdeSamples.length; j++) {
        const u = (x - kdeSamples[j]) / bandwidth;
        density += Math.exp(-0.5 * u * u);
      }
      density /= kdeSamples.length * bandwidth;
      if (density > maxY) maxY = density;
      points.push({ x: Number(x.toFixed(2)), y: density });
    }

    return points.map((pt) => ({
      x: pt.x,
      y: Number((pt.y / maxY).toFixed(4)),
    }));
  }

  /**
   * Pearson Chi-Square test for Sample Ratio Mismatch (SRM).
   */
  public computeSRMTest(
    variants: Array<{ key: string; weight: number }>,
    exposures: FlagsmithExposureEvent[]
  ): { chiSquare: number; pValue: number; srmDetected: boolean } {
    // Only evaluate non-segment hash bucket exposures against configured multivariate weights
    const hashExposures = exposures.filter(
      (e) => e.allocation_reason === 'MULTIVARIATE_HASH_BUCKET'
    );
    const activeVariants = variants.filter((v) => v.weight > 0);
    const totalWeight = activeVariants.reduce((acc, v) => acc + v.weight, 0);

    if (hashExposures.length < 30 || activeVariants.length <= 1 || totalWeight <= 0) {
      return { chiSquare: 0, pValue: 1.0, srmDetected: false };
    }

    let chiSquare = 0;
    for (const v of activeVariants) {
      const observed = hashExposures.filter((e) => e.variant_key === v.key).length;
      const expected = hashExposures.length * (v.weight / totalWeight);
      if (expected > 0) {
        chiSquare += Math.pow(observed - expected, 2) / expected;
      }
    }

    const df = activeVariants.length - 1;
    const pValue = this.chiSquareSurvivalProbability(chiSquare, df);
    return {
      chiSquare,
      pValue,
      srmDetected: hashExposures.length >= 45 && pValue < 0.005,
    };
  }

  private chiSquareSurvivalProbability(x: number, df: number): number {
    if (x <= 0) return 1.0;
    if (df === 1) {
      return this.erfc(Math.sqrt(x / 2));
    }
    if (df === 2) {
      return Math.exp(-x / 2);
    }
    // Wilson-Hilferty transformation for df >= 3
    const k = df;
    const z =
      (Math.pow(x / k, 1 / 3) - (1 - 2 / (9 * k))) / Math.sqrt(2 / (9 * k));
    return 0.5 * this.erfc(z / Math.sqrt(2));
  }

  private erfc(x: number): number {
    const z = Math.abs(x);
    const t = 1.0 / (1.0 + 0.5 * z);
    const r =
      t *
      Math.exp(
        -z * z -
          1.26551223 +
          t *
            (1.00002368 +
              t *
                (0.37409196 +
                  t *
                    (0.09678418 +
                      t *
                        (-0.18628806 +
                          t *
                            (0.27886807 +
                              t *
                                (-1.13520398 +
                                  t *
                                    (1.48851587 +
                                      t * (-0.82215223 + t * 0.17087277))))))))
      );
    return x >= 0 ? r : 2.0 - r;
  }

  private computeSegmentCohorts(
    experiment: FlagsmithExperimentDefinition,
    primaryMetric: FlagsmithMetricDefinition,
    exposures: FlagsmithExposureEvent[],
    events: FlagsmithTrackedEvent[]
  ): SegmentCohortLift[] {
    const cohortDefs: Array<{ trait_key: string; trait_value: string }> = [
      { trait_key: 'plan_tier', trait_value: 'enterprise' },
      { trait_key: 'plan_tier', trait_value: 'growth' },
      { trait_key: 'plan_tier', trait_value: 'starter' },
      { trait_key: 'geo_region', trait_value: 'NA' },
      { trait_key: 'geo_region', trait_value: 'EU' },
      { trait_key: 'device_type', trait_value: 'mobile' },
    ];

    const primaryEvents = events.filter((e) => e.event_name === primaryMetric.event_name);
    const results: SegmentCohortLift[] = [];

    for (const def of cohortDefs) {
      const cExposures = exposures.filter(
        (e) => String(e.traits[def.trait_key] || '').toLowerCase() === def.trait_value.toLowerCase()
      );
      if (cExposures.length === 0) continue;

      const byVariant = new Map<string, { exp: number; conv: number }>();
      for (const expItem of cExposures) {
        const entry = byVariant.get(expItem.variant_key) || { exp: 0, conv: 0 };
        entry.exp++;
        const converted = primaryEvents.some(
          (ev) => ev.identity_id === expItem.identity_id && ev.variant_key === expItem.variant_key
        );
        if (converted) entry.conv++;
        byVariant.set(expItem.variant_key, entry);
      }

      const ctrlData = byVariant.get(experiment.control_variant_key) || { exp: 0, conv: 0 };
      const controlRate = ctrlData.exp > 0 ? (ctrlData.conv / ctrlData.exp) * 100 : 0;

      let leadingKey = experiment.control_variant_key;
      let leadingRate = controlRate;

      for (const [vKey, counts] of byVariant.entries()) {
        const rate = counts.exp > 0 ? (counts.conv / counts.exp) * 100 : 0;
        if (rate > leadingRate) {
          leadingRate = rate;
          leadingKey = vKey;
        }
      }

      const relLift =
        controlRate > 0 ? ((leadingRate - controlRate) / controlRate) * 100 : 0;

      results.push({
        trait_key: def.trait_key,
        trait_value: def.trait_value,
        total_exposures: cExposures.length,
        leading_variant_key: leadingKey,
        leading_variant_rate: Number(leadingRate.toFixed(1)),
        control_rate: Number(controlRate.toFixed(1)),
        relative_lift_pct: Number(relLift.toFixed(1)),
      });
    }

    return results;
  }
}
