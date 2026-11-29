import { ExperimentBackend, RolloutDecision } from '../../src/flagsmith/flagsmithClient.js';
import { FEATURE_CATALOG, createDefaultExperiments, getCatalogArms, getCatalogFeature } from '../../src/flagsmith/catalog.js';
import {
  CLIExecutionResult,
  FlagsmithAuditEntry,
  FlagsmithEnvironmentDocument,
  FlagsmithEvaluatedFlag,
  FlagsmithExperimentDefinition,
  FlagsmithExposureEvent,
  FlagsmithTrackedEvent,
  OfficialExperimentResults,
} from '../../src/flagsmith/types.js';

type Traits = Record<string, string | number | boolean>;

/**
 * A test double for Flagsmith. It exists so the governance rules, the statistics and the commerce
 * code can be tested without a running instance. It is only ever imported from tests: the
 * application itself has no offline mode and talks to a real Flagsmith.
 *
 * Tests decide which arm an identity gets with {@link assign}; nothing here imitates Flagsmith's
 * bucketing.
 */
export class InMemoryExperimentBackend implements ExperimentBackend {
  public readonly completions: Array<{ featureName: string; decision: RolloutDecision }> = [];
  public readonly recomputeRequests: string[] = [];
  public sentinelArmed = true;
  public completeExitCode = 0;
  /** When set, a recompute request for the feature replaces its official results with this. */
  public readonly resultsAfterRecompute = new Map<string, OfficialExperimentResults>();

  private readonly definitions = new Map<string, FlagsmithExperimentDefinition>();
  private readonly weights = new Map<string, Map<string, number>>();
  private readonly assignments = new Map<string, string>();
  private readonly official = new Map<string, OfficialExperimentResults>();
  private exposures: FlagsmithExposureEvent[] = [];
  private exposureIndex = new Map<string, string>();
  private events: FlagsmithTrackedEvent[] = [];
  private audit: FlagsmithAuditEntry[] = [];

  constructor() {
    let experimentId = 100;
    for (const def of createDefaultExperiments()) {
      this.definitions.set(def.feature_name, { ...def, status: 'RUNNING', flagsmith_experiment_id: ++experimentId });
      this.weights.set(def.feature_name, new Map(getCatalogArms(def.feature_name).map((arm) => [arm.key, arm.weight])));
    }
  }

  /** Decide which arm an identity will be served. */
  public assign(featureName: string, identityId: string, variantKey: string): void {
    this.assignments.set(`${featureName}:${identityId}`, variantKey);
  }

  /** Expose `count` identities to an arm; the first `conversions` of them fire `eventName`. */
  public async feed(
    featureName: string,
    variantKey: string,
    count: number,
    opts: { eventName?: string; conversions?: number; value?: (i: number) => number; traits?: Traits } = {}
  ): Promise<void> {
    for (let i = 0; i < count; i++) {
      const identityId = `${variantKey}_${this.exposures.length}_${i}`;
      this.assign(featureName, identityId, variantKey);
      await this.evaluateFlag(featureName, identityId, opts.traits || {});
      if (opts.eventName && i < (opts.conversions ?? count)) {
        this.trackEvent(opts.eventName, {
          identityId,
          traits: opts.traits,
          value: opts.value ? opts.value(i) : 1,
          featureName,
        });
      }
    }
  }

  public setOfficialResults(featureName: string, results: OfficialExperimentResults): void {
    this.official.set(featureName, results);
  }

  public getEnvironmentDocument(): FlagsmithEnvironmentDocument {
    return {
      api_key: 'test-environment-key',
      name: 'Test',
      project: { id: 1, name: 'test-project' },
      updated_at: new Date().toISOString(),
      feature_states: FEATURE_CATALOG.map((feature, index) => ({
        feature: { id: index + 1, name: feature.feature_name, type: 'MULTIVARIATE', description: feature.description },
        enabled: true,
        updated_at: new Date().toISOString(),
        multivariate_feature_state_values: getCatalogArms(feature.feature_name).map((arm, armIndex) => ({
          id: armIndex === 0 ? 0 : (index + 1) * 10 + armIndex,
          key: arm.key,
          label: arm.label,
          value: arm.key,
          default_percentage_allocation: this.weights.get(feature.feature_name)?.get(arm.key) ?? 0,
          description: arm.description,
          config_payload: arm.config,
        })),
      })),
    };
  }

