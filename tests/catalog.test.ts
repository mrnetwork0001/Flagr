import { describe, expect, it } from 'vitest';
import {
  FEATURE_CATALOG,
  FLAGSMITH_CONTROL_KEY,
  createDefaultExperiments,
  getCatalogArms,
} from '../src/flagsmith/catalog.js';

describe('experiment catalog', () => {
  const experiments = createDefaultExperiments();

  it('has one experiment definition per flag', () => {
    expect(experiments.map((e) => e.feature_name).sort()).toEqual(FEATURE_CATALOG.map((f) => f.feature_name).sort());
  });

  it('splits every flag across arms that sum to 100%', () => {
    for (const feature of FEATURE_CATALOG) {
      const total = getCatalogArms(feature.feature_name).reduce((sum, arm) => sum + arm.weight, 0);
      expect(total, feature.feature_name).toBe(100);
    }
  });

  it('gives every variant a unique key that Flagsmith will accept', () => {
    for (const feature of FEATURE_CATALOG) {
      const keys = getCatalogArms(feature.feature_name).map((arm) => arm.key);
      expect(new Set(keys).size).toBe(keys.length);
      // "control" is reserved by Flagsmith for the flag's own value.
      expect(feature.variants.map((v) => v.key)).not.toContain(FLAGSMITH_CONTROL_KEY);
    }
  });

  it('stores each arm config as JSON small enough for a flag value', () => {
    for (const feature of FEATURE_CATALOG) {
      for (const arm of getCatalogArms(feature.feature_name)) {
        const json = JSON.stringify(arm.config);
        expect(JSON.parse(json)).toEqual(arm.config);
        expect(json.length).toBeLessThan(2000);
      }
    }
  });

  it('names the control arm of each experiment and one primary metric', () => {
    for (const exp of experiments) {
      const feature = FEATURE_CATALOG.find((f) => f.feature_name === exp.feature_name)!;
      expect(exp.control_variant_key).toBe(feature.control.key);
      expect(exp.metrics.filter((m) => m.role === 'PRIMARY')).toHaveLength(1);
    }
  });

  it('never measures the same event in two experiments, so one event maps to one experiment', () => {
    const owner = new Map<string, string>();
    for (const exp of experiments) {
      for (const metric of exp.metrics) {
        const previous = owner.get(metric.event_name);
        expect(previous === undefined || previous === exp.feature_name, metric.event_name).toBe(true);
        owner.set(metric.event_name, exp.feature_name);
      }
    }
  });

  it('gives every guardrail a threshold', () => {
    for (const exp of experiments) {
      for (const metric of exp.metrics.filter((m) => m.role === 'GUARDRAIL')) {
        expect(metric.guardrail_threshold, metric.id).toBeGreaterThan(0);
      }
    }
  });
});
