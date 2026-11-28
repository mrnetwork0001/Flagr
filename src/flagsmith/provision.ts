import {
  CatalogFeature,
  FAULT_DELAY_MS,
  FAULT_FLAG,
  FEATURE_CATALOG,
  SENTINEL_FLAG,
  createDefaultExperiments,
} from './catalog.js';
import {
  FlagsmithCliError,
  flagsmithApi,
  flagsmithJson,
  isFlagsmithCloud,
  readProjectConfig,
  runFlagsmith,
} from './cli.js';
import { FlagsmithExperimentDefinition, FlagsmithMetricDefinition } from './types.js';

/**
 * Creates the experiment catalog in Flagsmith, using the Flagsmith CLI for every step:
 *
 *   flagsmith feature create <flag> --value <control config> --enabled
 *   flagsmith feature variant add <flag> --value <config> --key <key> --weight 0
 *   flagsmith api api/v1/environments/<env>/experiment-metrics/ --input -
 *   flagsmith api api/v1/environments/<env>/experiments/ --input -
 *   flagsmith api api/v1/environments/<env>/experiments/<id>/start/ -X POST
 *
 * Every function is idempotent: what already exists in Flagsmith is reused, not recreated.
 */

export interface ProvisionedExperiment {
  feature_name: string;
  feature_id: number;
  flagsmith_experiment_id: number;
  status: string;
  actions: string[];
}

interface CliFeature {
  id: number;
  name: string;
  variants?: Array<{ id: number; key?: string; value: string; weight: number }>;
}

interface ApiExperimentSummary {
  id: number;
  status: 'created' | 'running' | 'paused' | 'completed';
  feature?: { id: number; name: string };
}

interface ApiMetric {
  id: number;
  name: string;
  aggregation: string;
  direction: string;
  definition?: { event?: string };
}

async function cliOrThrow(args: string[], what: string): Promise<void> {
  const result = await runFlagsmith(args);
  if (result.exit_code !== 0) {
    throw new Error(`${what} failed (exit ${result.exit_code}): ${result.stderr || result.stdout}`);
  }
}

async function getFeature(name: string): Promise<CliFeature | null> {
  try {
    return await flagsmithJson<CliFeature>(['feature', 'get', name]);
  } catch (err) {
    if (err instanceof FlagsmithCliError) return null;
    throw err;
  }
}

/** Creates the multivariate flag and its keyed variants if they are missing. */
export async function ensureFeature(feature: CatalogFeature, actions: string[]): Promise<CliFeature> {
  let existing = await getFeature(feature.feature_name);
  if (!existing) {
    await cliOrThrow(
      [
        'feature',
        'create',
        feature.feature_name,
        '--value',
        JSON.stringify(feature.control.config),
        '--enabled',
        '--description',
        feature.description,
      ],
      `flagsmith feature create ${feature.feature_name}`
    );
    actions.push(`created flag ${feature.feature_name}`);
    existing = await getFeature(feature.feature_name);
  }
  for (const variant of feature.variants) {
    if (existing?.variants?.some((v) => v.key === variant.key)) continue;
    // Variants get weight 0 on the flag itself: the experiment rollout carries the real split.
    // A variant without a key records no exposures, so the key is not optional.
    await cliOrThrow(
      [
        'feature',
        'variant',
        'add',
        feature.feature_name,
        '--value',
        JSON.stringify(variant.config),
        '--key',
        variant.key,
        '--weight',
        '0',
      ],
      `flagsmith feature variant add ${feature.feature_name} ${variant.key}`
    );
    actions.push(`added variant ${variant.key}`);
  }
  const final = await getFeature(feature.feature_name);
  if (!final) throw new Error(`Feature ${feature.feature_name} is missing after creation.`);
  return final;
}

function metricDirection(metric: FlagsmithMetricDefinition): 'up' | 'down' {
  return metric.direction === 'DECREASE' ? 'down' : 'up';
}

function expectedDirection(metric: FlagsmithMetricDefinition): string {
  if (metric.role === 'GUARDRAIL') {
    return metric.direction === 'DECREASE' ? 'not_increase' : 'not_decrease';
  }
  return metric.direction === 'DECREASE' ? 'decrease' : 'increase';
}

