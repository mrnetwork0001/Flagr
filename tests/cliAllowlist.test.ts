import { describe, expect, it } from 'vitest';
import { FlagsmithCLIRunner, explainRefusal, tokenize } from '../src/flagsmith/cliRunner.js';

describe('read-only browser terminal', () => {
  it('tokenizes quoted arguments such as --jq filters', () => {
    expect(tokenize(`flagsmith api api/v1/x/ --jq '.results[] | {id, status}'`)).toEqual([
      'flagsmith',
      'api',
      'api/v1/x/',
      '--jq',
      '.results[] | {id, status}',
    ]);
    expect(tokenize('flagsmith  flag   list')).toEqual(['flagsmith', 'flag', 'list']);
  });

  it('allows reads', () => {
    for (const cmd of [
      'flag list',
      'flag get exp_checkout_architecture --json',
      'feature get exp_checkout_architecture',
      'feature variant list exp_checkout_architecture',
      'evaluate exp_checkout_architecture --identity user-1 --trait plan_tier=growth',
      'eval --identity user-1 --js',
      'environment document',
      'api api/v1/environments/KEY/experiments/',
      'config',
      'auth status',
      '--version',
    ]) {
      expect(explainRefusal(cmd.split(' ')), cmd).toBeNull();
    }
  });

  it('refuses anything that could change Flagsmith', () => {
    for (const cmd of [
      'flag disable exp_checkout_architecture',
      'flag update exp_checkout_architecture --weight variant_a_ai_drawer=100',
      'feature create new-flag',
      'feature delete exp_checkout_architecture --yes',
      'feature variant add exp_checkout_architecture --value x',
      'environment key create Production',
      'segment create vip',
      'init',
      'logout',
      'api api/v1/environments/KEY/experiments/2/complete/ -X POST',
      'api api/v1/environments/KEY/experiments/2/complete/ --input -',
      'api api/v1/projects/ -F name=x',
      'evaluate exp_checkout_architecture --identity u --persist',
      'api https://example.com/steal',
    ]) {
      expect(explainRefusal(cmd.split(' ')), cmd).not.toBeNull();
    }
  });

  it('is not fooled by a global flag whose value looks like a read command', () => {
    // Cobra would parse this as project "evaluate", command "flag disable".
    expect(explainRefusal('-p evaluate flag disable exp_checkout_architecture'.split(' '))).not.toBeNull();
    expect(explainRefusal('--json flag disable exp_checkout_architecture'.split(' '))).not.toBeNull();
  });

  it('refuses flags that would point the CLI at another server or skip confirmation', () => {
    expect(explainRefusal('flag list --api-url https://example.com'.split(' '))).not.toBeNull();
    expect(explainRefusal('flag list --api-url=https://example.com'.split(' '))).not.toBeNull();
    expect(explainRefusal('flag list --yes'.split(' '))).not.toBeNull();
    // --api is the CLI's hidden alias for --api-url.
    expect(explainRefusal('flag list --api https://example.com'.split(' '))).not.toBeNull();
    expect(explainRefusal('flag list --api=https://example.com'.split(' '))).not.toBeNull();
  });

  it('refuses reads that store an identity or print credentials', () => {
    // With --sdk the request goes to the SDK API, where GET /identities/ creates the identity.
    expect(explainRefusal('api api/v1/identities/?identifier=someone --sdk'.split(' '))).not.toBeNull();
    expect(explainRefusal('environment key list'.split(' '))).not.toBeNull();
    expect(explainRefusal('api api/v1/environments/KEY/api-keys/'.split(' '))).not.toBeNull();
    expect(explainRefusal('api api/v1/organisations/1/master-api-keys/'.split(' '))).not.toBeNull();
  });

  it('never runs a refused or non-flagsmith command', async () => {
    const runner = new FlagsmithCLIRunner();
    const refused = await runner.executeCommand('flagsmith flag disable exp_checkout_architecture');
    expect(refused.exit_code).toBe(126);
    expect(refused.stdout).toBe('');

    const other = await runner.executeCommand('rm -rf /tmp/anything');
    expect(other.exit_code).toBe(127);

    const chained = await runner.executeCommand('flagsmith flag list; flagsmith flag disable x');
    // No shell is involved: "list;" is simply not a known subcommand.
    expect(chained.exit_code).toBe(126);
  });
});
