import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CLIExecutionResult } from './types.js';

/**
 * A thin wrapper around the real Flagsmith CLI (v2). Every admin action Flagr takes against
 * Flagsmith (reading experiments and results, ending an experiment, rolling out a winner) goes
 * through this binary, so the command Flagr shows a human is the command that actually ran.
 */

export const FLAGSMITH_BIN = process.env.FLAGSMITH_CLI_BIN || 'flagsmith';

/** Where `npm run flagsmith:bootstrap` writes the CLI credentials for the local instance. */
export const LOCAL_CREDENTIALS_FILE = path.resolve(
  process.cwd(),
  process.env.FLAGSMITH_CREDENTIALS_FILE || '.flagsmith-local/flagsmith.env'
);

export interface FlagsmithProjectConfig {
  project: number;
  organisation?: number;
  environment: string;
  apiUrl: string;
  /** `sdkApiUrl` from flagsmith.json, when `flagsmith init` wrote one. */
  sdkApiUrl?: string;
}

export const CLOUD_API_URL = 'https://api.flagsmith.com';
const CLOUD_EDGE_URL = 'https://edge.api.flagsmith.com';
const CLOUD_EVENTS_URL = 'https://events.api.flagsmith.com/';
const CLOUD_DASHBOARD_URL = 'https://app.flagsmith.com';

export function isFlagsmithCloud(apiUrl: string): boolean {
  try {
    return new URL(apiUrl).hostname === 'api.flagsmith.com';
  } catch {
    return false;
  }
}

/** Removes trailing slashes and a trailing `/api/v1`, so both spellings of an SDK URL are accepted. */
export function sdkBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '').replace(/\/+$/, '');
}

export interface FlagsmithEndpoints {
  /** Admin API host, no trailing slash. */
  apiUrl: string;
  isCloud: boolean;
  /** What the Node SDK takes as `apiUrl`: ends in `/api/v1/`. */
  sdkApiUrl: string;
  /** What the CLI takes as its SDK URL: the same host without `/api/v1`. */
  cliSdkApiUrl: string;
  /** What the Node SDK takes as `eventsApiUrl`; it appends `v1/events`. */
  eventsApiUrl: string;
  /** Where a person opens the dashboard. */
  dashboardUrl: string;
}

/**
 * The one place that decides which hosts Flagr talks to.
 *
 * Self-hosted Flagsmith serves flags, events and the dashboard from the API host. Flagsmith Cloud
 * splits them: flags on the Edge API, events on the events API, the dashboard on app.flagsmith.com.
 * An exported variable always wins, then `sdkApiUrl` from flagsmith.json.
 */
export function resolveEndpoints(
  config: Pick<FlagsmithProjectConfig, 'apiUrl' | 'sdkApiUrl'>,
  env: NodeJS.ProcessEnv = process.env
): FlagsmithEndpoints {
  const apiUrl = config.apiUrl.replace(/\/+$/, '');
  const isCloud = isFlagsmithCloud(apiUrl);
  const sdkBase = sdkBaseUrl(env.FLAGSMITH_SDK_API_URL || config.sdkApiUrl || (isCloud ? CLOUD_EDGE_URL : apiUrl));
  return {
    apiUrl,
    isCloud,
    sdkApiUrl: `${sdkBase}/api/v1/`,
    cliSdkApiUrl: sdkBase,
    eventsApiUrl: env.FLAGSMITH_EVENTS_API_URL || (isCloud ? CLOUD_EVENTS_URL : `${apiUrl}/api/`),
    // "none": the dashboard is not reachable by the people using this deployment, so no links.
    dashboardUrl:
      env.FLAGSMITH_DASHBOARD_URL === 'none'
        ? ''
        : (env.FLAGSMITH_DASHBOARD_URL || (isCloud ? CLOUD_DASHBOARD_URL : apiUrl)).replace(/\/+$/, ''),
  };
}

function configFile(cwd = process.cwd()): string {
  return path.resolve(cwd, process.env.FLAGSMITH_CONFIG_PATH || 'flagsmith.json');
}

