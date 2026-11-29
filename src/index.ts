import { OgComputeClient, loadDotEnv } from './ai/ogCompute.js';
import { AgentAdvisor } from './governance/agentAdvisor.js';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { FlagsmithGateway } from './flagsmith/flagsmithClient.js';
import { FlagsmithCLIRunner } from './flagsmith/cliRunner.js';
import { provisionCatalog } from './flagsmith/provision.js';
import { BayesianExperimentEngine } from './bayesian/bayesianEngine.js';
import { ChangeRequestGovernanceGate } from './governance/changeRequestGate.js';
import { PersonaCohortSimulator } from './simulator/cohortSimulator.js';
import { CommerceExecutionService } from './services/commerceService.js';
import { OfficialExperimentResults } from './flagsmith/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type Traits = Record<string, string | number | boolean>;

/**
 * The operator token is what separates "a human at this machine" from "anything that can reach
 * the API". It is generated once, kept in the git-ignored `.flagsmith-local/` folder with owner-only
 * permissions, and printed on the server console. It is a shared secret, not single sign-on.
 */
function loadOrCreateOperatorToken(): string {
  const file = path.resolve(process.cwd(), '.flagsmith-local/operator-token');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing) return existing;
  } catch {
    // not created yet
  }
  const token = crypto.randomBytes(9).toString('base64url');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, `${token}\n`, { mode: 0o600 });
  } catch {
    // Read-only checkout: the token still works for this run and is printed on the console.
  }
  return token;
}

