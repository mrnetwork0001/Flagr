import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isBound, runFlagsmith } from '../src/flagsmith/cli.js';
import { FlagsmithCLIRunner } from '../src/flagsmith/cliRunner.js';
import { FEATURE_CATALOG, getCatalogArms } from '../src/flagsmith/catalog.js';
import { FlagsmithGateway } from '../src/flagsmith/flagsmithClient.js';

/**
 * These run against the real Flagsmith instance this directory is bound to, through the real SDK
 * and the real CLI. They only read: no exposure is recorded, no event is sent and nothing in
 * Flagsmith is changed, so they are safe to run while a demo is in progress.
 *
 * They are skipped when this directory is not bound to an instance, or the Flagsmith CLI cannot
 * authenticate against it (for example in CI without Docker). Whether it can is the CLI's own
 * answer, so a `flagsmith login` on Flagsmith Cloud counts as much as the local key file.
 * Run "npm run flagsmith:up && npm run flagsmith:bootstrap" first.
 */
const hasInstance = isBound() && (await runFlagsmith(['auth', 'status'])).exit_code === 0;

describe.skipIf(!hasInstance)('against a real Flagsmith instance', () => {
  let gateway: FlagsmithGateway;
  const stateDir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'flagr-test-'));

  beforeAll(async () => {
    gateway = await FlagsmithGateway.connect({ stateDir });
  });

  afterAll(async () => {
    await gateway?.close();
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  it('connects with CLI v2 and finds a usable experiment warehouse', () => {
    const status = gateway.getStatus();
    expect(status.connected).toBe(true);
    expect(Number(status.cli_version?.split('.')[0])).toBeGreaterThanOrEqual(2);
    // Flagsmith Cloud's managed warehouse reads "created" or "pending_connection" until the
    // dashboard has polled it, so the check is that one exists and is not in an error state.
    expect(status.warehouse, 'the environment has no warehouse connection').not.toBeNull();
    expect(status.warehouse?.status).not.toBe('errored');
    expect(status.events_rejected).toBe(0);
    expect(status.project.name).not.toBe('');
  });

  it('binds every catalog experiment to a Flagsmith experiment', () => {
    for (const exp of gateway.getExperiments()) {
      expect(exp.flagsmith_experiment_id, exp.feature_name).toBeTypeOf('number');
      expect(exp.status).not.toBe('NOT_STARTED');
    }
  });

  it('reads a traffic split from Flagsmith that sums to 100% for every flag', () => {
    for (const state of gateway.getEnvironmentDocument().feature_states) {
      const total = state.multivariate_feature_state_values.reduce((s, v) => s + v.default_percentage_allocation, 0);
      expect(total, state.feature.name).toBeCloseTo(100, 4);
    }
  });

  it('gets an arm and its remote config from the SDK, the same arm every time', async () => {
    for (const feature of FEATURE_CATALOG) {
      const keys = getCatalogArms(feature.feature_name).map((a) => a.key);
      const first = await gateway.evaluateFlag(feature.feature_name, 'flagr-readonly-probe', {}, { recordExposure: false });
      const second = await gateway.evaluateFlag(feature.feature_name, 'flagr-readonly-probe', {}, { recordExposure: false });
      expect(keys).toContain(first.variant_key);
      expect(second.variant_key).toBe(first.variant_key);
      expect(first.flagsmith_reason).not.toBe('FLAG_NOT_FOUND');
      // The config is what Flagsmith stores for that arm.
      const arm = getCatalogArms(feature.feature_name).find((a) => a.key === first.variant_key)!;
      expect(first.config_payload).toEqual(arm.config);
    }
    // Nothing was recorded by the read-only evaluations above.
    expect(gateway.getExposures()).toHaveLength(0);
  });

  it('agrees with the Flagsmith CLI about which arm an identity gets', async () => {
    const feature = FEATURE_CATALOG[0];
    const viaSdk = await gateway.evaluateFlag(feature.feature_name, 'flagr-readonly-probe', {}, { recordExposure: false });
    const viaCli = await runFlagsmith(['evaluate', feature.feature_name, '--identity', 'flagr-readonly-probe', '--jq', '.variant']);
    expect(viaCli.exit_code).toBe(0);
    const cliVariant = viaCli.stdout.trim();
    expect(cliVariant === 'control' ? feature.control.key : cliVariant).toBe(viaSdk.variant_key);
  });

  it('runs reads through the browser terminal and refuses writes before they reach the CLI', async () => {
    const runner = new FlagsmithCLIRunner();
    const list = await runner.executeCommand('flagsmith flag list --json');
    expect(list.exit_code).toBe(0);
    const names = (JSON.parse(list.stdout) as Array<{ feature: string }>).map((f) => f.feature);
    for (const feature of FEATURE_CATALOG) expect(names).toContain(feature.feature_name);

    const refused = await runner.executeCommand(`flagsmith flag disable ${FEATURE_CATALOG[0].feature_name}`);
    expect(refused.exit_code).toBe(126);
    const stillEnabled = await runFlagsmith(['flag', 'get', FEATURE_CATALOG[0].feature_name, '--jq', '.enabled']);
    expect(stillEnabled.stdout.trim()).toBe('true');
  });

  it('reads the sentinel switch from Flagsmith', async () => {
    expect(typeof (await gateway.isSentinelArmed())).toBe('boolean');
  });
});