/** True once `flagsmith init` has bound this directory to a project. */
export function isBound(cwd = process.cwd()): boolean {
  return fs.existsSync(configFile(cwd));
}

/** Reads the `flagsmith.json` that `flagsmith init` wrote for this directory. */
export function readProjectConfig(cwd = process.cwd()): FlagsmithProjectConfig {
  const file = configFile(cwd);
  if (!fs.existsSync(file)) {
    throw new Error(
      `No flagsmith.json in ${cwd}. Run "npm run flagsmith:up" and "npm run flagsmith:bootstrap" first, or "flagsmith init" against your own instance.`
    );
  }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<FlagsmithProjectConfig>;
  if (typeof raw.project !== 'number' || typeof raw.environment !== 'string') {
    throw new Error(`${file} is not a Flagsmith CLI v2 config (expected numeric "project" and string "environment").`);
  }
  return {
    project: raw.project,
    organisation: raw.organisation,
    environment: raw.environment,
    apiUrl: (process.env.FLAGSMITH_API_URL || raw.apiUrl || CLOUD_API_URL).replace(/\/+$/, ''),
    sdkApiUrl: typeof raw.sdkApiUrl === 'string' && raw.sdkApiUrl ? raw.sdkApiUrl : undefined,
  };
}

/**
 * Environment for the CLI process: the caller's environment plus the `export KEY=value` lines
 * from the local credentials file. Values already set in the environment win.
 *
 * Once the directory is bound, flagsmith.json decides which Flagsmith the CLI talks to, exactly as
 * it does for the gateway. The credentials file left behind by a local bootstrap then only
 * contributes its key, so it cannot pin the CLI to localhost after a switch to another instance.
 */
export function buildCliEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, FLAGSMITH_NO_INPUT: '1' };
  const bound = isBound();
  if (fs.existsSync(LOCAL_CREDENTIALS_FILE)) {
    for (const line of fs.readFileSync(LOCAL_CREDENTIALS_FILE, 'utf8').split('\n')) {
      const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
      if (!match) continue;
      if (bound && match[1] === 'FLAGSMITH_API_URL') continue;
      const value = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
      if (env[match[1]] === undefined) env[match[1]] = value;
    }
  }
  // The CLI wants the SDK host without /api/v1; Flagr accepts both, so hand over the short form.
  if (env.FLAGSMITH_SDK_API_URL) {
    env.FLAGSMITH_SDK_API_URL = sdkBaseUrl(env.FLAGSMITH_SDK_API_URL);
  } else if (bound) {
    // With FLAGSMITH_API_URL exported, the CLI would evaluate flags on that host. On Cloud that is
    // the Core API; flags belong on the Edge API.
    try {
      const endpoints = resolveEndpoints(readProjectConfig());
      if (endpoints.isCloud) env.FLAGSMITH_SDK_API_URL = endpoints.cliSdkApiUrl;
    } catch {
      // An unreadable flagsmith.json is reported by whoever needs it.
    }
  }
  return env;
}

/** The name the CLI reads a host-scoped API key from, for example FLAGSMITH_API_KEY_localhost_8000. */
export function hostScopedKeyName(apiUrl: string): string {
  const host = new URL(apiUrl).host.toLowerCase().replace(/[[\]]/g, '').replace(/-/g, '__').replace(/[.:]/g, '_');
  return `FLAGSMITH_API_KEY_${host}`;
}

export function formatCommand(args: string[], input?: string): string {
  const quoted = args.map((a) => (/^[A-Za-z0-9_\-./:=@,]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`));
  const cmd = `flagsmith ${quoted.join(' ')}`;
  return input === undefined ? cmd : `echo '${input.replace(/'/g, `'\\''`)}' | ${cmd}`;
}

/**
 * Runs the Flagsmith CLI with an argument vector (no shell, so nothing in `args` is interpreted).
 * Never throws for a non-zero exit: the exit code is part of the result.
 */
