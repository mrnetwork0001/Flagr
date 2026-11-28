/**
 * One-command setup of a local, self-hosted Flagsmith for Flagr.
 *
 *   npm run flagsmith:up          # docker compose up (Flagsmith + Postgres + task processor)
 *   npm run flagsmith:bootstrap   # this script
 *
 * On a fresh instance it creates the admin account, an organisation and a CLI API key, binds this
 * directory to a new project with `flagsmith init`, connects the experiment warehouse, and then
 * creates every flag, metric and experiment in the catalog. Run it again at any time: it reuses
 * what exists. Pass `--new-round` to end the running experiments on control and start fresh ones.
 *
 * Secrets (the admin password and the CLI key) are written to `.flagsmith-local/`, which is
 * git-ignored, and are never printed.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  LOCAL_CREDENTIALS_FILE,
  hostScopedKeyName,
  isBound,
  readProjectConfig,
  requireCliV2,
  resolveEndpoints,
  runFlagsmith,
} from '../src/flagsmith/cli.js';
import { provisionCatalog } from '../src/flagsmith/provision.js';

// The same choice the gateway and the CLI make: an exported FLAGSMITH_API_URL, then the instance
// this directory is bound to. Only an unbound directory falls back to the bundled local stack.
const API_URL_SOURCE = process.env.FLAGSMITH_API_URL
  ? 'FLAGSMITH_API_URL'
  : isBound()
    ? 'flagsmith.json'
    : 'the default local stack';
const API_URL = (
  process.env.FLAGSMITH_API_URL || (isBound() ? readProjectConfig().apiUrl : 'http://localhost:8000')
).replace(/\/+$/, '');
const PROJECT_NAME = process.env.FLAGR_PROJECT_NAME || 'flagr-arena';
const ENVIRONMENT_NAME = process.env.FLAGR_ENVIRONMENT_NAME || 'Production';
const LOCAL_DIR = path.dirname(LOCAL_CREDENTIALS_FILE);
const LOGIN_FILE = path.join(LOCAL_DIR, 'admin-login.txt');

function log(message: string): void {
  process.stdout.write(`${message}\n`);
}

async function http<T>(method: string, urlPath: string, body?: unknown, token?: string): Promise<T> {
  const res = await fetch(`${API_URL}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Token ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${urlPath} returned ${res.status}: ${text.slice(0, 300)}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

async function waitForFlagsmith(): Promise<{
  experimentation_enabled?: boolean;
  image_tag?: string;
  is_saas?: boolean;
  self_hosted_data?: { has_users?: boolean };
}> {
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const live = await fetch(`${API_URL}/health/liveness/`, { signal: AbortSignal.timeout(5000) });
      if (live.ok) {
        return await http('GET', '/version/');
      }
    } catch {
      // not up yet
    }
    if (attempt === 0) log(`Waiting for Flagsmith at ${API_URL} ...`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`Flagsmith did not become healthy at ${API_URL}. Is "npm run flagsmith:up" running?`);
}

/** Creates the first (superuser) account, an organisation and an admin API key for the CLI. */
async function createAdminAndCliKey(): Promise<void> {
  const email = process.env.FLAGR_ADMIN_EMAIL || 'admin@example.com';
  const password = `${crypto.randomBytes(18).toString('base64url')}aA1!`;
  // `superuser` is only accepted while the instance has no users; this is what the dashboard's
  // own onboarding screen does.
  const user = await http<{ key: string }>('POST', '/api/v1/auth/users/', {
    email,
    password,
    re_password: password,
    first_name: 'Flagr',
    last_name: 'Operator',
    superuser: true,
  });
  const organisation = await http<{ id: number }>('POST', '/api/v1/organisations/', { name: 'Flagr' }, user.key);
  const apiKey = await http<{ key: string }>(
    'POST',
    `/api/v1/organisations/${organisation.id}/master-api-keys/`,
    { name: 'Flagr CLI', is_admin: true },
    user.key
  );

  fs.mkdirSync(LOCAL_DIR, { recursive: true, mode: 0o700 });
  // Against a self-hosted instance the CLI only reads host-scoped keys.
  fs.writeFileSync(
    LOCAL_CREDENTIALS_FILE,
    `export FLAGSMITH_API_URL=${API_URL}\nexport ${hostScopedKeyName(API_URL)}=${apiKey.key}\n`,
    { mode: 0o600 }
  );
  fs.writeFileSync(LOGIN_FILE, `email=${email}\npassword=${password}\n`, { mode: 0o600 });
  log(`Created the admin account, organisation "Flagr" and a CLI API key.`);
  log(`  Dashboard login saved to ${path.relative(process.cwd(), LOGIN_FILE)} (not printed).`);
}

