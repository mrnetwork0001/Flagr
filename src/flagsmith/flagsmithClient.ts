import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  FlagsmithAuditEntry,
  FlagsmithEnvironmentDocument,
  FlagsmithEvaluatedFlag,
  FlagsmithExperimentDefinition,
  FlagsmithExposureEvent,
  FlagsmithFeatureState,
  FlagsmithSegment,
  FlagsmithTrackedEvent,
} from './types.js';
import {
  createDefaultExperiments,
  createDefaultFlagsmithEnvironmentDocument,
} from './defaultEnvironment.js';

export class FlagsmithEngineClient {
  private envDoc: FlagsmithEnvironmentDocument;
  private experiments: Map<string, FlagsmithExperimentDefinition> = new Map();
  private exposures: FlagsmithExposureEvent[] = [];
  private exposureIndex: Set<string> = new Set(); // `${experiment_id}:${identity_id}`
  private trackedEvents: FlagsmithTrackedEvent[] = [];
  private auditLog: FlagsmithAuditEntry[] = [];
  private stateDir: string;

  constructor(stateDir = path.resolve(process.cwd(), '.flagr-state')) {
    this.stateDir = stateDir;
    this.envDoc = createDefaultFlagsmithEnvironmentDocument();
    for (const exp of createDefaultExperiments()) {
      this.experiments.set(exp.feature_name, exp);
    }
    this.persistEnvironmentDocument();
  }

  /**
   * Deterministic Flagsmith percentage bucket (0.00 to 99.99) for (featureId, identityId).
   * Guarantees the same identity always lands in the exact same multivariate bucket.
   */
  public computeIdentityBucketPct(featureId: number, identityId: string): number {
    const key = `${featureId}:${identityId}`;
    const digest = crypto.createHash('sha256').update(key).digest();
    const uint32 = digest.readUInt32BE(0);
    return Number(((uint32 % 10000) / 100).toFixed(2));
  }

  /**
   * Evaluates Flagsmith Segment conditions against identity traits.
   */
  public evaluateSegmentConditions(
    segment: FlagsmithSegment,
    identityId: string,
    traits: Record<string, string | number | boolean>
  ): boolean {
    for (const cond of segment.conditions) {
      if (cond.operator === 'PERCENTAGE_SPLIT') {
        const threshold = Number(cond.value);
        const bucket = this.computeIdentityBucketPct(segment.id, identityId);
        if (bucket >= threshold) return false;
        continue;
      }

      const rawVal = traits[cond.property];
      if (rawVal === undefined || rawVal === null) return false;
      const strVal = String(rawVal);
      const numVal = Number(rawVal);
      const condNum = Number(cond.value);

      switch (cond.operator) {
        case 'EQUAL':
          if (strVal.toLowerCase() !== cond.value.toLowerCase()) return false;
          break;
        case 'NOT_EQUAL':
          if (strVal.toLowerCase() === cond.value.toLowerCase()) return false;
          break;
        case 'GREATER_THAN':
          if (Number.isNaN(numVal) || !(numVal > condNum)) return false;
          break;
        case 'GREATER_THAN_INCLUSIVE':
          if (Number.isNaN(numVal) || !(numVal >= condNum)) return false;
          break;
        case 'LESS_THAN':
          if (Number.isNaN(numVal) || !(numVal < condNum)) return false;
          break;
        case 'LESS_THAN_INCLUSIVE':
          if (Number.isNaN(numVal) || !(numVal <= condNum)) return false;
          break;
        case 'CONTAINS':
          if (!strVal.toLowerCase().includes(cond.value.toLowerCase())) return false;
          break;
        case 'IN': {
          const allowed = cond.value.split(',').map((s) => s.trim().toLowerCase());
          if (!allowed.includes(strVal.toLowerCase())) return false;
          break;
        }
        default:
          return false;
      }
    }
    return true;
  }