export async function createFlagrServer(opts: { operatorToken?: string } = {}) {
  loadDotEnv();
  // Flagr has nothing to run without Flagsmith: connect() throws if it cannot be reached.
  const gateway = await FlagsmithGateway.connect();
  const operatorToken = opts.operatorToken || process.env.FLAGR_OPERATOR_TOKEN || loadOrCreateOperatorToken();
  const bayesian = new BayesianExperimentEngine();
  // Models, through 0G Compute. The agents reason with OG_COMPUTE_MODEL; the concierge answers
  // buyers with a faster one. Without a key both are absent and Flagr says so.
  const agentModel = OgComputeClient.fromEnv();
  const conciergeModel = OgComputeClient.fromEnv(process.env, process.env.OG_CONCIERGE_MODEL || 'gemini-3.1-flash-lite');
  const advisor = agentModel ? new AgentAdvisor(agentModel) : null;
  const governance = new ChangeRequestGovernanceGate(gateway, bayesian, operatorToken, advisor);
  const cliRunner = new FlagsmithCLIRunner();
  const commerceService = new CommerceExecutionService(gateway, conciergeModel);
  const simulator = new PersonaCohortSimulator(gateway, commerceService);

  // Load whatever Flagsmith has already computed for each experiment (no recompute requested).
  for (const exp of gateway.getExperiments()) {
    await gateway.fetchOfficialResults(exp.feature_name).catch(() => undefined);
  }
  await gateway.isSentinelArmed();

  const buildSnapshot = () => {
    const exposures = gateway.getExposures();
    const events = gateway.getTrackedEvents();
    const official: Record<string, OfficialExperimentResults | null> = {};
    for (const exp of gateway.getExperiments()) {
      official[exp.feature_name] = gateway.getOfficialResults(exp.feature_name);
    }
    governance.refreshConfirmations();

    return {
      flagsmith: gateway.getStatus(),
      // Who is thinking: the model behind the two agents and the one answering buyers.
      agents: governance.describeAgents(),
      concierge: conciergeModel
        ? { available: true, provider: conciergeModel.provider, model: conciergeModel.model }
        : { available: false, provider: null, model: null },
      environment_document: gateway.getEnvironmentDocument(),
      experiments: gateway.getExperiments(),
      // Flagr's own read of the events it sent to Flagsmith, available between Flagsmith refreshes.
      bayesian_reports: governance.buildReports(),
      // Flagsmith's results, as last computed by Flagsmith.
      official_results: official,
      change_requests: governance.getChangeRequests(),
      audit_log: gateway.getAuditLog().slice(0, 60),
      recent_exposures: exposures.slice(-30).reverse(),
      recent_tracked_events: events.slice(-40).reverse(),
      totals: {
        exposures: exposures.length,
        tracked_events: events.length,
        change_requests: governance.getChangeRequests().length,
      },
      timestamp: new Date().toISOString(),
    };
  };

  // The decision log, the sign-off slips and the models' past decisions are kept in a file beside
  // the ledger, so a restart does not erase what happened. Saved whenever the state is broadcast.
  const sessionFile = gateway.statePath;
  try {
    if (fs.existsSync(sessionFile)) {
      const saved = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
      gateway.restoreAuditLog(saved.audit_log);
      governance.restoreState(saved);
      advisor?.restoreHistory(saved.verdicts);
    }
  } catch {
    // A damaged file only means starting with an empty log.
  }
  const saveSession = () => {
    try {
      const tmp = `${sessionFile}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ ...governance.exportState(), audit_log: gateway.getAuditLog().slice(0, 300), verdicts: advisor?.recent() ?? [] })
      );
      fs.renameSync(tmp, sessionFile);
    } catch {
      // Read-only disk: the log still holds for this run.
    }
  };

  const clients = new Set<WebSocket>();
  const broadcastSnapshot = (eventTag = 'STATE_UPDATED') => {
    saveSession();
    const payload = JSON.stringify({ type: eventTag, data: buildSnapshot() });
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(payload);
    }
  };

  // A model's decision arrives in the background: let the gate act on it and tell the browsers.
  advisor?.setOnVerdict(() => {
    void governance
      .evaluateAutopilotCycle()
      .then(() => broadcastSnapshot('AGENT_DECIDED'))
      .catch(() => undefined);
  });

  const readJsonBody = (req: http.IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 1_000_000) req.destroy(new Error('Request body too large'));
      });
      req.on('end', () => {
        if (!body) return resolve({});
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });

  const sendJson = (res: http.ServerResponse, status: number, payload: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  };

  const asTraits = (value: unknown): Traits =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Traits) : {};

  // This server can end experiments, so a page on another site must not be able to drive it.
  // Browsers attach Origin to cross-site requests; only local origins are accepted.
  // A public deployment (FLAGR_PUBLIC=1) also accepts its own origin (FLAGR_PUBLIC_ORIGIN).
  const publicMode = process.env.FLAGR_PUBLIC === '1';
  const publicOrigin = (process.env.FLAGR_PUBLIC_ORIGIN || '').replace(/\/+$/, '');
  const isLocalOrigin = (origin: string | undefined): boolean => {
    if (!origin) return true; // same-origin navigation, curl, server-side callers
    if (publicOrigin && origin.replace(/\/+$/, '') === publicOrigin) return true;
    try {
      return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
    } catch {
      return false;
    }
  };

  /**
   * Public demo mode. Anyone can browse, use the storefront and ask the concierge (rate-limited,
   * because each question is a paid model call). Actions that change the shared experiments or
   * send waves of model calls need the operator token, like an approval does.
   */
  const OPERATOR_ONLY = new Set(['/api/reset', '/api/simulate/cohort', '/api/simulate/chaos-guardrail']);
  const operatorOk = (req: http.IncomingMessage): boolean => {
    const presented = req.headers['x-operator-token'];
    if (typeof presented !== 'string' || !presented) return false;
    const a = crypto.createHash('sha256').update(presented.trim()).digest();
    const b = crypto.createHash('sha256').update(operatorToken).digest();
    return crypto.timingSafeEqual(a, b);
  };
  const hits = new Map<string, number[]>();
  /** True when this caller has used up `max` requests of this kind in the last `windowMs`. */
  const limited = (key: string, max: number, windowMs: number): boolean => {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return true;
    }
    recent.push(now);
    hits.set(key, recent);
    return false;
  };
  const clientIp = (req: http.IncomingMessage): string =>
    String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',')[0].trim();

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const pathname = urlObj.pathname;

    if (publicMode && req.method === 'POST') {
      if (OPERATOR_ONLY.has(pathname) && !operatorOk(req)) {
        sendJson(res, 403, {
          code: 'OPERATOR_ONLY',
          error:
            'This is a public demo. Sending traffic, injecting a fault and starting a new round change the shared experiments and spend model credits, so they need the operator token.',
        });
        return;
      }
      const ip = clientIp(req);
      const concierge = pathname === '/api/commerce/ai-concierge';
      if (
        limited(`all:${ip}`, 60, 60_000) ||
        (concierge && (limited(`concierge:${ip}`, 8, 10 * 60_000) || limited('concierge:everyone', 150, 60 * 60_000)))
      ) {
        sendJson(res, 429, { code: 'RATE_LIMITED', error: 'Too many requests from this visitor. Try again in a few minutes.' });
        return;
      }
    }

    if (req.method !== 'GET' && !isLocalOrigin(req.headers.origin)) {
      sendJson(res, 403, { error: 'Cross-origin requests are not accepted.' });
      return;
    }

    try {
      // -----------------------------------------------------------------------
      // 1. The storefront: real code paths behind Flagsmith experiment flags
      // -----------------------------------------------------------------------
      if (req.method === 'POST' && pathname === '/api/commerce/checkout') {
        const body = await readJsonBody(req);
        const result = await commerceService.executeCheckout({
          identityId: String(body.identity_id || 'usr_checkout_live'),
          traits: asTraits(body.traits),
          includeAiBundle: body.include_ai_bundle !== false,
          simulatePaymentFault: Boolean(body.simulate_payment_fault),
        });
        const cycle = await governance.evaluateAutopilotCycle();
        broadcastSnapshot('COMMERCE_CHECKOUT_EXECUTED');
        sendJson(res, 200, {
          execution: result,
          newly_created_crs: cycle.newlyCreatedCRs,
          auto_executed_kill_switches: cycle.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/commerce/pricing-quote') {
        const body = await readJsonBody(req);
        const result = await commerceService.executePricingQuote({
          identityId: String(body.identity_id || 'usr_pricing_live'),
          traits: asTraits(body.traits),
          requestedSeats: body.requested_seats ? Number(body.requested_seats) : undefined,
          commitUpgrade: Boolean(body.commit_upgrade),
        });
        const cycle = await governance.evaluateAutopilotCycle();
        broadcastSnapshot('COMMERCE_PRICING_EXECUTED');
        sendJson(res, 200, { execution: result, newly_created_crs: cycle.newlyCreatedCRs, state: buildSnapshot() });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/commerce/ai-concierge') {
        const body = await readJsonBody(req);
        const result = await commerceService.executeAiConcierge({
          identityId: String(body.identity_id || 'usr_concierge_live'),
          traits: asTraits(body.traits),
          query: body.query ? String(body.query) : undefined,
          convertRecommendation: Boolean(body.convert_recommendation),
        });
        const cycle = await governance.evaluateAutopilotCycle();
        broadcastSnapshot('COMMERCE_CONCIERGE_EXECUTED');
        sendJson(res, 200, {
          execution: result,
          newly_created_crs: cycle.newlyCreatedCRs,
          auto_executed_kill_switches: cycle.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      // The buyer acted on an answer they already have.
      if (req.method === 'POST' && pathname === '/api/commerce/ai-concierge/convert') {
        const body = await readJsonBody(req);
        commerceService.recordConciergeConversion(String(body.identity_id || 'usr_concierge_live'), asTraits(body.traits));
        const cycle = await governance.evaluateAutopilotCycle();
        broadcastSnapshot('COMMERCE_CONCIERGE_CONVERTED');
        sendJson(res, 200, { newly_created_crs: cycle.newlyCreatedCRs, state: buildSnapshot() });
        return;
      }

      // -----------------------------------------------------------------------
      // 2. War room
      // -----------------------------------------------------------------------
      if (req.method === 'GET' && pathname === '/api/state') {
        sendJson(res, 200, buildSnapshot());
        return;
      }

      if (req.method === 'POST' && pathname === '/api/evaluate') {
        const body = await readJsonBody(req);
        const identityId = String(body.identity_id || 'visitor_interactive_01');
        const traits = asTraits(body.traits);
        const recordExposure = body.record_exposure !== false;
        const flags = await gateway.evaluateAllFlags(identityId, traits, { recordExposure });
        if (recordExposure) {
          await governance.evaluateAutopilotCycle();
          broadcastSnapshot('IDENTITY_EVALUATED');
        }
        sendJson(res, 200, { identity_id: identityId, traits, flags });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/track') {
        const body = await readJsonBody(req);
        const recorded = gateway.trackEvent(String(body.event_name || 'checkout_completed'), {
          identityId: String(body.identity_id || 'visitor_interactive_01'),
          traits: asTraits(body.traits),
          value: body.value !== undefined ? Number(body.value) : 1,
          featureName: body.feature_name ? String(body.feature_name) : undefined,
          metadata: (body.metadata as Record<string, unknown>) || undefined,
        });
        const cycle = await governance.evaluateAutopilotCycle();
        broadcastSnapshot('EVENT_TRACKED');
        sendJson(res, 200, {
          tracked_events: recorded,
          newly_created_crs: cycle.newlyCreatedCRs,
          auto_executed_kill_switches: cycle.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/simulate/cohort') {
        const body = await readJsonBody(req);
        const count = Math.min(500, Math.max(10, Number(body.count || 180)));
        const risky = body.scenario === 'risky_winner';
        const simStats = await simulator.runCohortBatch(count, {
          targetFeature: risky ? 'exp_checkout_architecture' : body.target_feature ? String(body.target_feature) : undefined,
          riskyWinner: risky,
        });
        const cycle = await governance.evaluateAutopilotCycle();
        broadcastSnapshot('COHORT_SIMULATED');
        sendJson(res, 200, {
          simulation: simStats,
          newly_created_crs: cycle.newlyCreatedCRs,
          auto_executed_kill_switches: cycle.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/simulate/chaos-guardrail') {
        const body = await readJsonBody(req);
        const sessions = Math.min(150, Math.max(30, Number(body.sessions || 60)));
        // A delay below the default slows the arm without making it time out.
        const delayMs = body.delay_ms ? Math.min(9000, Math.max(500, Number(body.delay_ms))) : undefined;
        const chaos = await simulator.injectVariantBGuardrailBreach(sessions, delayMs);
        const cycle = await governance.evaluateAutopilotCycle();
        broadcastSnapshot('GUARDRAIL_BREACH_HANDLED');
        sendJson(res, 200, {
          chaos,
          auto_executed_kill_switches: cycle.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      // Ask Flagsmith to recompute its results (it allows one refresh per five minutes).
      if (req.method === 'POST' && pathname === '/api/flagsmith/refresh-results') {
        const body = await readJsonBody(req);
        const only = body.feature_name ? String(body.feature_name) : undefined;
        const outcome: Record<string, { as_of: string | null; throttled_for_seconds: number | null }> = {};
        for (const exp of gateway.getExperiments()) {
          if (only && exp.feature_name !== only) continue;
          const r = await gateway.fetchOfficialResults(exp.feature_name, { requestRecompute: true });
          outcome[exp.feature_name] = {
            as_of: r.results?.as_of ?? null,
            throttled_for_seconds: r.throttled_for_seconds,
          };
        }
        await gateway.refreshRuntime();
        broadcastSnapshot('FLAGSMITH_RESULTS_REFRESHED');
        sendJson(res, 200, { refreshed: outcome, state: buildSnapshot() });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/governance/approve') {
        const body = await readJsonBody(req);
        const headerToken = req.headers['x-operator-token'];
        const decision = await governance.approveChangeRequest(
          String(body.change_request_id || ''),
          String(body.reviewer_handle || ''),
          body.reviewer_type === 'AI_AGENT' ? 'AI_AGENT' : 'HUMAN_OPERATOR',
          typeof headerToken === 'string' ? headerToken : undefined
        );
        broadcastSnapshot('GOVERNANCE_DECISION');
        sendJson(res, decision.allowed ? 200 : decision.code === 'CR_NOT_FOUND' ? 404 : 403, {
          ...decision,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/cli/exec') {
        const body = await readJsonBody(req);
        const result = await cliRunner.executeCommand(String(body.command || 'flagsmith flag list'));
        sendJson(res, 200, { result, state: buildSnapshot() });
        return;
      }

      // Start a new round: end every running experiment on control and start fresh ones.
      if (req.method === 'POST' && pathname === '/api/reset') {
        await gateway.flushEvents();
        const provisioned = await provisionCatalog({ forceNew: true });
        await gateway.refreshRuntime();
        // Do not hand the button back until Flagsmith's SDK API serves the new experiments.
        const stillStale = await gateway.waitUntilExperimentsAreServed();
        governance.reset();
        gateway.recordAudit({
          actor: 'flagr-operator',
          actor_type: 'FLAGSMITH_CLI',
          action: 'NEW_EXPERIMENT_ROUND',
          feature_name: '*',
          details: `Started new Flagsmith experiments: ${provisioned.experiments
            .map((e) => `${e.feature_name} -> experiment ${e.flagsmith_experiment_id}`)
            .join(', ')}.`,
        });
        broadcastSnapshot('STATE_RESET');
        sendJson(res, 200, { status: 'new_round_started', provisioned, not_yet_served: stillStale, state: buildSnapshot() });
        return;
      }

      // -----------------------------------------------------------------------
      // 3. Built UI (dist/ui)
      // -----------------------------------------------------------------------
      if (req.method === 'GET' && !pathname.startsWith('/api/')) {
        const distUiDir = path.resolve(__dirname, '../../dist/ui');
        const altDistUiDir = path.resolve(process.cwd(), 'dist/ui');
        const uiRoot = fs.existsSync(distUiDir) ? distUiDir : altDistUiDir;

        if (fs.existsSync(uiRoot)) {
          const requested = path.resolve(uiRoot, `.${pathname}`);
          const inside = requested === uiRoot || requested.startsWith(uiRoot + path.sep);
          const target =
            inside && fs.existsSync(requested) && fs.statSync(requested).isFile()
              ? requested
              : path.join(uiRoot, 'index.html');
          const mimeMap: Record<string, string> = {
            '.html': 'text/html; charset=utf-8',
            '.js': 'application/javascript; charset=utf-8',
            '.css': 'text/css; charset=utf-8',
            '.json': 'application/json; charset=utf-8',
            '.svg': 'image/svg+xml',
            '.png': 'image/png',
          };
          res.writeHead(200, { 'Content-Type': mimeMap[path.extname(target)] || 'text/plain' });
          res.end(fs.readFileSync(target));
          return;
        }
        sendJson(res, 200, {
          service: 'Flagr API',
          note: 'UI not built yet. Run "npm run build" and reload.',
          flagsmith: gateway.getStatus(),
        });
        return;
      }

      sendJson(res, 404, { error: `No route for ${req.method} ${pathname}` });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    verifyClient: (info: { origin: string }) => isLocalOrigin(info.origin),
  });
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'INITIAL_STATE', data: buildSnapshot() }));
    ws.on('close', () => clients.delete(ws));
  });

  return { server, gateway, bayesian, governance, cliRunner, simulator, commerceService, operatorToken, agentModel, conciergeModel };
}

// Start the server when run directly
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const port = Number(process.env.PORT || 4020);
  // Local only by default: this server can end experiments in Flagsmith.
  const host = process.env.HOST || '127.0.0.1';
  createFlagrServer()
    .then(({ server, gateway, operatorToken, agentModel, conciergeModel }) => {
      server.listen(port, host, () => {
        const status = gateway.getStatus();
        console.log(`[Flagr] War room: http://localhost:${port}`);
        console.log(
          `[Flagr] Flagsmith ${status.flagsmith_version ?? ''} at ${status.api_url} | project "${status.project.name}" | environment "${status.environment_name}" (${status.environment_key})`
        );
        console.log(
          agentModel
            ? `[Flagr] Agents: ${agentModel.model}; concierge: ${conciergeModel?.model} (${agentModel.provider})`
            : '[Flagr] No OG_COMPUTE_API_KEY: the agents act on rules alone and the AI concierge is off.'
        );
        console.log(`[Flagr] Operator token (needed to approve a rollout): ${operatorToken}`);
        console.log('[Flagr] The token is also saved in .flagsmith-local/operator-token');
      });
      const shutdown = () => {
        gateway.close().finally(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error(`[Flagr] Could not start: ${err instanceof Error ? err.message : String(err)}`);
      console.error('[Flagr] Flagr needs a Flagsmith instance. Run "npm run flagsmith:up" then "npm run flagsmith:bootstrap".');
      process.exit(1);
    });
}