/** Creates a Flagsmith metric for each catalog metric that has none, matched by event and aggregation. */
export async function ensureMetrics(
  environmentKey: string,
  def: FlagsmithExperimentDefinition,
  actions: string[]
): Promise<Map<string, number>> {
  const listPath = `api/v1/environments/${environmentKey}/experiment-metrics/`;
  const page = (await flagsmithApi<ApiMetric[] | { results: ApiMetric[] }>(`${listPath}?page_size=999`)).data;
  const existing = Array.isArray(page) ? page : page.results;
  const ids = new Map<string, number>();

  for (const metric of def.metrics) {
    const aggregation = metric.aggregation.toLowerCase();
    // Same event, aggregation and direction: a metric that differs in any of these is someone
    // else's and is left alone.
    let match = existing.find(
      (m) =>
        m.definition?.event === metric.event_name &&
        m.aggregation === aggregation &&
        m.direction === metricDirection(metric)
    );
    if (!match) {
      match = (
        await flagsmithApi<ApiMetric>(listPath, {
          body: {
            name: metric.label,
            description: metric.description,
            aggregation,
            direction: metricDirection(metric),
            definition: { version: 1, event: metric.event_name },
          },
        })
      ).data;
      existing.push(match);
      actions.push(`created metric "${metric.label}" (${aggregation} of ${metric.event_name})`);
    } else if (match.name !== metric.label) {
      // The catalog's wording changed since this metric was created: rename it, nothing else.
      try {
        await flagsmithApi(`${listPath}${match.id}/`, { method: 'PATCH', body: { name: metric.label } });
        actions.push(`renamed metric "${match.name}" to "${metric.label}"`);
        match.name = metric.label;
      } catch {
        // A cosmetic rename must never stop provisioning.
      }
    }
    ids.set(metric.id, match.id);
  }
  return ids;
}

/**
 * Makes sure a running Flagsmith experiment exists on the feature. With `forceNew`, a running
 * experiment is first ended on control (Flagsmith keeps it as history) and a fresh one is started.
 */
export async function ensureRunningExperiment(
  environmentKey: string,
  feature: CatalogFeature,
  def: FlagsmithExperimentDefinition,
  cliFeature: CliFeature,
  metricIds: Map<string, number>,
  actions: string[],
  opts: { forceNew?: boolean } = {}
): Promise<ApiExperimentSummary> {
  const base = `api/v1/environments/${environmentKey}/experiments/`;
  const page = (await flagsmithApi<{ results: ApiExperimentSummary[] }>(`${base}?page_size=100`)).data;
  let active = (page.results || [])
    .filter((e) => e.feature?.name === feature.feature_name && e.status !== 'completed')
    .sort((a, b) => b.id - a.id)[0];

  if (active && opts.forceNew) {
    if (active.status === 'created') {
      await flagsmithApi(`${base}${active.id}/`, { method: 'DELETE' });
      actions.push(`deleted unstarted experiment ${active.id}`);
    } else {
      await flagsmithApi(`${base}${active.id}/complete/`, { body: { rollout_decision: 'control' } });
      actions.push(`ended experiment ${active.id} on control`);
    }
    active = undefined as unknown as ApiExperimentSummary;
  }

  if (!active) {
    const variants = feature.variants.map((variant) => {
      const option = cliFeature.variants?.find((v) => v.key === variant.key);
      if (!option) throw new Error(`Variant ${variant.key} is missing on ${feature.feature_name}.`);
      return { multivariate_feature_option: option.id, percentage_allocation: variant.weight };
    });
    active = (
      await flagsmithApi<ApiExperimentSummary>(base, {
        body: {
          feature: cliFeature.id,
          name: def.title,
          hypothesis: def.hypothesis,
          metrics: def.metrics.map((m) => ({ metric: metricIds.get(m.id), expected_direction: expectedDirection(m) })),
          experiment_rollout: {
            enabled: true,
            rollout_percentage: 100,
            feature_state_value: { type: 'string', value: JSON.stringify(feature.control.config) },
            // Each variant gets its share; control takes the remainder.
            multivariate_feature_state_values: variants,
          },
        },
      })
    ).data;
    actions.push(`created experiment ${active.id}`);
  }

  if (active.status !== 'running') {
    active = (await flagsmithApi<ApiExperimentSummary>(`${base}${active.id}/start/`, { method: 'POST' })).data;
    actions.push(`started experiment ${active.id}`);
  }
  if (active.status !== 'running') {
    throw new Error(`Experiment ${active.id} on ${feature.feature_name} is "${active.status}", expected "running".`);
  }
  return active;
}

/** Creates the fault flag, switched off. Its value is the delay it injects, in milliseconds. */
export async function ensureFaultFlag(actions: string[]): Promise<void> {
  if (await getFeature(FAULT_FLAG)) return;
  await cliOrThrow(
    [
      'feature',
      'create',
      FAULT_FLAG,
      '--value',
      String(FAULT_DELAY_MS),
      '--description',
      'While on, the upsell concierge agent waits this many milliseconds before each answer. Used to show the sentinel a real regression.',
    ],
    `flagsmith feature create ${FAULT_FLAG}`
  );
  actions.push(`created flag ${FAULT_FLAG} (off)`);
}