async function main(): Promise<void> {
  const newRound = process.argv.includes('--new-round');
  const cliVersion = await requireCliV2();
  const version = await waitForFlagsmith();
  log(`Flagsmith ${version.image_tag ?? '(unknown version)'} is up at ${API_URL} (from ${API_URL_SOURCE}); CLI v${cliVersion}.`);
  if (version.experimentation_enabled === false) {
    throw new Error('This Flagsmith instance has EXPERIMENTATION_ENABLED off. Use docker-compose.flagsmith.yml.');
  }

  // If the CLI can already authenticate (a previous bootstrap, `flagsmith login`, or an exported
  // key), use that. An account is only ever created on a brand-new self-hosted instance.
  let auth = await runFlagsmith(['auth', 'status']);
  if (auth.exit_code !== 0) {
    const freshSelfHosted = version.is_saas === false && version.self_hosted_data?.has_users === false;
    if (!freshSelfHosted) {
      throw new Error(
        `The Flagsmith CLI is not authenticated against ${API_URL}, and this is not a fresh self-hosted instance. ` +
          'On Flagsmith Cloud run "flagsmith login" and then "flagsmith init" in this directory. For another ' +
          'self-hosted instance export FLAGSMITH_API_URL and its host-scoped API key. Then run this again. ' +
          'To start over locally: "docker compose -f docker-compose.flagsmith.yml down -v".'
      );
    }
    await createAdminAndCliKey();
    auth = await runFlagsmith(['auth', 'status']);
    if (auth.exit_code !== 0) {
      throw new Error(`The Flagsmith CLI could not authenticate: ${auth.stderr || auth.stdout}`);
    }
  }

  if (!isBound()) {
    if (version.is_saas === true) {
      // On someone's Cloud account, which organisation and project to use is theirs to choose.
      throw new Error(
        'This directory is not bound to a Flagsmith project. Run "flagsmith init" here, pick the project and ' +
          'environment Flagr should use, then run this again. Flagr will create four flags, ten metrics and three ' +
          'running experiments in that environment.'
      );
    }
    const projects = await runFlagsmith(['project', 'list', '--json']);
    const hasProject =
      projects.exit_code === 0 &&
      (JSON.parse(projects.stdout || '[]') as Array<{ name: string }>).some((p) => p.name === PROJECT_NAME);
    const init = await runFlagsmith(
      hasProject
        ? ['init', '--project', PROJECT_NAME, '--create-environment', ENVIRONMENT_NAME]
        : ['init', '--create-project', PROJECT_NAME, '--create-environment', ENVIRONMENT_NAME]
    );
    if (init.exit_code !== 0) {
      throw new Error(`flagsmith init failed: ${init.stderr || init.stdout}`);
    }
    log(`Bound this directory to project "${PROJECT_NAME}" (flagsmith.json written by "flagsmith init").`);
  }

  const provisioned = await provisionCatalog({ forceNew: newRound });
  for (const action of provisioned.actions) log(`  - ${action}`);
  log(`Warehouse: ${provisioned.warehouse_status}. Environment key: ${provisioned.environment_key}`);
  const bound = readProjectConfig();
  const dashboard = resolveEndpoints(bound).dashboardUrl;
  for (const exp of provisioned.experiments) {
    log(`${exp.feature_name}: Flagsmith experiment ${exp.flagsmith_experiment_id} is ${exp.status}`);
    for (const action of exp.actions) log(`  - ${action}`);
    log(
      `  ${dashboard}/project/${bound.project}/environment/${provisioned.environment_key}/experiments/${exp.flagsmith_experiment_id}`
    );
  }
  log('\nReady. Start Flagr with "npm run dev" and open http://localhost:4020');
}

main().catch((err) => {
  process.stderr.write(`\nBootstrap failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