  public getExperiments(): FlagsmithExperimentDefinition[] {
    return Array.from(this.definitions.values());
  }

  public getExperimentByFeature(featureName: string): FlagsmithExperimentDefinition | undefined {
    return this.definitions.get(featureName);
  }

  public getExposures(experimentId?: string): FlagsmithExposureEvent[] {
    return experimentId ? this.exposures.filter((e) => e.experiment_id === experimentId) : this.exposures;
  }

  public getTrackedEvents(experimentId?: string): FlagsmithTrackedEvent[] {
    return experimentId ? this.events.filter((e) => e.experiment_id === experimentId) : this.events;
  }

  public getAuditLog(): FlagsmithAuditEntry[] {
    return this.audit;
  }

  public recordAudit(entry: Omit<FlagsmithAuditEntry, 'id' | 'timestamp'>): FlagsmithAuditEntry {
    const full = { id: `aud_${this.audit.length + 1}`, timestamp: new Date().toISOString(), ...entry };
    this.audit.unshift(full);
    return full;
  }

  public async evaluateFlag(
    featureName: string,
    identityId: string,
    traits: Traits = {},
    options: { recordExposure?: boolean } = { recordExposure: true }
  ): Promise<FlagsmithEvaluatedFlag> {
    const feature = getCatalogFeature(featureName);
    const def = this.definitions.get(featureName);
    if (!feature || !def) throw new Error(`Unknown feature ${featureName}`);
    const running = def.status === 'RUNNING';
    const arms = getCatalogArms(featureName);
    const served = running
      ? this.assignments.get(`${featureName}:${identityId}`) ?? feature.control.key
      : arms.find((arm) => (this.weights.get(featureName)?.get(arm.key) ?? 0) === 100)?.key ?? feature.control.key;
    const arm = arms.find((a) => a.key === served) ?? feature.control;

    const evaluated: FlagsmithEvaluatedFlag = {
      feature_id: 1,
      feature_name: featureName,
      enabled: true,
      variant_key: arm.key,
      variant_label: arm.label,
      value: arm.key,
      config_payload: arm.config,
      allocation_reason: 'MULTIVARIATE_HASH_BUCKET',
      flagsmith_reason: 'TEST_DOUBLE',
      in_experiment: running,
      flagsmith_experiment_id: def.flagsmith_experiment_id,
    };

    const key = `${featureName}:${identityId}`;
    if (options.recordExposure !== false && running && !this.exposureIndex.has(key)) {
      this.exposureIndex.set(key, arm.key);
      this.exposures.push({
        id: `exp_evt_${this.exposures.length + 1}`,
        experiment_id: def.id,
        feature_name: featureName,
        variant_key: arm.key,
        identity_id: identityId,
        traits: { ...traits },
        allocation_reason: 'MULTIVARIATE_HASH_BUCKET',
        timestamp: new Date().toISOString(),
      });
    }
    return evaluated;
  }

  public async evaluateAllFlags(
    identityId: string,
    traits: Traits = {},
    options: { recordExposure?: boolean } = { recordExposure: false }
  ): Promise<FlagsmithEvaluatedFlag[]> {
    return Promise.all(FEATURE_CATALOG.map((f) => this.evaluateFlag(f.feature_name, identityId, traits, options)));
  }

  public trackEvent(
    eventName: string,
    params: { identityId: string; traits?: Traits; value?: number; featureName?: string; metadata?: Record<string, unknown> }
  ): FlagsmithTrackedEvent[] {
    const recorded: FlagsmithTrackedEvent[] = [];
    for (const def of this.definitions.values()) {
      if (params.featureName && def.feature_name !== params.featureName) continue;
      if (def.status !== 'RUNNING' || !def.metrics.some((m) => m.event_name === eventName)) continue;
      const variantKey = this.exposureIndex.get(`${def.feature_name}:${params.identityId}`);
      if (!variantKey) continue;
      const evt: FlagsmithTrackedEvent = {
        id: `trk_${this.events.length + 1}`,
        event_name: eventName,
        experiment_id: def.id,
        feature_name: def.feature_name,
        variant_key: variantKey,
        identity_id: params.identityId,
        traits: { ...(params.traits || {}) },
        value: params.value ?? 1,
        timestamp: new Date().toISOString(),
      };
      this.events.push(evt);
      recorded.push(evt);
    }
    return recorded;
  }