/** Creates the on/off flag that arms the guardrail sentinel. */
export async function ensureSentinelFlag(actions: string[]): Promise<void> {
  if (await getFeature(SENTINEL_FLAG)) return;
  await cliOrThrow(
    [
      'feature',
      'create',
      SENTINEL_FLAG,
      '--enabled',
      '--description',
      'Arms the Flagr guardrail sentinel. Turn off to stop it ending experiments on a guardrail breach.',
    ],
    `flagsmith feature create ${SENTINEL_FLAG}`
  );
  actions.push(`created flag ${SENTINEL_FLAG}`);
}

interface ApiWarehouseConnection {
  warehouse_type?: string;
  status: string;
  status_detail?: string | null;
}

const WAREHOUSE_DOCS = 'https://docs.flagsmith.com/experimentation/connect-a-warehouse';

/**
 * Makes sure the environment has an experiment warehouse and returns "<type> (<status>)".
 *
 * An existing connection is reused whatever its type, unless Flagsmith reports it as errored.
 * With none, a self-hosted instance gets the "Flagsmith database" warehouse. Flagsmith Cloud does
 * not offer that one, and choosing a warehouse there is the account owner's decision, so on Cloud
 * this stops and says where to enable it.
 */
export async function ensureWarehouse(
  environmentKey: string,
  actions: string[],
  opts: { apiUrl?: string } = {}
): Promise<string> {
  const listPath = `api/v1/environments/${environmentKey}/warehouse-connections/`;
  const existing = (await flagsmithApi<ApiWarehouseConnection[]>(`${listPath}?exclude_event_stats=true`)).data;
  const describe = (c: ApiWarehouseConnection) => `${c.warehouse_type ?? 'warehouse'} (${c.status})`;
  if (existing.length > 0) {
    const connection = existing[0];
    if (connection.status === 'errored') {
      throw new Error(
        `The environment's ${connection.warehouse_type ?? ''} warehouse connection is in an error state` +
          `${connection.status_detail ? `: ${connection.status_detail}` : ''}. Fix it in Environment Settings > Warehouse, then run this again.`
      );
    }
    return describe(connection);
  }

  const apiUrl = opts.apiUrl ?? readProjectConfig().apiUrl;
  const version = await fetch(`${apiUrl}/version/`, { signal: AbortSignal.timeout(10_000) })
    .then((r) => (r.ok ? (r.json() as Promise<{ is_saas?: boolean }>) : null))
    .catch(() => null);
  if (version?.is_saas === true || (version === null && isFlagsmithCloud(apiUrl))) {
    throw new Error(
      'This environment has no experiment warehouse. On Flagsmith Cloud, enable one in ' +
        `Environment Settings > Warehouse (${WAREHOUSE_DOCS}), then run this again.`
    );
  }
  const created = (
    await flagsmithApi<ApiWarehouseConnection>(listPath, {
      body: { warehouse_type: 'postgres', config: { source: 'flagsmith_database' } },
    })
  ).data;
  actions.push('connected the Flagsmith database warehouse');
  return describe(created);
}

/**
 * Provisions every catalog experiment in the environment `flagsmith.json` points at.
 * `forceNew` starts fresh experiments (used by the "new experiment round" reset).
 */
export async function provisionCatalog(
  opts: { forceNew?: boolean; onlyFeature?: string } = {}
): Promise<{ environment_key: string; warehouse_status: string; experiments: ProvisionedExperiment[]; actions: string[] }> {
  const { environment, apiUrl } = readProjectConfig();
  const globalActions: string[] = [];
  const warehouseStatus = await ensureWarehouse(environment, globalActions, { apiUrl });
  await ensureSentinelFlag(globalActions);
  await ensureFaultFlag(globalActions);

  const definitions = createDefaultExperiments();
  const experiments: ProvisionedExperiment[] = [];
  for (const feature of FEATURE_CATALOG) {
    if (opts.onlyFeature && feature.feature_name !== opts.onlyFeature) continue;
    const def = definitions.find((d) => d.feature_name === feature.feature_name);
    if (!def) continue;
    const actions: string[] = [];
    const cliFeature = await ensureFeature(feature, actions);
    const metricIds = await ensureMetrics(environment, def, actions);
    const experiment = await ensureRunningExperiment(environment, feature, def, cliFeature, metricIds, actions, {
      forceNew: opts.forceNew,
    });
    experiments.push({
      feature_name: feature.feature_name,
      feature_id: cliFeature.id,
      flagsmith_experiment_id: experiment.id,
      status: experiment.status,
      actions,
    });
  }
  return { environment_key: environment, warehouse_status: warehouseStatus, experiments, actions: globalActions };
}
