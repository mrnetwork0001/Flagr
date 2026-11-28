import { describe, it, expect, beforeEach } from 'vitest';
import { FlagsmithEngineClient } from '../src/flagsmith/flagsmithClient.js';
import { FlagsmithCLIRunner } from '../src/flagsmith/cliRunner.js';

describe('FlagsmithCLIRunner — Flagsmith CLI v2 Agent Skill Commands & Assertions', () => {
  let client: FlagsmithEngineClient;
  let cli: FlagsmithCLIRunner;

  beforeEach(() => {
    client = new FlagsmithEngineClient();
    cli = new FlagsmithCLIRunner(client);
  });

  it('1. lists all flags in tabular and --json formats via flagsmith flag list', () => {
    const tableRes = cli.executeCommand('flagsmith flag list');
    expect(tableRes.exit_code).toBe(0);
    expect(tableRes.stdout).toContain('exp_checkout_architecture');
    expect(tableRes.stdout).toContain('MULTIVARIATE');

    const jsonRes = cli.executeCommand('flagsmith flag list --json');
    expect(jsonRes.exit_code).toBe(0);
    const arr = JSON.parse(jsonRes.stdout);
    expect(Array.isArray(arr)).toBe(true);
    expect(arr.length).toBe(4);
  });

  it('2. generates static frontend SDK hydration state via flagsmith eval --js', () => {
    const jsRes = cli.executeCommand(
      'flagsmith eval --identity usr_frontend_ssr_01 --trait plan_tier=growth --js'
    );
    expect(jsRes.exit_code).toBe(0);
    const payload = JSON.parse(jsRes.stdout);
    expect(payload.identity).toBe('usr_frontend_ssr_01');
    expect(payload.traits.plan_tier).toBe('growth');
    expect(payload.flags.exp_checkout_architecture).toBeDefined();
    expect(payload.flags.exp_checkout_architecture.enabled).toBe(true);
  });

  it('3. exports complete local evaluation JSON via flagsmith environment document', () => {
    const docRes = cli.executeCommand('flagsmith environment document');
    expect(docRes.exit_code).toBe(0);
    const doc = JSON.parse(docRes.stdout);
    expect(doc.api_key).toContain('ser.flagr_prod_env');
    expect(doc.feature_states.length).toBe(4);
    expect(doc.segments.length).toBe(2);
  });

  it('4. updates multivariate percentage weights via flagsmith api PATCH', () => {
    const patchCmd = `flagsmith api /environments/ser.flagr_prod_env_2026_toggle_wars/features/exp_pricing_packaging_engine/ --method PATCH --data '{"weights":{"control_tier_cards":15,"variant_usage_slider":85}}'`;
    const patchRes = cli.executeCommand(patchCmd);
    expect(patchRes.exit_code).toBe(0);

    const parsed = JSON.parse(patchRes.stdout);
    const sliderAlloc = parsed.multivariate_allocations.find(
      (a: { key: string }) => a.key === 'variant_usage_slider'
    );
    expect(sliderAlloc.percentage_allocation).toBe(85);
  });

  it('5. rejects non-flagsmith binary invocations with exit code 127', () => {
    const badRes = cli.executeCommand('rm -rf /');
    expect(badRes.exit_code).toBe(127);
    expect(badRes.stderr).toContain('Only "flagsmith" CLI v2 commands are allowed');
  });
});