  /**
   * Evaluates a specific feature flag for an identity + traits (SDK & CLI `flagsmith evaluate`).
   */
  public evaluateFlag(
    featureName: string,
    identityId = 'anonymous_visitor',
    traits: Record<string, string | number | boolean> = {},
    options: { recordExposure?: boolean } = { recordExposure: true }
  ): FlagsmithEvaluatedFlag {
    const featureState = this.envDoc.feature_states.find(
      (fsItem) => fsItem.feature.name === featureName
    );
    if (!featureState) {
      throw new Error(`Flagsmith feature "${featureName}" not found in environment "${this.envDoc.name}"`);
    }

    const bucketPct = this.computeIdentityBucketPct(featureState.feature.id, identityId);

    // 1. Check if feature flag is disabled (Kill-Switch state)
    if (!featureState.enabled) {
      const controlOption = featureState.multivariate_feature_state_values[0];
      return {
        feature_id: featureState.feature.id,
        feature_name: featureName,
        enabled: false,
        variant_key: controlOption ? controlOption.key : String(featureState.feature_state_value),
        variant_label: controlOption
          ? `${controlOption.label} (Kill-Switch Fallback)`
          : 'Disabled Fallback',
        value: featureState.feature_state_value,
        config_payload: controlOption ? controlOption.config_payload : {},
        allocation_reason: 'KILL_SWITCH_DISABLED',
        hash_bucket_pct: bucketPct,
      };
    }

    // 2. Evaluate Flagsmith Segment Overrides ordered by priority
    const matchingSegments = this.envDoc.segments
      .filter((seg) => seg.feature_name === featureName)
      .sort((a, b) => a.priority - b.priority);

    for (const seg of matchingSegments) {
      if (this.evaluateSegmentConditions(seg, identityId, traits)) {
        const mvOpt = featureState.multivariate_feature_state_values.find(
          (o) => o.key === seg.override_variant_key
        );
        const evaluated: FlagsmithEvaluatedFlag = {
          feature_id: featureState.feature.id,
          feature_name: featureName,
          enabled: seg.override_enabled,
          variant_key: mvOpt ? mvOpt.key : seg.override_variant_key,
          variant_label: mvOpt ? mvOpt.label : seg.override_variant_key,
          value: mvOpt ? mvOpt.value : seg.override_value,
          config_payload: mvOpt ? mvOpt.config_payload : {},
          allocation_reason: 'SEGMENT_OVERRIDE',
          matched_segment: seg.name,
          hash_bucket_pct: bucketPct,
        };
        if (options.recordExposure) {
          this.recordExposure(evaluated, identityId, traits);
        }
        return evaluated;
      }
    }

    // 3. Evaluate Multivariate Percentage Allocation Split
    if (featureState.multivariate_feature_state_values.length > 0) {
      let cumulativeWeight = 0;
      for (const option of featureState.multivariate_feature_state_values) {
        cumulativeWeight += option.default_percentage_allocation;
        if (bucketPct < cumulativeWeight && option.default_percentage_allocation > 0) {
          const evaluated: FlagsmithEvaluatedFlag = {
            feature_id: featureState.feature.id,
            feature_name: featureName,
            enabled: true,
            variant_key: option.key,
            variant_label: option.label,
            value: option.value,
            config_payload: option.config_payload,
            allocation_reason: 'MULTIVARIATE_HASH_BUCKET',
            hash_bucket_pct: bucketPct,
          };
          if (options.recordExposure) {
            this.recordExposure(evaluated, identityId, traits);
          }
          return evaluated;
        }
      }

      // Fallback to highest-weighted active option or control
      const activeFallback =
        featureState.multivariate_feature_state_values.find(
          (o) => o.default_percentage_allocation > 0
        ) || featureState.multivariate_feature_state_values[0];

      const evaluated: FlagsmithEvaluatedFlag = {
        feature_id: featureState.feature.id,
        feature_name: featureName,
        enabled: true,
        variant_key: activeFallback.key,
        variant_label: activeFallback.label,
        value: activeFallback.value,
        config_payload: activeFallback.config_payload,
        allocation_reason: 'DEFAULT_FALLBACK',
        hash_bucket_pct: bucketPct,
      };
      if (options.recordExposure) {
        this.recordExposure(evaluated, identityId, traits);
      }
      return evaluated;
    }

    return {
      feature_id: featureState.feature.id,
      feature_name: featureName,
      enabled: featureState.enabled,
      variant_key: String(featureState.feature_state_value),
      variant_label: String(featureState.feature_state_value),
      value: featureState.feature_state_value,
      config_payload: {},
      allocation_reason: 'DEFAULT_FALLBACK',
      hash_bucket_pct: bucketPct,
    };
  }

