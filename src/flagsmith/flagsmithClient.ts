import fs from 'node:fs';
import path from 'node:path';
import { Flag, Flags, Flagsmith, type FlagsmithCache } from '@flagsmith/nodejs';
import {
  CLIExecutionResult,
  FlagsmithAuditEntry,
  FlagsmithConnectionStatus,
  FlagsmithEnvironmentDocument,
  FlagsmithEvaluatedFlag,
  FlagsmithExperimentDefinition,
  FlagsmithExposureEvent,
  FlagsmithFeatureState,
  FlagsmithTrackedEvent,
  OfficialExperimentResults,
  OfficialVariantResult,
} from './types.js';
import {
  FAULT_DELAY_MS,
  FAULT_FLAG,
  FEATURE_CATALOG,
  FLAGSMITH_CONTROL_KEY,
  SENTINEL_FLAG,
  createDefaultExperiments,
  getCatalogArms,
  getCatalogFeature,
} from './catalog.js';
import {
  FlagsmithCliError,
  FlagsmithProjectConfig,
  FlagsmithEndpoints,
  flagsmithApi,
  flagsmithJson,
  formatCommand,
  resolveEndpoints,
  readProjectConfig,
  requireCliV2,
  runFlagsmith,
} from './cli.js';

type Traits = Record<string, string | number | boolean>;

export type RolloutDecision =
  | { decision: 'control' }
  | { decision: 'variant'; variantKey: string };

/**
 * Everything the rest of Flagr needs from Flagsmith. {@link FlagsmithGateway} is the real
 * implementation; tests substitute an in-memory double so the governance rules can be exercised
 * without a running instance.
 */
export interface ExperimentBackend {
  getEnvironmentDocument(): FlagsmithEnvironmentDocument;
  getExperiments(): FlagsmithExperimentDefinition[];
  getExperimentByFeature(featureName: string): FlagsmithExperimentDefinition | undefined;
  getExposures(experimentId?: string): FlagsmithExposureEvent[];
  getTrackedEvents(experimentId?: string): FlagsmithTrackedEvent[];
  getAuditLog(): FlagsmithAuditEntry[];
  recordAudit(entry: Omit<FlagsmithAuditEntry, 'id' | 'timestamp'>): FlagsmithAuditEntry;
  evaluateFlag(
    featureName: string,
    identityId: string,
    traits?: Traits,
    options?: { recordExposure?: boolean }
  ): Promise<FlagsmithEvaluatedFlag>;
  evaluateAllFlags(
    identityId: string,
    traits?: Traits,
    options?: { recordExposure?: boolean }
  ): Promise<FlagsmithEvaluatedFlag[]>;
  trackEvent(
    eventName: string,
    params: { identityId: string; traits?: Traits; value?: number; featureName?: string; metadata?: Record<string, unknown> }
  ): FlagsmithTrackedEvent[];
  flushEvents(): Promise<void>;
  isSentinelArmed(): Promise<boolean>;
  /** Delay the fault flag injects into the upsell agent right now, in ms (0 when the flag is off). */
  getConciergeFaultDelayMs(): Promise<number>;
  /** Switches the fault flag in Flagsmith on (with the delay it should inject) or off. */
  setConciergeFault(enabled: boolean, delayMs?: number): Promise<CLIExecutionResult>;
  getOfficialResults(featureName: string): OfficialExperimentResults | null;
  fetchOfficialResults(
    featureName: string,
    options?: { requestRecompute?: boolean }
  ): Promise<{ results: OfficialExperimentResults | null; throttled_for_seconds: number | null }>;
  describeCompleteCommand(featureName: string, decision: RolloutDecision): string;
  completeExperiment(featureName: string, decision: RolloutDecision): Promise<CLIExecutionResult>;
}

interface RuntimeExperiment {
  flagsmithExperimentId: number | null;
  flagsmithStatus: 'created' | 'running' | 'paused' | 'completed' | 'missing';
  rolloutDecision: 'control' | 'variant' | 'disable' | null;
  rolloutVariantId: number | null;
  startedAt: string | null;
  featureId: number;
  flagEnabled: boolean;
  /** Flagsmith multivariate option id by Flagr variant key. */
  optionIdByKey: Map<string, number>;
  /** Traffic split currently in force, by Flagr variant key (control included). */
  weights: Map<string, number>;
  /** Flagr metric id by Flagsmith metric id. */
  metricIdByFlagsmithId: Map<number, string>;
}

interface LedgerLine {
  t: 'x' | 'e';
  fx: number;
  feature: string;
  variant: string;
  identity: string;
  traits: Traits;
  ts: string;
  event?: string;
  value?: number;
}

class TtlFlagsCache implements FlagsmithCache {
  private readonly entries = new Map<string, { flags: Flags; at: number }>();
  constructor(private readonly ttlMs: number, private readonly maxEntries = 4000) {}

  async get(key: string): Promise<Flags | undefined> {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (Date.now() - hit.at > this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.flags;
  }

  async set(key: string, value: Flags): Promise<void> {
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, { flags: value, at: Date.now() });
  }

  clear(): void {
    this.entries.clear();
  }
}

const RESULTS_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

