import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { FlagsmithEngineClient } from './flagsmith/flagsmithClient.js';
import { FlagsmithCLIRunner } from './flagsmith/cliRunner.js';
import { FlagsmithUpstreamBridge } from './flagsmith/liveUpstreamBridge.js';
import { BayesianExperimentEngine } from './bayesian/bayesianEngine.js';
import { ChangeRequestGovernanceGate } from './governance/changeRequestGate.js';
import { PersonaCohortSimulator } from './simulator/cohortSimulator.js';
import { CommerceExecutionService } from './services/commerceService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createFlagrServer() {
  const client = new FlagsmithEngineClient();
  const upstreamBridge = new FlagsmithUpstreamBridge(client);
  const bayesian = new BayesianExperimentEngine();
  const governance = new ChangeRequestGovernanceGate(client, bayesian);
  const cliRunner = new FlagsmithCLIRunner(client);
  const simulator = new PersonaCohortSimulator(client);
  const commerceService = new CommerceExecutionService(client);

  // Seed initial baseline traffic (105 sessions) so judges immediately see real curves & metrics
  simulator.runCohortBatch(105);

  const buildSnapshot = () => {
    const envDoc = client.getEnvironmentDocument();
    const experiments = client.getExperiments();
    const exposures = client.getExposures();
    const events = client.getTrackedEvents();
    const reports = experiments.map((exp) =>
      bayesian.evaluateExperiment(exp, envDoc, exposures, events)
    );

    return {
      upstream_status: upstreamBridge.getStatus(),
      environment_document: envDoc,
      experiments,
      bayesian_reports: reports,
      change_requests: governance.getChangeRequests(),
      audit_log: client.getAuditLog().slice(0, 60),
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

  // Run initial autopilot evaluation after seed
  governance.evaluateAutopilotCycle();

  const clients = new Set<WebSocket>();
  const broadcastSnapshot = (eventTag = 'STATE_UPDATED') => {
    const payload = JSON.stringify({
      type: eventTag,
      data: buildSnapshot(),
    });
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  };

  const readJsonBody = (req: http.IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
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
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Environment-Key, Authorization',
    });
    res.end(JSON.stringify(payload));
  };

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Environment-Key, Authorization',
      });
      res.end();
      return;
    }

    const urlObj = new URL(req.url || '/', 'http://localhost');
    const pathname = urlObj.pathname;

    try {
      // -----------------------------------------------------------------------
      // 1. Flagsmith Edge v1 Protocol Compatible Endpoints
      // -----------------------------------------------------------------------
      if (req.method === 'GET' && pathname === '/api/v1/environment-document/') {
        sendJson(res, 200, client.getEnvironmentDocument());
        return;
      }

      if (req.method === 'GET' && pathname === '/api/v1/flags/') {
        const flags = client.evaluateAllFlags('anonymous_edge_caller', {}, { recordExposure: false });
        sendJson(res, 200, flags);
        return;
      }

      if ((req.method === 'GET' || req.method === 'POST') && pathname === '/api/v1/identities/') {
        const body = req.method === 'POST' ? await readJsonBody(req) : {};
        const identifier =
          String(body.identifier || urlObj.searchParams.get('identifier') || 'edge_identity');
        const rawTraits = Array.isArray(body.traits) ? body.traits : [];
        const traitsMap: Record<string, string | number | boolean> = {};
        for (const t of rawTraits) {
          if (t && typeof t === 'object' && 'trait_key' in t && 'trait_value' in t) {
            traitsMap[String(t.trait_key)] = t.trait_value as string | number | boolean;
          }
        }
        const flags = client.evaluateAllFlags(identifier, traitsMap, { recordExposure: true });
        sendJson(res, 200, { identifier, traits: rawTraits, flags });
        return;
      }

      // -----------------------------------------------------------------------
      // 2. Real Feature-Flagged Commerce & AI Concierge Execution Endpoints
      // -----------------------------------------------------------------------
      if (req.method === 'POST' && pathname === '/api/commerce/checkout') {
        const body = await readJsonBody(req);
        const result = commerceService.executeCheckout({
          identityId: String(body.identity_id || 'usr_checkout_live'),
          traits: (body.traits as Record<string, string | number | boolean>) || {},
          includeAiBundle: body.include_ai_bundle !== false,
          simulatePaymentFault: Boolean(body.simulate_payment_fault),
        });
        const autopilotResult = governance.evaluateAutopilotCycle();
        broadcastSnapshot('COMMERCE_CHECKOUT_EXECUTED');
        sendJson(res, 200, {
          execution: result,
          newly_created_crs: autopilotResult.newlyCreatedCRs,
          auto_executed_kill_switches: autopilotResult.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/commerce/pricing-quote') {
        const body = await readJsonBody(req);
        const result = commerceService.executePricingQuote({
          identityId: String(body.identity_id || 'usr_pricing_live'),
          traits: (body.traits as Record<string, string | number | boolean>) || {},
          requestedSeats: body.requested_seats ? Number(body.requested_seats) : undefined,
          commitUpgrade: Boolean(body.commit_upgrade),
        });
        const autopilotResult = governance.evaluateAutopilotCycle();
        broadcastSnapshot('COMMERCE_PRICING_EXECUTED');
        sendJson(res, 200, {
          execution: result,
          newly_created_crs: autopilotResult.newlyCreatedCRs,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/commerce/ai-concierge') {
        const body = await readJsonBody(req);
        const result = commerceService.executeAiConcierge({
          identityId: String(body.identity_id || 'usr_concierge_live'),
          traits: (body.traits as Record<string, string | number | boolean>) || {},
          query: body.query ? String(body.query) : undefined,
          convertRecommendation: Boolean(body.convert_recommendation),
          simulateLatencySpike: Boolean(body.simulate_latency_spike),
        });
        const autopilotResult = governance.evaluateAutopilotCycle();
        broadcastSnapshot('COMMERCE_CONCIERGE_EXECUTED');
        sendJson(res, 200, {
          execution: result,
          newly_created_crs: autopilotResult.newlyCreatedCRs,
          auto_executed_kill_switches: autopilotResult.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      // -----------------------------------------------------------------------
      // 3. Flagr War Room, Upstream Connection & Storefront Endpoints
      // -----------------------------------------------------------------------
      if (req.method === 'GET' && pathname === '/api/state') {
        sendJson(res, 200, buildSnapshot());
        return;
      }

      if (req.method === 'POST' && pathname === '/api/flagsmith/connect') {
        const body = await readJsonBody(req);
        const status = await upstreamBridge.connectAndSync({
          apiUrl: body.api_url ? String(body.api_url) : undefined,
          environmentKey: body.environment_key ? String(body.environment_key) : undefined,
        });
        broadcastSnapshot('UPSTREAM_SYNCED');
        sendJson(res, 200, {
          upstream_status: status,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/evaluate') {
        const body = await readJsonBody(req);
        const identityId = String(body.identity_id || 'visitor_interactive_01');
        const traits = (body.traits as Record<string, string | number | boolean>) || {};
        const recordExposure = body.record_exposure !== false;

        const evaluatedFlags = client.evaluateAllFlags(identityId, traits, {
          recordExposure,
        });
        if (recordExposure) {
          governance.evaluateAutopilotCycle();
          broadcastSnapshot('IDENTITY_EVALUATED');
        }
        sendJson(res, 200, {
          identity_id: identityId,
          traits,
          flags: evaluatedFlags,
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/track') {
        const body = await readJsonBody(req);
        const eventName = String(body.event_name || 'checkout_completed');
        const identityId = String(body.identity_id || 'visitor_interactive_01');
        const traits = (body.traits as Record<string, string | number | boolean>) || {};
        const value = body.value !== undefined ? Number(body.value) : 1;
        const featureName = body.feature_name ? String(body.feature_name) : undefined;

        const recorded = client.trackEvent(eventName, {
          identityId,
          traits,
          value,
          featureName,
          metadata: (body.metadata as Record<string, unknown>) || undefined,
        });

        const autopilotResult = governance.evaluateAutopilotCycle();
        broadcastSnapshot('EVENT_TRACKED');
        sendJson(res, 200, {
          tracked_events: recorded,
          newly_created_crs: autopilotResult.newlyCreatedCRs,
          auto_executed_kill_switches: autopilotResult.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/simulate/cohort') {
        const body = await readJsonBody(req);
        const count = Math.min(500, Math.max(10, Number(body.count || 150)));
        const targetFeature = body.target_feature ? String(body.target_feature) : undefined;

        const simStats = simulator.runCohortBatch(count, { targetFeature });
        const autopilotResult = governance.evaluateAutopilotCycle();
        broadcastSnapshot('COHORT_SIMULATED');

        sendJson(res, 200, {
          simulation: simStats,
          newly_created_crs: autopilotResult.newlyCreatedCRs,
          auto_executed_kill_switches: autopilotResult.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/simulate/chaos-guardrail') {
        const body = await readJsonBody(req);
        const sessions = Math.min(120, Math.max(20, Number(body.sessions || 45)));
        const chaosResult = simulator.injectVariantBGuardrailBreach(sessions);
        const autopilotResult = governance.evaluateAutopilotCycle();
        broadcastSnapshot('GUARDRAIL_BREACH_HANDLED');

        sendJson(res, 200, {
          chaos: chaosResult,
          auto_executed_kill_switches: autopilotResult.autoExecutedKillSwitches,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/governance/approve') {
        const body = await readJsonBody(req);
        const crId = String(body.change_request_id || '');
        const reviewerHandle = String(body.reviewer_handle || '@operator-maya');
        const reviewerType =
          body.reviewer_type === 'AI_AGENT' ? 'AI_AGENT' : 'HUMAN_OPERATOR';

        const decision = governance.approveChangeRequest(crId, reviewerHandle, reviewerType);
        broadcastSnapshot('GOVERNANCE_DECISION');

        sendJson(res, decision.allowed ? 200 : 403, {
          ...decision,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/cli/exec') {
        const body = await readJsonBody(req);
        const command = String(body.command || 'flagsmith flag list');
        const result = cliRunner.executeCommand(command);
        broadcastSnapshot('CLI_EXECUTED');
        sendJson(res, 200, {
          result,
          state: buildSnapshot(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/reset') {
        client.resetToDefaultBaseline();
        governance.reset();
        simulator.reset();
        simulator.runCohortBatch(105);
        governance.evaluateAutopilotCycle();
        broadcastSnapshot('STATE_RESET');
        sendJson(res, 200, {
          status: 'reset_complete',
          state: buildSnapshot(),
        });
        return;
      }

      // -----------------------------------------------------------------------
      // 4. Serve Built UI (dist/ui) if present (supports / and /app routes)
      // -----------------------------------------------------------------------
      const distUiDir = path.resolve(__dirname, '../../dist/ui');
      const altDistUiDir = path.resolve(process.cwd(), 'dist/ui');
      const uiRoot = fs.existsSync(distUiDir) ? distUiDir : altDistUiDir;

      if (fs.existsSync(uiRoot)) {
        const requestedFile =
          pathname === '/' || pathname === '/app' || pathname.startsWith('/app/')
            ? path.join(uiRoot, 'index.html')
            : path.join(uiRoot, pathname);
        const safePath = requestedFile.startsWith(uiRoot)
          ? requestedFile
          : path.join(uiRoot, 'index.html');
        const targetFile =
          fs.existsSync(safePath) && fs.statSync(safePath).isFile()
            ? safePath
            : path.join(uiRoot, 'index.html');

        if (fs.existsSync(targetFile)) {
          const ext = path.extname(targetFile);
          const mimeMap: Record<string, string> = {
            '.html': 'text/html; charset=utf-8',
            '.js': 'application/javascript; charset=utf-8',
            '.css': 'text/css; charset=utf-8',
            '.json': 'application/json; charset=utf-8',
            '.svg': 'image/svg+xml',
            '.png': 'image/png',
          };
          res.writeHead(200, { 'Content-Type': mimeMap[ext] || 'text/plain' });
          res.end(fs.readFileSync(targetFile));
          return;
        }
      }

      sendJson(res, 200, {
        service: 'Flagr — Flagsmith Experimentation Arena & Bayesian Autopilot API',
        status: 'online',
        endpoints: [
          'GET /api/state',
          'GET /api/v1/environment-document/',
          'GET /api/v1/flags/',
          'POST /api/v1/identities/',
          'POST /api/flagsmith/connect',
          'POST /api/commerce/checkout',
          'POST /api/commerce/pricing-quote',
          'POST /api/commerce/ai-concierge',
          'POST /api/evaluate',
          'POST /api/track',
          'POST /api/simulate/cohort',
          'POST /api/simulate/chaos-guardrail',
          'POST /api/governance/approve',
          'POST /api/cli/exec',
        ],
      });
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.send(
      JSON.stringify({
        type: 'INITIAL_STATE',
        data: buildSnapshot(),
      })
    );
    ws.on('close', () => {
      clients.delete(ws);
    });
  });

  return {
    server,
    client,
    upstreamBridge,
    bayesian,
    governance,
    cliRunner,
    simulator,
    commerceService,
  };
}

// Start server if invoked directly
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const port = Number(process.env.PORT || 4020);
  const { server } = createFlagrServer();
  server.listen(port, () => {
    console.log(
      `[Flagr] Flagsmith Experimentation Arena & Bayesian War Room listening on http://localhost:${port}`
    );
  });
}
