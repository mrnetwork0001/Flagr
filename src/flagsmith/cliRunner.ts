import { runFlagsmith } from './cli.js';
import { CLIExecutionResult } from './types.js';

/**
 * Runs Flagsmith CLI commands typed into the browser terminal, against the real `flagsmith`
 * binary. The terminal is read-only: a web page is the wrong place to hold the keys to
 * production, so anything that could change Flagsmith is refused here. Changes go through the
 * sentinel (control only) or the human approval gate.
 */

/** `<command> <subcommand>` pairs that only read. */
const READ_ONLY = new Set([
  'flag list',
  'flag get',
  'feature list',
  'feature get',
  'segment list',
  'segment get',
  'environment list',
  'environment get',
  'environment document',
  'env list',
  'env get',
  'env document',
  'project list',
  'project get',
  'organisation list',
  'org list',
  'auth status',
]);

/** Flags that take no part in changing state but could redirect the CLI elsewhere. */
const FORBIDDEN_FLAGS = new Set([
  '--api-url',
  // The CLI's hidden alias for --api-url.
  '--api',
  // Sends the request to the SDK API with the environment key, where a GET can still store an identity.
  '--sdk',
  '--sdk-api-url',
  '--config-path',
  '-c',
  '--yes',
  '--persist',
  '--input',
  '-X',
  '--method',
  '-F',
  '--field',
  '-f',
  '--raw-field',
  '-H',
  '--header',
]);

export function tokenize(input: string): string[] {
  const result: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hasToken = false;
  for (const ch of input) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
    } else if (/\s/.test(ch)) {
      if (current.length > 0 || hasToken) result.push(current);
      current = '';
      hasToken = false;
    } else {
      current += ch;
    }
  }
  if (current.length > 0 || hasToken) result.push(current);
  return result;
}

/** Returns why a command is refused, or null when it is a permitted read. */
export function explainRefusal(args: string[]): string | null {
  for (const arg of args) {
    const name = arg.split('=')[0];
    if (FORBIDDEN_FLAGS.has(name)) {
      return `"${name}" is not allowed in the read-only terminal.`;
    }
  }
  if (args.length === 0) return null;
  if (args.length === 1 && ['--help', '-h', '--version', '-v', 'help'].includes(args[0])) return null;

  // The command path must be the literal leading tokens. Allowing a global flag first would let
  // its value masquerade as the command (`-p evaluate flag disable x` runs `flag disable`).
  const [command, sub, third] = args;
  if (command.startsWith('-')) {
    return 'Put the command first, then its flags (for example "flagsmith flag list --json").';
  }

  if (command === 'config') return null;
  if (command === 'evaluate' || command === 'eval') return null;
  if (command === 'api') {
    // Without a method or body flag (both refused above) `flagsmith api` is always a GET.
    if (!/^\/?api\/v[12]\//.test(sub || '')) return 'Only "flagsmith api api/v1/..." GET requests are allowed.';
    // Key listings hand out credentials (server-side SDK keys, organisation API keys).
    if (/api-keys|\/keys\//i.test(sub || '')) return 'Paths that list API keys are not readable from the browser terminal.';
    return null;
  }
  if (command === 'feature' && sub === 'variant' && third === 'list') return null;
  if (READ_ONLY.has(`${command} ${sub}`)) return null;
  return `"flagsmith ${[command, sub].filter(Boolean).join(' ')}" can change Flagsmith, so it is refused here. Run it in your own terminal if you mean it.`;
}

export class FlagsmithCLIRunner {
  /**
   * Executes one command line such as
   * `flagsmith evaluate exp_checkout_architecture --identity user-123 --trait plan_tier=growth`.
   */
  public async executeCommand(rawCommand: string): Promise<CLIExecutionResult> {
    const command = rawCommand.trim();
    const refuse = (exitCode: number, stderr: string): CLIExecutionResult => ({
      command,
      exit_code: exitCode,
      stdout: '',
      stderr,
      duration_ms: 0,
      executed_at: new Date().toISOString(),
    });

    const tokens = tokenize(command);
    if (tokens.length === 0) {
      return refuse(1, 'Empty command. Try: flagsmith flag list');
    }
    if (tokens[0] !== 'flagsmith') {
      return refuse(127, `Unknown command "${tokens[0]}". Only the Flagsmith CLI is available here.`);
    }
    const args = tokens.slice(1);
    const refusal = explainRefusal(args);
    if (refusal) {
      return refuse(126, refusal);
    }
    const result = await runFlagsmith(args.length > 0 ? args : ['--help'], { timeoutMs: 20_000 });
    return { ...result, command };
  }
}