function parseConfig(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function pct(value: number | null | undefined, digits = 2): number | null {
  return value === null || value === undefined || Number.isNaN(value) ? null : Number((value * 100).toFixed(digits));
}

/**
 * Flagr's connection to a real Flagsmith instance.
 *
 * - Flags are evaluated with the official Node SDK (`getExperimentFlag`), so assignment and
 *   exposure recording are Flagsmith's.
 * - Conversion events are sent with the SDK's `trackEvent` to the Flagsmith events API.
 * - Experiment state, results and rollout decisions go through the Flagsmith CLI.
 *
 * The gateway also keeps a local ledger of the exposures and events it sent. That ledger feeds
 * Flagr's between-refresh read of the data (Flagsmith recomputes results at most once every five
 * minutes); it is a mirror of what was sent, not a second source of assignment.
 */
export class FlagsmithGateway implements ExperimentBackend {
  private sdk: Flagsmith;
  private readonly endpoints: FlagsmithEndpoints;
  /** Events the Flagsmith events API refused, as reported by the SDK. */
  private eventsRejected = 0;
  private eventsFault: string | null = null;
  /** Set when the SDK stopped tracking after a 401 or 403; the client is rebuilt on the next refresh. */
  private sdkEventsOff = false;
  private readonly cache = new TtlFlagsCache(20_000);
  private readonly definitions = new Map<string, FlagsmithExperimentDefinition>();
  private readonly runtime = new Map<string, RuntimeExperiment>();
  private readonly official = new Map<string, OfficialExperimentResults>();
  private exposures: FlagsmithExposureEvent[] = [];
  private exposureIndex = new Map<string, string>(); // `${feature}:${identity}` -> Flagr variant key
  private trackedEvents: FlagsmithTrackedEvent[] = [];
  private auditLog: FlagsmithAuditEntry[] = [];
  private envDoc: FlagsmithEnvironmentDocument;
  private status: FlagsmithConnectionStatus;
  private sentinelArmed = { value: true, at: 0 };
  private fault = { delayMs: 0, at: 0 };
  private readonly ledgerFile: string;

  private constructor(
    private readonly config: FlagsmithProjectConfig,
    cliVersion: string,
    stateDir: string
  ) {
    for (const def of createDefaultExperiments()) {
      this.definitions.set(def.feature_name, def);
    }
    // Self-hosted Flagsmith serves flags and receives events on the API host. Flagsmith Cloud
    // uses the Edge API for flags and the events API for events; resolveEndpoints picks.
    this.endpoints = resolveEndpoints(config);
    const apiUrl = this.endpoints.apiUrl;
    this.sdk = this.createSdk();
    this.envDoc = {
      api_key: config.environment,
      name: '',
      project: { id: config.project, name: '' },
      feature_states: [],
      updated_at: new Date().toISOString(),
    };
    this.status = {
      connected: false,
      api_url: apiUrl,
      dashboard_url: this.endpoints.dashboardUrl,
      sdk_api_url: this.endpoints.sdkApiUrl,
      events_api_url: this.endpoints.eventsApiUrl,
      is_cloud: this.endpoints.isCloud,
      events_rejected: 0,
      events_fault: null,
      environment_key: config.environment,
      environment_name: '',
      project: { id: config.project, name: '' },
      flagsmith_version: null,
      cli_version: cliVersion,
      sdk_version: null,
      warehouse: null,
      sentinel_armed: true,
      last_error: null,
    };
    fs.mkdirSync(stateDir, { recursive: true });
    this.ledgerFile = path.join(stateDir, `ledger-${config.environment}.jsonl`);
  }

  private createSdk(): Flagsmith {
    return new Flagsmith({
      environmentKey: this.config.environment,
      apiUrl: this.endpoints.sdkApiUrl,
      enableEvents: true,
      cache: this.cache,
      requestTimeoutSeconds: 10,
      eventProcessorConfig: { eventsApiUrl: this.endpoints.eventsApiUrl, flushInterval: 2000 },
      logger: this.sdkLogger(),
    });
  }

  /**
   * The SDK reports a refused or dropped event batch only through its logger, and its flush never
   * rejects. This logger keeps those reports so Flagr can show that Flagsmith did not take the
   * events, instead of counting them as delivered.
   */
  private sdkLogger(): NonNullable<ConstructorParameters<typeof Flagsmith>[0]>['logger'] {
    const text = (args: unknown[]): string =>
      args
        .map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : ''))
        .filter(Boolean)
        .join(' ');
    const note = (level: 'warn' | 'error', args: unknown[]): void => {
      const message = text(args);
      process.stderr.write(`[flagsmith sdk] ${level}: ${message}\n`);
      const rejected = /(?:rejected|Dropping) (\d+) events/.exec(message);
      if (rejected) this.eventsRejected += Number(rejected[1]);
      if (/events API|event processor|events?\b/i.test(message)) this.eventsFault = message;
      if (/no longer tracking events/.test(message)) this.sdkEventsOff = true;
    };
    const logger = {
      level: 'warn',
      trace: () => undefined,
      debug: () => undefined,
      info: () => undefined,
      warn: (...args: unknown[]) => note('warn', args),
      error: (...args: unknown[]) => note('error', args),
      fatal: (...args: unknown[]) => note('error', args),
      child: () => logger,
    };
    return logger as unknown as NonNullable<ConstructorParameters<typeof Flagsmith>[0]>['logger'];
  }

  /**
   * Connects to the Flagsmith instance this directory is bound to (`flagsmith.json`), checks the
   * CLI, and loads the state of every catalog experiment. Throws with a clear message when
   * Flagsmith cannot be reached: Flagr has nothing to show without it.
   */
  public static async connect(
    opts: { stateDir?: string } = {}
  ): Promise<FlagsmithGateway> {
    const config = readProjectConfig();
    const cliVersion = await requireCliV2();
    const gateway = new FlagsmithGateway(
      config,
      cliVersion,
      opts.stateDir || path.resolve(process.cwd(), '.flagr-state')
    );
    await gateway.refreshRuntime();
    gateway.loadLedger();
    return gateway;
  }

  // ---------------------------------------------------------------------------
  // State discovery (Flagsmith is the source of truth)
  // ---------------------------------------------------------------------------

  /** Reloads experiment status, traffic split and flag state from Flagsmith. */
  public async refreshRuntime(): Promise<void> {
    const env = this.config.environment;
    try {
      const [version, environment, project, experimentsPage, metricsPage, warehouses] = await Promise.all([
        fetch(`${this.config.apiUrl}/version/`, { signal: AbortSignal.timeout(5000) })
          .then((r) => (r.ok ? (r.json() as Promise<{ image_tag?: string; is_saas?: boolean }>) : null))
          .catch(() => null),
        flagsmithApi<{ name: string }>(`api/v1/environments/${env}/`).then((r) => r.data),
        flagsmithApi<{ name: string }>(`api/v1/projects/${this.config.project}/`).then((r) => r.data),
        flagsmithApi<{ results: ApiExperiment[] }>(`api/v1/environments/${env}/experiments/?page_size=100`).then(
          (r) => r.data
        ),
        flagsmithApi<ApiMetric[] | { results: ApiMetric[] }>(
          `api/v1/environments/${env}/experiment-metrics/?page_size=200`
        ).then((r) => r.data),
        flagsmithApi<ApiWarehouse[]>(`api/v1/environments/${env}/warehouse-connections/`).then((r) => r.data),
      ]);

      const metrics = Array.isArray(metricsPage) ? metricsPage : metricsPage.results;
      const experiments = experimentsPage.results || [];
      const featureStates: FlagsmithFeatureState[] = [];

      for (const feature of FEATURE_CATALOG) {
        const def = this.definitions.get(feature.feature_name);
        if (!def) continue;
        const flag = await flagsmithJson<ApiFlag>(['flag', 'get', feature.feature_name]).catch((err) => {
          if (err instanceof FlagsmithCliError) return null;
          throw err;
        });
        const featureInfo = flag
          ? await flagsmithJson<{ id: number }>(['feature', 'get', feature.feature_name])
          : null;

        // Newest experiment on this feature wins: completed ones stay in Flagsmith as history.
        const latest = experiments
          .filter((e) => e.feature?.name === feature.feature_name)
          .sort((a, b) => b.id - a.id)[0];
        const detail = latest
          ? (await flagsmithApi<ApiExperiment>(`api/v1/environments/${env}/experiments/${latest.id}/`)).data
          : null;

        const optionIdByKey = new Map<string, number>();
        for (const v of flag?.variants || []) {
          if (v.key) optionIdByKey.set(v.key, v.id);
        }

        const weights = new Map<string, number>();
        const useRollout = detail && detail.status !== 'completed' && detail.experiment_rollout;
        let allocated = 0;
        for (const variant of feature.variants) {
          const optionId = optionIdByKey.get(variant.key);
          let weight = 0;
          if (useRollout) {
            weight =
              detail.experiment_rollout?.multivariate_feature_state_values.find(
                (mv) => mv.multivariate_feature_option === optionId
              )?.percentage_allocation ?? 0;
          } else {
            weight = flag?.variants.find((v) => v.id === optionId)?.weight ?? 0;
          }
          weights.set(variant.key, weight);
          allocated += weight;
        }
        weights.set(feature.control.key, Math.max(0, Number((100 - allocated).toFixed(4))));

        const metricIdByFlagsmithId = new Map<number, string>();
        for (const catalogMetric of def.metrics) {
          const match = metrics.find(
            (m) =>
              m.definition?.event === catalogMetric.event_name &&
              m.aggregation === catalogMetric.aggregation.toLowerCase()
          );
          if (match) metricIdByFlagsmithId.set(match.id, catalogMetric.id);
        }

        const runtime: RuntimeExperiment = {
          flagsmithExperimentId: detail?.id ?? null,
          flagsmithStatus: detail?.status ?? 'missing',
          rolloutDecision: detail?.rollout_decision ?? null,
          rolloutVariantId: detail?.rollout_variant ?? null,
          startedAt: detail?.started_at ?? null,
          featureId: featureInfo?.id ?? 0,
          flagEnabled: flag?.enabled ?? false,
          optionIdByKey,
          weights,
          metricIdByFlagsmithId,
        };
        const previous = this.runtime.get(feature.feature_name);
        this.runtime.set(feature.feature_name, runtime);
        if (
          previous &&
          previous.flagsmithExperimentId !== null &&
          previous.flagsmithExperimentId !== runtime.flagsmithExperimentId
        ) {
          // A new Flagsmith experiment replaced the old one: the old ledger no longer applies.
          this.dropLedgerFor(feature.feature_name);
          this.official.delete(feature.feature_name);
        }

        def.flagsmith_experiment_id = runtime.flagsmithExperimentId ?? undefined;
        def.flagsmith_dashboard_url =
          runtime.flagsmithExperimentId !== null && this.endpoints.dashboardUrl
            ? `${this.endpoints.dashboardUrl}/project/${this.config.project}/environment/${env}/experiments/${runtime.flagsmithExperimentId}`
            : undefined;
        def.status =
          runtime.flagsmithStatus === 'running'
            ? 'RUNNING'
            : runtime.flagsmithStatus === 'paused'
            ? 'PAUSED'
            : runtime.flagsmithStatus === 'completed'
            ? runtime.rolloutDecision === 'variant'
              ? 'PROMOTED_WINNER'
              : 'GUARDRAIL_HALTED'
            : 'NOT_STARTED';
        def.updated_at = new Date().toISOString();

        featureStates.push({
          feature: {
            id: runtime.featureId,
            name: feature.feature_name,
            type: 'MULTIVARIATE',
            description: feature.description,
          },
          enabled: runtime.flagEnabled,
          multivariate_feature_state_values: getCatalogArms(feature.feature_name).map((arm) => ({
            id: optionIdByKey.get(arm.key) ?? 0,
            key: arm.key,
            label: arm.label,
            value: arm.key,
            default_percentage_allocation: weights.get(arm.key) ?? 0,
            description: arm.description,
            config_payload: arm.config,
          })),
          updated_at: new Date().toISOString(),
        });
      }

      this.envDoc = {
        api_key: env,
        name: environment.name,
        project: { id: this.config.project, name: project.name },
        feature_states: featureStates,
        updated_at: new Date().toISOString(),
      };
      const warehouse = warehouses[0];
      if (this.sdkEventsOff && warehouse && warehouse.status !== 'errored') {
        // The SDK turns event tracking off for good after a 401 or 403 (on Cloud: no warehouse
        // yet). Now that a warehouse exists, start a fresh client so events flow again.
        const old = this.sdk;
        this.sdk = this.createSdk();
        this.sdkEventsOff = false;
        this.eventsFault = null;
        void old.close().catch(() => undefined);
      }
      this.status = {
        ...this.status,
        connected: true,
        environment_name: environment.name,
        project: { id: this.config.project, name: project.name },
        flagsmith_version: version?.image_tag ?? null,
        is_cloud: version?.is_saas ?? this.endpoints.isCloud,
        sdk_version: readSdkVersion(),
        warehouse: warehouse
          ? {
              type: warehouse.warehouse_type ?? null,
              status: warehouse.status,
              status_detail: warehouse.status_detail ?? null,
              total_events_received: warehouse.total_events_received,
              last_event_received_at: warehouse.last_event_received_at,
            }
          : null,
        last_error: null,
      };
      this.cache.clear();
    } catch (err) {
      this.status = {
        ...this.status,
        connected: false,
        last_error: err instanceof Error ? err.message : String(err),
      };
      throw err;
    }
  }

  public getStatus(): FlagsmithConnectionStatus {
    return {
      ...this.status,
      sentinel_armed: this.sentinelArmed.value,
      events_rejected: this.eventsRejected,
      events_fault: this.eventsFault,
    };
  }

  public getEnvironmentDocument(): FlagsmithEnvironmentDocument {
    return this.envDoc;
  }

  public getExperiments(): FlagsmithExperimentDefinition[] {
    return Array.from(this.definitions.values());
  }

  public getExperimentByFeature(featureName: string): FlagsmithExperimentDefinition | undefined {
    return this.definitions.get(featureName);
  }

  // ---------------------------------------------------------------------------
  // Evaluation and events (official Node SDK)
  // ---------------------------------------------------------------------------

  /**
   * Evaluates an experiment flag for an identity with the Flagsmith SDK. With `recordExposure`
   * (the default) this is `getExperimentFlag`, which also sends the exposure to Flagsmith when
   * the identity is enrolled; without it, the flag is read with `getIdentityFlags` and nothing is
   * recorded.
   */
  public async evaluateFlag(
    featureName: string,
    identityId: string,
    traits: Traits = {},
    options: { recordExposure?: boolean } = { recordExposure: true }
  ): Promise<FlagsmithEvaluatedFlag> {
    const feature = getCatalogFeature(featureName);
    if (!feature) {
      throw new Error(`Feature "${featureName}" is not in the Flagr experiment catalog.`);
    }
    const recordExposure = options.recordExposure !== false;
    const flag = recordExposure
      ? await this.sdk.getExperimentFlag(featureName, identityId, traits)
      : // Transient: Flagsmith evaluates the identity without storing it, so a read stays a read.
        (await this.sdk.getIdentityFlags(identityId, traits, true)).getFlag(featureName);
    const evaluated = this.toEvaluatedFlag(featureName, flag);

    if (recordExposure && evaluated.in_experiment && evaluated.enabled) {
      this.recordExposure(evaluated, identityId, traits);
    }
    return evaluated;
  }

  public async evaluateAllFlags(
    identityId: string,
    traits: Traits = {},
    options: { recordExposure?: boolean } = { recordExposure: false }
  ): Promise<FlagsmithEvaluatedFlag[]> {
    const out: FlagsmithEvaluatedFlag[] = [];
    for (const feature of FEATURE_CATALOG) {
      out.push(await this.evaluateFlag(feature.feature_name, identityId, traits, options));
    }
    return out;
  }

  /**
   * After experiments are started or replaced, the SDK API keeps answering from the previous
   * environment document for a few seconds (longer on Flagsmith Cloud's Edge API). Visitors
   * evaluated in that window are not in the new experiment, so their exposures would be missing.
   * This waits until a throwaway, transient evaluation reports each running experiment's id.
   * Returns the features that were still stale when it gave up.
   */
  public async waitUntilExperimentsAreServed(timeoutMs = 30_000): Promise<string[]> {
    const deadline = Date.now() + timeoutMs;
    let stale: string[] = [];
    for (let attempt = 0; ; attempt++) {
      stale = [];
      for (const [featureName, runtime] of this.runtime) {
        if (runtime.flagsmithStatus !== 'running' || runtime.flagsmithExperimentId === null) continue;
        try {
          const probe = await this.evaluateFlag(featureName, `flagr_probe_${Date.now()}_${attempt}`, {}, { recordExposure: false });
          if (probe.flagsmith_experiment_id !== runtime.flagsmithExperimentId) stale.push(featureName);
        } catch {
          stale.push(featureName);
        }
      }
      if (stale.length === 0 || Date.now() > deadline) return stale;
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }

  private toEvaluatedFlag(featureName: string, flag: unknown): FlagsmithEvaluatedFlag {
    const feature = getCatalogFeature(featureName)!;
    const arms = getCatalogArms(featureName);
    const real = flag instanceof Flag ? flag : null;
    const base = flag as { enabled?: boolean; value?: unknown };
    const flagsmithVariant = real?.variant;
    const arm =
      (flagsmithVariant && flagsmithVariant !== FLAGSMITH_CONTROL_KEY
        ? arms.find((a) => a.key === flagsmithVariant)
        : undefined) || feature.control;
    const enabled = Boolean(base?.enabled);
    const reason = real?.reason || (real ? 'DEFAULT' : 'FLAG_NOT_FOUND');
    const inExperiment = Boolean(real?.experiment?.inExperiment);
    // The arm's remote config is whatever Flagsmith returned as the flag value; the catalog copy
    // is only a fallback for a value that is not JSON.
    const remoteConfig = parseConfig(base?.value);

    return {
      feature_id: real?.featureId ?? 0,
      feature_name: featureName,
      enabled,
      variant_key: arm.key,
      variant_label: enabled ? arm.label : `${arm.label} (flag disabled)`,
      value: arm.key,
      config_payload: Object.keys(remoteConfig).length > 0 ? remoteConfig : arm.config,
      // An experiment rollout is a Flagsmith segment with a percentage split inside it, so the
      // control arm of a running experiment reports `TARGETING_MATCH; segment=experiment-N-rollout`
      // while the other arms report `SPLIT`. Both are the experiment's own split.
      allocation_reason: !enabled
        ? 'KILL_SWITCH_DISABLED'
        : inExperiment || reason.startsWith('SPLIT')
        ? 'MULTIVARIATE_HASH_BUCKET'
        : reason.startsWith('TARGETING_MATCH')
        ? 'SEGMENT_OVERRIDE'
        : 'DEFAULT_FALLBACK',
      flagsmith_reason: reason,
      in_experiment: inExperiment,
      flagsmith_experiment_id: real?.experiment?.id,
    };
  }

  private recordExposure(evaluated: FlagsmithEvaluatedFlag, identityId: string, traits: Traits): void {
    const def = this.definitions.get(evaluated.feature_name);
    const runtime = this.runtime.get(evaluated.feature_name);
    if (!def || !runtime || runtime.flagsmithExperimentId === null) return;
    // Only mirror exposures for the experiment Flagr is tracking.
    if (evaluated.flagsmith_experiment_id !== runtime.flagsmithExperimentId) return;

    const key = `${evaluated.feature_name}:${identityId}`;
    if (this.exposureIndex.has(key)) return; // Flagsmith counts an identity once, in its first variant.
    this.exposureIndex.set(key, evaluated.variant_key);

    const exposure: FlagsmithExposureEvent = {
      id: `exp_evt_${this.exposures.length + 1}`,
      experiment_id: def.id,
      feature_name: evaluated.feature_name,
      variant_key: evaluated.variant_key,
      identity_id: identityId,
      traits: { ...traits },
      allocation_reason: evaluated.allocation_reason,
      timestamp: new Date().toISOString(),
    };
    this.exposures.push(exposure);
    this.appendLedger({
      t: 'x',
      fx: runtime.flagsmithExperimentId,
      feature: evaluated.feature_name,
      variant: evaluated.variant_key,
      identity: identityId,
      traits: { ...traits },
      ts: exposure.timestamp,
    });
  }

  /**
   * Sends a conversion event to Flagsmith with the SDK's `trackEvent`. Flagsmith joins it to the
   * identity's exposure when it computes results. The event is mirrored in the local ledger only
   * if this process saw that identity's exposure in a running experiment that measures the event.
   */
  public trackEvent(
    eventName: string,
    params: { identityId: string; traits?: Traits; value?: number; featureName?: string; metadata?: Record<string, unknown> }
  ): FlagsmithTrackedEvent[] {
    const traits = params.traits || {};
    const numericValue = params.value !== undefined ? Number(params.value) : 1;

    this.sdk.trackEvent(eventName, {
      identifier: params.identityId,
      value: numericValue,
      traits,
      metadata: params.metadata,
    });

    const recorded: FlagsmithTrackedEvent[] = [];
    for (const def of this.definitions.values()) {
      if (params.featureName && def.feature_name !== params.featureName) continue;
      if (!def.metrics.some((m) => m.event_name === eventName)) continue;
      const runtime = this.runtime.get(def.feature_name);
      if (!runtime || runtime.flagsmithStatus !== 'running' || runtime.flagsmithExperimentId === null) continue;
      const variantKey = this.exposureIndex.get(`${def.feature_name}:${params.identityId}`);
      if (!variantKey) continue;

      const evt: FlagsmithTrackedEvent = {
        id: `trk_${this.trackedEvents.length + 1}`,
        event_name: eventName,
        experiment_id: def.id,
        feature_name: def.feature_name,
        variant_key: variantKey,
        identity_id: params.identityId,
        traits: { ...traits },
        value: numericValue,
        metadata: params.metadata,
        timestamp: new Date().toISOString(),
      };
      this.trackedEvents.push(evt);
      recorded.push(evt);
      this.appendLedger({
        t: 'e',
        fx: runtime.flagsmithExperimentId,
        feature: def.feature_name,
        variant: variantKey,
        identity: params.identityId,
        traits: { ...traits },
        ts: evt.timestamp,
        event: eventName,
        value: numericValue,
      });
    }
    return recorded;
  }

  /** Sends every buffered exposure and event to Flagsmith now. */
  public async flushEvents(): Promise<void> {
    await this.sdk.flushEvents();
  }

  public async close(): Promise<void> {
    await this.sdk.close(5000);
  }

  /**
   * Whether the guardrail sentinel may act, read from the `flagr_sentinel_armed` flag in Flagsmith
   * (cached for 15 seconds). If Flagsmith cannot answer, the last known value is kept.
   */
  public async isSentinelArmed(): Promise<boolean> {
    if (Date.now() - this.sentinelArmed.at < 15_000) return this.sentinelArmed.value;
    try {
      const flags = await this.sdk.getEnvironmentFlags();
      this.sentinelArmed = { value: flags.isFeatureEnabled(SENTINEL_FLAG), at: Date.now() };
    } catch {
      this.sentinelArmed = { ...this.sentinelArmed, at: Date.now() };
    }
    return this.sentinelArmed.value;
  }

  /**
   * Reads the `flagr_concierge_fault` flag from Flagsmith (cached for three seconds). While it is
   * on, its value is the number of milliseconds the upsell agent waits before answering.
   */
  public async getConciergeFaultDelayMs(): Promise<number> {
    if (Date.now() - this.fault.at < 3000) return this.fault.delayMs;
    try {
      const flag = (await this.sdk.getEnvironmentFlags()).getFlag(FAULT_FLAG);
      const delay = Number(flag.value);
      this.fault = { delayMs: flag.enabled && Number.isFinite(delay) && delay > 0 ? delay : 0, at: Date.now() };
    } catch {
      this.fault = { ...this.fault, at: Date.now() };
    }
    return this.fault.delayMs;
  }

  /**
   * Turns the fault flag on or off with the Flagsmith CLI. The CLI asks for confirmation before
   * changing a flag; the person who pressed the button in Flagr is that confirmation, so `--yes`
   * is passed here and nowhere else in Flagr.
   */
  public async setConciergeFault(enabled: boolean, delayMs = FAULT_DELAY_MS): Promise<CLIExecutionResult> {
    const result = await runFlagsmith(
      enabled
        ? ['flag', 'update', FAULT_FLAG, '--enable', '--value', String(Math.round(delayMs)), '--type', 'integer', '--yes']
        : ['flag', 'disable', FAULT_FLAG, '--yes']
    );
    this.cache.clear();
    this.fault = { delayMs: 0, at: 0 };
    this.recordAudit({
      actor: 'flagr-operator',
      actor_type: 'FLAGSMITH_CLI',
      action: enabled ? 'FAULT_FLAG_ENABLED' : 'FAULT_FLAG_DISABLED',
      feature_name: FAULT_FLAG,
      details:
        result.exit_code === 0
          ? enabled
            ? `The fault flag is on in Flagsmith with a value of ${Math.round(delayMs)}: the upsell agent now waits that many milliseconds before every answer.`
            : 'The fault flag is off in Flagsmith again.'
          : `Could not change the fault flag: ${result.stderr || result.stdout}`,
      cli_equivalent: result.command,
    });
    return result;
  }

  // ---------------------------------------------------------------------------
  // Flagsmith's own results
  // ---------------------------------------------------------------------------

  public getOfficialResults(featureName: string): OfficialExperimentResults | null {
    return this.official.get(featureName) || null;
  }

  /**
   * Reads Flagsmith's results for the experiment on a feature. With `requestRecompute`, first asks
   * Flagsmith to recompute them (it allows one refresh per five minutes and answers 429 otherwise)
   * and waits briefly for the new figures.
   */
  public async fetchOfficialResults(
    featureName: string,
    options: { requestRecompute?: boolean } = {}
  ): Promise<{ results: OfficialExperimentResults | null; throttled_for_seconds: number | null }> {
    const runtime = this.runtime.get(featureName);
    const def = this.definitions.get(featureName);
    if (!runtime || !def || runtime.flagsmithExperimentId === null) {
      return { results: null, throttled_for_seconds: null };
    }
    const base = `api/v1/environments/${this.config.environment}/experiments/${runtime.flagsmithExperimentId}`;
    let throttledFor: number | null = null;
    const before = this.official.get(featureName)?.as_of ?? null;

    if (options.requestRecompute && runtime.flagsmithStatus !== 'completed') {
      await this.flushEvents();
      try {
        await flagsmithApi(`${base}/results/refresh/`, { method: 'POST' });
      } catch (err) {
        if (err instanceof FlagsmithCliError && err.httpStatus === 429) {
          const match = /available in (\d+) seconds/.exec(err.result.stdout + err.result.stderr);
          throttledFor = match ? Number(match[1]) : 300;
        } else {
          throw err;
        }
      }
    }

    let payload = (await flagsmithApi<ApiResultsEnvelope>(`${base}/results/`)).data;
    if (options.requestRecompute && throttledFor === null) {
      // The task processor computes results asynchronously; poll until `as_of` moves.
      for (let i = 0; i < 20 && (payload.results?.as_of ?? null) === before; i++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        payload = (await flagsmithApi<ApiResultsEnvelope>(`${base}/results/`)).data;
      }
    }

    const raw = payload.results;
    if (!raw) {
      this.official.delete(featureName);
      return { results: null, throttled_for_seconds: throttledFor };
    }

    const metrics: Record<string, OfficialVariantResult[]> = {};
    for (const metric of raw.payload?.metrics || []) {
      const flagrMetricId = runtime.metricIdByFlagsmithId.get(metric.metric_id);
      if (!flagrMetricId) continue;
      metrics[flagrMetricId] = getCatalogArms(featureName).map((arm) => {
        const isControl = arm.key === def.control_variant_key;
        const flagsmithKey = isControl ? FLAGSMITH_CONTROL_KEY : arm.key;
        const stats = metric.variants?.[flagsmithKey];
        const inference = isControl ? null : metric.inference?.[flagsmithKey] ?? null;
        const n = stats?.n ?? 0;
        return {
          variant_key: arm.key,
          n,
          sum: Number((stats?.sum ?? 0).toFixed(4)),
          mean: n > 0 ? Number(((stats?.sum ?? 0) / n).toFixed(4)) : 0,
          lift_pct: pct(inference?.lift),
          ci_low_pct: pct(inference?.ci_low),
          ci_high_pct: pct(inference?.ci_high),
          chance_to_win_pct: pct(inference?.chance_to_win),
        };
      });
    }

    const results: OfficialExperimentResults = {
      flagsmith_experiment_id: runtime.flagsmithExperimentId,
      flagsmith_status: runtime.flagsmithStatus,
      as_of: raw.as_of,
      is_final: raw.is_final,
      refresh_requested_at: raw.refresh_requested_at,
      next_refresh_allowed_at:
        raw.refresh_requested_at && !raw.is_final
          ? new Date(new Date(raw.refresh_requested_at).getTime() + RESULTS_REFRESH_INTERVAL_MS).toISOString()
          : null,
      srm_p_value: raw.payload?.srm_p_value ?? null,
      last_error_at: raw.last_error_at,
      metrics,
    };
    this.official.set(featureName, results);
    return { results, throttled_for_seconds: throttledFor };
  }

  // ---------------------------------------------------------------------------
  // Rollout decisions (Flagsmith CLI)
  // ---------------------------------------------------------------------------

  private completeRequest(featureName: string, decision: RolloutDecision): { path: string; body: string } {
    const runtime = this.runtime.get(featureName);
    if (!runtime || runtime.flagsmithExperimentId === null) {
      throw new Error(`No Flagsmith experiment is bound to "${featureName}". Run "npm run flagsmith:bootstrap".`);
    }
    let body: Record<string, unknown> = { rollout_decision: 'control' };
    if (decision.decision === 'variant') {
      const optionId = runtime.optionIdByKey.get(decision.variantKey);
      if (optionId === undefined) {
        throw new Error(`Variant "${decision.variantKey}" has no Flagsmith option on "${featureName}".`);
      }
      body = { rollout_decision: 'variant', rollout_variant: optionId };
    }
    return {
      path: `api/v1/environments/${this.config.environment}/experiments/${runtime.flagsmithExperimentId}/complete/`,
      body: JSON.stringify(body),
    };
  }

  /** The exact CLI command that {@link completeExperiment} runs, for a human to read first. */
  public describeCompleteCommand(featureName: string, decision: RolloutDecision): string {
    const { path: apiPath, body } = this.completeRequest(featureName, decision);
    return formatCommand(['api', apiPath, '--input', '-'], body);
  }

  /**
   * Ends the Flagsmith experiment on a feature and sets what the flag serves afterwards: control,
   * or one variant at 100%. This is Flagsmith's own "End experiment" action, called through the
   * CLI. The flag is unlocked, and Flagr asks Flagsmith for the final results shortly afterwards.
   */
  public async completeExperiment(featureName: string, decision: RolloutDecision): Promise<CLIExecutionResult> {
    const { path: apiPath, body } = this.completeRequest(featureName, decision);
    await this.flushEvents();
    const result = await runFlagsmith(['api', apiPath, '--input', '-'], { input: body });
    if (result.exit_code === 0) {
      await this.refreshRuntime();
      await this.fetchOfficialResults(featureName).catch(() => undefined);
      this.scheduleFinalResults(featureName);
    }
    return result;
  }

  /**
   * Ending an experiment does not make Flagsmith recompute its results: the scorecard stays at the
   * last refresh until someone asks once more, and that last computation is the final one. Flagr
   * asks, after giving the events flushed just before the end time to reach the warehouse (which
   * takes longer on Flagsmith Cloud than on a local database).
   */
  private scheduleFinalResults(featureName: string): void {
    const runtime = this.runtime.get(featureName);
    if (!runtime || runtime.flagsmithExperimentId === null) return;
    const experimentId = runtime.flagsmithExperimentId;
    const base = `api/v1/environments/${this.config.environment}/experiments/${experimentId}`;
    const delayMs = Number(process.env.FLAGR_FINAL_RESULTS_DELAY_MS) || (this.status.is_cloud ? 120_000 : 3_000);
    const timer = setTimeout(async () => {
      try {
        // Flagsmith answers 400 when the results are already final; that is the state we want.
        await flagsmithApi(`${base}/results/refresh/`, { method: 'POST' }).catch(() => undefined);
        for (let i = 0; i < 30; i++) {
          if (this.runtime.get(featureName)?.flagsmithExperimentId !== experimentId) return;
          const { results } = await this.fetchOfficialResults(featureName);
          if (results?.is_final) return;
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      } catch {
        // The scorecard keeps the last figures Flagsmith computed.
      }
    }, delayMs);
    timer.unref();
  }

  // ---------------------------------------------------------------------------
  // Local ledger and audit trail
  // ---------------------------------------------------------------------------

  public getExposures(experimentId?: string): FlagsmithExposureEvent[] {
    if (!experimentId) return this.exposures;
    return this.exposures.filter((e) => e.experiment_id === experimentId);
  }

  public getTrackedEvents(experimentId?: string): FlagsmithTrackedEvent[] {
    if (!experimentId) return this.trackedEvents;
    return this.trackedEvents.filter((e) => e.experiment_id === experimentId);
  }

  public recordAudit(entry: Omit<FlagsmithAuditEntry, 'id' | 'timestamp'>): FlagsmithAuditEntry {
    const full: FlagsmithAuditEntry = {
      id: `aud_${Date.now().toString(36)}_${this.auditLog.length + 1}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.auditLog.unshift(full);
    return full;
  }

  public getAuditLog(): FlagsmithAuditEntry[] {
    return this.auditLog;
  }

  /** Puts back the decision log saved by an earlier run of this server (newest first). */
  public restoreAuditLog(entries: FlagsmithAuditEntry[]): void {
    if (Array.isArray(entries) && this.auditLog.length === 0) this.auditLog = entries.slice(0, 300);
  }

  /** Where this instance's state files live, and the environment they belong to. */
  public get statePath(): string {
    return this.ledgerFile.replace(/ledger-([^/]+)\.jsonl$/, 'session-$1.json');
  }

  private appendLedger(line: LedgerLine): void {
    try {
      fs.appendFileSync(this.ledgerFile, JSON.stringify(line) + '\n', 'utf8');
    } catch {
      // The ledger is a convenience for restarts; Flagsmith holds the real record.
    }
  }

  private loadLedger(): void {
    if (!fs.existsSync(this.ledgerFile)) return;
    const kept: string[] = [];
    for (const raw of fs.readFileSync(this.ledgerFile, 'utf8').split('\n')) {
      if (!raw.trim()) continue;
      let line: LedgerLine;
      try {
        line = JSON.parse(raw) as LedgerLine;
      } catch {
        continue;
      }
      const def = this.definitions.get(line.feature);
      const runtime = this.runtime.get(line.feature);
      if (!def || !runtime || runtime.flagsmithExperimentId !== line.fx) continue;
      kept.push(raw);
      if (line.t === 'x') {
        const key = `${line.feature}:${line.identity}`;
        if (this.exposureIndex.has(key)) continue;
        this.exposureIndex.set(key, line.variant);
        this.exposures.push({
          id: `exp_evt_${this.exposures.length + 1}`,
          experiment_id: def.id,
          feature_name: line.feature,
          variant_key: line.variant,
          identity_id: line.identity,
          traits: line.traits || {},
          allocation_reason: 'MULTIVARIATE_HASH_BUCKET',
          timestamp: line.ts,
        });
      } else if (line.event) {
        this.trackedEvents.push({
          id: `trk_${this.trackedEvents.length + 1}`,
          event_name: line.event,
          experiment_id: def.id,
          feature_name: line.feature,
          variant_key: line.variant,
          identity_id: line.identity,
          traits: line.traits || {},
          value: line.value ?? 1,
          timestamp: line.ts,
        });
      }
    }
    try {
      fs.writeFileSync(this.ledgerFile, kept.length ? kept.join('\n') + '\n' : '', 'utf8');
    } catch {
      // ignore: see appendLedger
    }
  }

  private dropLedgerFor(featureName: string): void {
    const def = this.definitions.get(featureName);
    if (!def) return;
    this.exposures = this.exposures.filter((e) => e.feature_name !== featureName);
    this.trackedEvents = this.trackedEvents.filter((e) => e.feature_name !== featureName);
    for (const key of Array.from(this.exposureIndex.keys())) {
      if (key.startsWith(`${featureName}:`)) this.exposureIndex.delete(key);
    }
    try {
      if (fs.existsSync(this.ledgerFile)) {
        const kept = fs
          .readFileSync(this.ledgerFile, 'utf8')
          .split('\n')
          .filter((raw) => raw.trim() && !raw.includes(`"feature":"${featureName}"`));
        fs.writeFileSync(this.ledgerFile, kept.length ? kept.join('\n') + '\n' : '', 'utf8');
      }
    } catch {
      // ignore: see appendLedger
    }
  }
}

function readSdkVersion(): string | null {
  try {
    const pkg = path.resolve(process.cwd(), 'node_modules/@flagsmith/nodejs/package.json');
    return (JSON.parse(fs.readFileSync(pkg, 'utf8')) as { version?: string }).version ?? null;
  } catch {
    return null;
  }
}

// --- Shapes of the Flagsmith API responses Flagr reads -----------------------

interface ApiExperiment {
  id: number;
  feature?: { id: number; name: string };
  status: 'created' | 'running' | 'paused' | 'completed';
  started_at: string | null;
  rollout_decision: 'control' | 'variant' | 'disable' | null;
  rollout_variant: number | null;
  experiment_rollout?: {
    rollout_percentage: number;
    multivariate_feature_state_values: Array<{ multivariate_feature_option: number; percentage_allocation: number }>;
  } | null;
}

interface ApiMetric {
  id: number;
  aggregation: string;
  definition?: { event?: string };
}

interface ApiWarehouse {
  warehouse_type?: string;
  status: string;
  status_detail?: string | null;
  total_events_received: number | null;
  last_event_received_at: string | null;
}

interface ApiFlag {
  enabled: boolean;
  variants: Array<{ id: number; key?: string; weight: number }>;
}

interface ApiResultsEnvelope {
  results: {
    as_of: string | null;
    last_error_at: string | null;
    refresh_requested_at: string | null;
    is_final: boolean;
    payload: {
      srm_p_value: number | null;
      metrics: Array<{
        metric_id: number;
        variants: Record<string, { n: number; sum: number; sum_squares: number }>;
        inference: Record<string, { lift: number; ci_low: number; ci_high: number; chance_to_win: number } | null>;
      }>;
    } | null;
  } | null;
}