  public async flushEvents(): Promise<void> {}

  public async isSentinelArmed(): Promise<boolean> {
    return this.sentinelArmed;
  }

  public faultDelayMs = 0;

  public async getConciergeFaultDelayMs(): Promise<number> {
    return this.faultDelayMs;
  }

  public async setConciergeFault(enabled: boolean, delayMs = 50): Promise<CLIExecutionResult> {
    this.faultDelayMs = enabled ? delayMs : 0;
    return { command: 'flagsmith flag update', exit_code: 0, stdout: '', stderr: '', duration_ms: 0, executed_at: new Date().toISOString() };
  }

  public getOfficialResults(featureName: string): OfficialExperimentResults | null {
    return this.official.get(featureName) ?? null;
  }

  public async fetchOfficialResults(
    featureName: string,
    options: { requestRecompute?: boolean } = {}
  ): Promise<{ results: OfficialExperimentResults | null; throttled_for_seconds: number | null }> {
    if (options.requestRecompute) {
      this.recomputeRequests.push(featureName);
      const next = this.resultsAfterRecompute.get(featureName);
      if (next) this.official.set(featureName, next);
    }
    return { results: this.getOfficialResults(featureName), throttled_for_seconds: null };
  }

  public describeCompleteCommand(featureName: string, decision: RolloutDecision): string {
    const def = this.definitions.get(featureName);
    const body =
      decision.decision === 'variant'
        ? `{"rollout_decision":"variant","rollout_variant":"${decision.variantKey}"}`
        : '{"rollout_decision":"control"}';
    return `echo '${body}' | flagsmith api api/v1/environments/test-environment-key/experiments/${def?.flagsmith_experiment_id}/complete/ --input -`;
  }

  public async completeExperiment(featureName: string, decision: RolloutDecision): Promise<CLIExecutionResult> {
    this.completions.push({ featureName, decision });
    const result: CLIExecutionResult = {
      command: this.describeCompleteCommand(featureName, decision),
      exit_code: this.completeExitCode,
      stdout: '',
      stderr: this.completeExitCode === 0 ? '' : 'simulated CLI failure',
      duration_ms: 1,
      executed_at: new Date().toISOString(),
    };
    if (this.completeExitCode !== 0) return result;

    const def = this.definitions.get(featureName)!;
    const served = decision.decision === 'variant' ? decision.variantKey : def.control_variant_key;
    def.status = decision.decision === 'variant' ? 'PROMOTED_WINNER' : 'GUARDRAIL_HALTED';
    const weights = this.weights.get(featureName)!;
    for (const key of weights.keys()) weights.set(key, key === served ? 100 : 0);
    return result;
  }
}

/** Builds Flagsmith-style results in which one variant has the given chance to beat control. */
export function officialResults(
  def: FlagsmithExperimentDefinition,
  variantKey: string,
  chanceToWinPct: number | null,
  opts: { asOf?: string; srmPValue?: number | null; nextRefreshAllowedAt?: string | null } = {}
): OfficialExperimentResults {
  const primary = def.metrics.find((m) => m.role === 'PRIMARY') ?? def.metrics[0];
  return {
    flagsmith_experiment_id: def.flagsmith_experiment_id ?? 0,
    flagsmith_status: 'running',
    as_of: opts.asOf ?? new Date().toISOString(),
    is_final: false,
    refresh_requested_at: opts.asOf ?? new Date().toISOString(),
    next_refresh_allowed_at: opts.nextRefreshAllowedAt === undefined ? null : opts.nextRefreshAllowedAt,
    srm_p_value: opts.srmPValue ?? null,
    last_error_at: null,
    metrics: {
      [primary.id]: getCatalogArms(def.feature_name).map((arm) => ({
        variant_key: arm.key,
        n: 100,
        sum: 30,
        mean: 0.3,
        lift_pct: arm.key === variantKey && chanceToWinPct !== null ? 40 : null,
        ci_low_pct: arm.key === variantKey && chanceToWinPct !== null ? 5 : null,
        ci_high_pct: arm.key === variantKey && chanceToWinPct !== null ? 75 : null,
        chance_to_win_pct: arm.key === variantKey ? chanceToWinPct : null,
      })),
    },
  };
}