  /**
   * Evaluates all environment flags for a given identity + traits.
   */
  public evaluateAllFlags(
    identityId = 'anonymous_visitor',
    traits: Record<string, string | number | boolean> = {},
    options: { recordExposure?: boolean } = { recordExposure: false }
  ): FlagsmithEvaluatedFlag[] {
    return this.envDoc.feature_states.map((fsItem) =>
      this.evaluateFlag(fsItem.feature.name, identityId, traits, options)
    );
  }

  /**
   * Records an idempotent experiment exposure event for (experiment_id, identity_id).
   */
  private recordExposure(
    evaluated: FlagsmithEvaluatedFlag,
    identityId: string,
    traits: Record<string, string | number | boolean>
  ): void {
    const exp = this.experiments.get(evaluated.feature_name);
    if (!exp) return;

    const dedupeKey = `${exp.id}:${identityId}`;
    if (this.exposureIndex.has(dedupeKey)) return;
    this.exposureIndex.add(dedupeKey);

    this.exposures.push({
      id: `exp_evt_${this.exposures.length + 1}`,
      experiment_id: exp.id,
      feature_name: evaluated.feature_name,
      variant_key: evaluated.variant_key,
      identity_id: identityId,
      traits: { ...traits },
      allocation_reason: evaluated.allocation_reason,
      hash_bucket_pct: evaluated.hash_bucket_pct,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Native Flagsmith Experimentation `flagsmith.trackEvent(eventName, { value, identityId, traits })`.
   */
  public trackEvent(
    eventName: string,
    params: {
      identityId: string;
      traits?: Record<string, string | number | boolean>;
      value?: number;
      featureName?: string;
      metadata?: Record<string, unknown>;
    }
  ): FlagsmithTrackedEvent[] {
    const traits = params.traits || {};
    const numericValue = params.value !== undefined ? Number(params.value) : 1;
    const recorded: FlagsmithTrackedEvent[] = [];

    // Find experiments that track this eventName
    const matchingExperiments = Array.from(this.experiments.values()).filter((exp) => {
      if (params.featureName && exp.feature_name !== params.featureName) return false;
      return exp.metrics.some((m) => m.event_name === eventName);
    });

    for (const exp of matchingExperiments) {
      // Ensure exposure is recorded for this identity first
      const evaluated = this.evaluateFlag(exp.feature_name, params.identityId, traits, {
        recordExposure: true,
      });

      const evt: FlagsmithTrackedEvent = {
        id: `trk_${this.trackedEvents.length + 1}`,
        event_name: eventName,
        experiment_id: exp.id,
        feature_name: exp.feature_name,
        variant_key: evaluated.variant_key,
        identity_id: params.identityId,
        traits: { ...traits },
        value: numericValue,
        metadata: params.metadata,
        timestamp: new Date().toISOString(),
      };
      this.trackedEvents.push(evt);
      recorded.push(evt);
    }

    return recorded;
  }

  /**
   * Enables or disables a feature flag (CLI: `flagsmith flag enable/disable <name>`).
   */
  public setFeatureEnabled(
    featureName: string,
    enabled: boolean,
    actor = 'flagsmith-cli',
    actorType: FlagsmithAuditEntry['actor_type'] = 'FLAGSMITH_CLI'
  ): FlagsmithFeatureState {
    const fsItem = this.envDoc.feature_states.find((f) => f.feature.name === featureName);
    if (!fsItem) {
      throw new Error(`Feature "${featureName}" not found`);
    }
    fsItem.enabled = enabled;
    fsItem.updated_at = new Date().toISOString();
    this.envDoc.updated_at = fsItem.updated_at;

    this.recordAudit({
      actor,
      actor_type: actorType,
      action: enabled ? 'FLAG_ENABLED' : 'FLAG_DISABLED',
      feature_name: featureName,
      details: `Feature "${featureName}" ${enabled ? 'enabled' : 'disabled'} in environment ${this.envDoc.name}`,
      cli_equivalent: `flagsmith flag ${enabled ? 'enable' : 'disable'} ${featureName}`,
    });

    this.persistEnvironmentDocument();
    return fsItem;
  }

  /**
   * Updates multivariate percentage allocations for a feature flag.
   */
  public updateMultivariateWeights(
    featureName: string,
    newWeights: Record<string, number>,
    actor = '@operator-maya',
    actorType: FlagsmithAuditEntry['actor_type'] = 'HUMAN_OPERATOR',
    reason = 'Updated multivariate percentage split'
  ): FlagsmithFeatureState {
    const fsItem = this.envDoc.feature_states.find((f) => f.feature.name === featureName);
    if (!fsItem) {
      throw new Error(`Feature "${featureName}" not found`);
    }

    const total = Object.values(newWeights).reduce((acc, v) => acc + v, 0);
    if (Math.round(total) !== 100) {
      throw new Error(`Multivariate weights must sum to 100% (got ${total}%)`);
    }

    for (const option of fsItem.multivariate_feature_state_values) {
      if (newWeights[option.key] !== undefined) {
        option.default_percentage_allocation = newWeights[option.key];
      }
    }

    // Update primary fallback value to highest weighted variant
    const dominant = [...fsItem.multivariate_feature_state_values].sort(
      (a, b) => b.default_percentage_allocation - a.default_percentage_allocation
    )[0];
    if (dominant) {
      fsItem.feature_state_value = String(dominant.value);
    }

    fsItem.updated_at = new Date().toISOString();
    this.envDoc.updated_at = fsItem.updated_at;

    const weightsStr = Object.entries(newWeights)
      .map(([k, v]) => `${k}=${v}%`)
      .join(', ');

    this.recordAudit({
      actor,
      actor_type: actorType,
      action: 'MULTIVARIATE_WEIGHTS_UPDATED',
      feature_name: featureName,
      details: `${reason} (${weightsStr})`,
      cli_equivalent: `flagsmith api /environments/${this.envDoc.api_key}/features/${featureName}/ --method PATCH --data '${JSON.stringify({ weights: newWeights })}'`,
    });

    this.persistEnvironmentDocument();
    return fsItem;
  }

  public setExperimentStatus(
    featureName: string,
    status: FlagsmithExperimentDefinition['status']
  ): void {
    const exp = this.experiments.get(featureName);
    if (exp) {
      exp.status = status;
      exp.updated_at = new Date().toISOString();
    }
  }

  public recordAudit(entry: Omit<FlagsmithAuditEntry, 'id' | 'timestamp'>): FlagsmithAuditEntry {
    const full: FlagsmithAuditEntry = {
      id: `aud_${this.auditLog.length + 1}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.auditLog.unshift(full);
    return full;
  }

  public getEnvironmentDocument(): FlagsmithEnvironmentDocument {
    return this.envDoc;
  }

  public getExperiments(): FlagsmithExperimentDefinition[] {
    return Array.from(this.experiments.values());
  }

  public getExperimentByFeature(featureName: string): FlagsmithExperimentDefinition | undefined {
    return this.experiments.get(featureName);
  }

  public getExposures(experimentId?: string): FlagsmithExposureEvent[] {
    if (!experimentId) return this.exposures;
    return this.exposures.filter((e) => e.experiment_id === experimentId);
  }

  public getTrackedEvents(experimentId?: string): FlagsmithTrackedEvent[] {
    if (!experimentId) return this.trackedEvents;
    return this.trackedEvents.filter((e) => e.experiment_id === experimentId);
  }

  public getAuditLog(): FlagsmithAuditEntry[] {
    return this.auditLog;
  }

  public resetToDefaultBaseline(): void {
    this.envDoc = createDefaultFlagsmithEnvironmentDocument();
    this.experiments.clear();
    for (const exp of createDefaultExperiments()) {
      this.experiments.set(exp.feature_name, exp);
    }
    this.exposures = [];
    this.exposureIndex.clear();
    this.trackedEvents = [];
    this.auditLog = [];
    this.persistEnvironmentDocument();
  }

  private persistEnvironmentDocument(): void {
    try {
      fs.mkdirSync(this.stateDir, { recursive: true });
      fs.writeFileSync(
        path.join(this.stateDir, 'flagsmith-environment-document.json'),
        JSON.stringify(this.envDoc, null, 2),
        'utf8'
      );
    } catch {
      // Ignore filesystem write errors in read-only environments
    }
  }
}