export function runFlagsmith(
  args: string[],
  opts: { input?: string; timeoutMs?: number; cwd?: string } = {}
): Promise<CLIExecutionResult> {
  const started = performance.now();
  return new Promise((resolve) => {
    const child = execFile(
      FLAGSMITH_BIN,
      args,
      {
        env: buildCliEnv(),
        cwd: opts.cwd || process.cwd(),
        timeout: opts.timeoutMs ?? 30_000,
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        const missing = error && (error as NodeJS.ErrnoException).code === 'ENOENT';
        resolve({
          command: formatCommand(args, opts.input),
          exit_code: missing ? 127 : error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          stdout: String(stdout).trimEnd(),
          stderr: missing
            ? `The Flagsmith CLI ("${FLAGSMITH_BIN}") is not installed. Install v2: brew install Flagsmith/tap/flagsmith`
            : String(stderr).trimEnd(),
          duration_ms: Number((performance.now() - started).toFixed(1)),
          executed_at: new Date().toISOString(),
        });
      }
    );
    if (opts.input !== undefined) {
      child.stdin?.end(opts.input);
    }
  });
}

export class FlagsmithCliError extends Error {
  constructor(
    message: string,
    public readonly result: CLIExecutionResult,
    public readonly httpStatus: number | null
  ) {
    super(message);
    this.name = 'FlagsmithCliError';
  }
}

function extractHttpStatus(stderr: string): number | null {
  const match = /returned (\d{3})\b/.exec(stderr);
  return match ? Number(match[1]) : null;
}

/**
 * Calls the Flagsmith Admin API through `flagsmith api`, with the CLI's own credentials.
 * A request body is passed on stdin (`--input -`), which also makes the request a POST unless a
 * method is given.
 */
export async function flagsmithApi<T = unknown>(
  apiPath: string,
  opts: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown } = {}
): Promise<{ data: T; result: CLIExecutionResult }> {
  const args = ['api', apiPath.replace(/^\/+/, '')];
  let input: string | undefined;
  if (opts.body !== undefined) {
    input = JSON.stringify(opts.body);
    args.push('--input', '-');
  }
  if (opts.method && !(opts.method === 'GET' && input === undefined) && !(opts.method === 'POST' && input !== undefined)) {
    args.push('-X', opts.method);
  }
  const result = await runFlagsmith(args, { input });
  if (result.exit_code !== 0) {
    // The CLI prints the API's JSON error body on stdout and its own summary on stderr.
    const detail = result.stdout || result.stderr;
    throw new FlagsmithCliError(
      `flagsmith api ${apiPath} failed: ${detail.slice(0, 400)}`,
      result,
      extractHttpStatus(result.stderr)
    );
  }
  const text = result.stdout.trim();
  return { data: (text ? JSON.parse(text) : null) as T, result };
}

/** Runs a CLI command with `--json` and parses its stdout. */
export async function flagsmithJson<T = unknown>(args: string[]): Promise<T> {
  const result = await runFlagsmith([...args, '--json']);
  if (result.exit_code !== 0) {
    throw new FlagsmithCliError(
      `${formatCommand(args)} failed: ${(result.stderr || result.stdout).slice(0, 400)}`,
      result,
      extractHttpStatus(result.stderr)
    );
  }
  return JSON.parse(result.stdout) as T;
}

/** Returns the installed CLI's major version, or throws with install instructions. */
export async function requireCliV2(): Promise<string> {
  const result = await runFlagsmith(['--version']);
  if (result.exit_code !== 0) {
    throw new Error(result.stderr || 'Could not run the Flagsmith CLI.');
  }
  const match = /v?(\d+)\.(\d+)\.(\d+)/.exec(result.stdout);
  if (!match || Number(match[1]) < 2) {
    throw new Error(
      `Flagsmith CLI v2 or later is required (found "${result.stdout}"). Install: brew install Flagsmith/tap/flagsmith`
    );
  }
  return `${match[1]}.${match[2]}.${match[3]}`;
}
