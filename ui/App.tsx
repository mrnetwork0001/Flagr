import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, FlaskConical, Menu, RefreshCw, Store, TerminalSquare } from 'lucide-react';
import { BottomNav, Dialog, NavItem, PHONE_QUERY, Sidebar, useMedia } from './shell';
import {
  CLIExecutionResult,
  ExperimentBayesianReport,
  FlagsmithAuditEntry,
  FlagsmithChangeRequest,
  FlagsmithConnectionStatus,
  FlagsmithEnvironmentDocument,
  FlagsmithEvaluatedFlag,
  FlagsmithExperimentDefinition,
  FlagsmithExposureEvent,
  FlagsmithMetricDefinition,
  FlagsmithTrackedEvent,
  OfficialExperimentResults,
  OfficialVariantResult,
  VariantMetricStats,
} from '../src/flagsmith/types';
import { ApprovalSlip } from './components/ApprovalSlip';
import { PosteriorChart } from './components/PosteriorChart';
import { Storefront } from './components/Storefront';
import { ExperimentStatus, SERIES_TEXT, TrackDiagram } from './diagrams';
import {
  Button,
  Hollow,
  Lamp,
  Line,
  ReadGauge,
  Signal,
  Solid,
  Tag,
  Terminal,
  ThemeToggle,
  Wordmark,
  clock,
} from './kit';

// MORE exists only in the phone layout; a wide window falls back to Experiments.
type Tab = 'WAR_ROOM' | 'STOREFRONT' | 'CLI_TERMINAL' | 'MORE';

interface FlagrSnapshot {
  flagsmith: FlagsmithConnectionStatus;
  agents?: { mode: 'model' | 'rules'; provider: string | null; model: string | null };
  concierge?: { available: boolean; provider: string | null; model: string | null };
  official_results: Record<string, OfficialExperimentResults | null>;
  environment_document: FlagsmithEnvironmentDocument;
  experiments: FlagsmithExperimentDefinition[];
  bayesian_reports: ExperimentBayesianReport[];
  change_requests: FlagsmithChangeRequest[];
  audit_log: FlagsmithAuditEntry[];
  recent_exposures: FlagsmithExposureEvent[];
  recent_tracked_events: FlagsmithTrackedEvent[];
  totals: { exposures: number; tracked_events: number; change_requests: number };
  timestamp: string;
}

interface AppProps {
  initialTab?: Tab;
  onHome?: () => void;
}

interface Notice {
  signal: Signal;
  text: string;
}

const OPERATOR_TOKEN_KEY = 'flagr.operatorToken';

const STATUS: Record<ExperimentStatus, { text: string; signal: Signal }> = {
  RUNNING: { text: 'Running', signal: 'go' },
  PROMOTED_WINNER: { text: 'Winner at 100%', signal: 'go' },
  GUARDRAIL_HALTED: { text: 'Ended on control', signal: 'stop' },
  PAUSED: { text: 'Paused', signal: 'hold' },
  NOT_STARTED: { text: 'Not started', signal: 'off' },
};

const buildCliPresets = (environmentKey: string) => [
  { label: 'Flags in this environment', cmd: 'flagsmith flag list' },
  {
    label: 'What one identity is served',
    cmd: 'flagsmith evaluate exp_checkout_architecture --identity usr_growth_na_804 --trait plan_tier=growth',
  },
  { label: 'A flag and its variants', cmd: 'flagsmith feature get exp_checkout_architecture' },
  {
    label: 'Experiments, three fields each',
    cmd: `flagsmith api api/v1/environments/${environmentKey}/experiments/ --jq '.results[] | {id, feature: .feature.name, status}'`,
  },
  { label: 'State for a frontend SDK', cmd: 'flagsmith eval --identity usr_growth_na_804 --js' },
  { label: 'Gate a script on a flag', cmd: 'flagsmith evaluate flagr_sentinel_armed --test' },
  { label: 'A write (refused here)', cmd: 'flagsmith flag disable exp_checkout_architecture' },
];

const AUDIT_SIGNAL = (action: string): Signal =>
  action.startsWith('REJECTED') || action.includes('FAILED')
    ? 'stop'
    : action === 'EXPERIMENT_ENDED_ON_CONTROL'
    ? 'stop'
    : action === 'WINNER_ROLLED_OUT'
    ? 'go'
    : action === 'CHANGE_REQUEST_DRAFTED' || action.includes('DISARMED')
    ? 'hold'
    : 'off';

const humanise = (action: string) => action.toLowerCase().replace(/_/g, ' ');

/** How a metric's value reads for one arm, from either source. */
function formatValue(metric: FlagsmithMetricDefinition, value: number): string {
  if (metric.unit === '%') return `${value.toFixed(2)}%`;
  if (metric.unit === '$') return `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${metric.unit}`;
}

/** Flagsmith reports n and sum per arm; turn that into the same quantity the live read shows. */
function officialValue(metric: FlagsmithMetricDefinition, row: OfficialVariantResult): number {
  if (metric.aggregation === 'OCCURRENCE') return row.mean * 100;
  if (metric.aggregation === 'SUM') return row.sum;
  return row.mean;
}

const Pair: React.FC<{ official: React.ReactNode; live: React.ReactNode }> = ({ official, live }) => (
  <div className="space-y-0.5">
    <div className="flex items-center justify-end gap-1.5 text-ink">
      <span className="num">{official}</span>
      <Solid className="!h-1.5 !w-1.5 text-ink" />
    </div>
    <div className="flex items-center justify-end gap-1.5 text-ink-3">
      <span className="num">{live}</span>
      <Hollow className="!h-1.5 !w-1.5 !border text-ink-3" />
    </div>
  </div>
);

export const App: React.FC<AppProps> = ({ initialTab = 'WAR_ROOM', onHome }) => {
  const [snapshot, setSnapshot] = useState<FlagrSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rawTab, setActiveTab] = useState<Tab>(initialTab);
  const phone = useMedia(PHONE_QUERY);
  const activeTab: Tab = !phone && rawTab === 'MORE' ? 'WAR_ROOM' : rawTab;
  const [selectedFeature, setSelectedFeature] = useState<string>('exp_checkout_architecture');
  const [selectedMetricId, setSelectedMetricId] = useState<string>('m_checkout_completed');
  const [wsConnected, setWsConnected] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tokenAsk, setTokenAsk] = useState<
    | { kind: 'approve'; crId: string; handle: string; type: 'AI_AGENT' | 'HUMAN_OPERATOR' }
    | { kind: 'action'; retry: () => void }
    | null
  >(null);
  const [tokenDraft, setTokenDraft] = useState('');
  const [confirmRound, setConfirmRound] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [cliInput, setCliInput] = useState('flagsmith flag list');
  const [cliHistory, setCliHistory] = useState<CLIExecutionResult[]>([]);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error(`The Flagr server answered ${res.status}.`);
      setSnapshot((await res.json()) as FlagrSnapshot);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'The Flagr server is not reachable.');
    }
  }, []);

  useEffect(() => {
    fetchState();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg?.data) setSnapshot(msg.data as FlagrSnapshot);
        } catch {
          // A malformed frame is ignored; the next one replaces the whole snapshot.
        }
      };
    } catch {
      setWsConnected(false);
    }
    return () => ws?.close();
  }, [fetchState]);

  // Opened straight on the CLI tab (a deep link): show something useful at once.
  useEffect(() => {
    if (initialTab === 'CLI_TERMINAL') runCli('flagsmith flag list');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the selected metric valid when the experiment changes.
  useEffect(() => {
    const exp = snapshot?.experiments.find((e) => e.feature_name === selectedFeature);
    if (exp && !exp.metrics.some((m) => m.id === selectedMetricId)) {
      setSelectedMetricId(exp.metrics[0]?.id || '');
    }
  }, [selectedFeature, snapshot, selectedMetricId]);

  /**
   * POST to the Flagr server. `retry` marks an operator action: on a public deployment it sends the
   * operator token if one was entered, and when the server asks for it, opens the token dialog and
   * runs the action again once it is given. Approvals send the token themselves (see approve).
   */
  const post = async (path: string, body?: unknown, headers: Record<string, string> = {}, retry?: () => void) => {
    const stored = retry ? sessionStorage.getItem(OPERATOR_TOKEN_KEY) : null;
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(stored ? { 'X-Operator-Token': stored } : {}), ...headers },
      body: JSON.stringify(body ?? {}),
    });
    const json = await res.json();
    if (json.state) setSnapshot(json.state);
    if (retry && json.code === 'OPERATOR_ONLY') {
      sessionStorage.removeItem(OPERATOR_TOKEN_KEY);
      setTokenDraft('');
      setTokenAsk({ kind: 'action', retry });
    }
    return { res, json };
  };

  /** Buyers for whom the checkout drawer sells best but fails one payment in twenty-five. */
  const sendRiskyWinner = async () => {
    setBusy('risky');
    try {
      const { res, json } = await post('/api/simulate/cohort', { count: 360, scenario: 'risky_winner' }, {}, () => void sendRiskyWinner());
      setSelectedFeature('exp_checkout_architecture');
      if (!res.ok) return setNotice({ signal: 'stop', text: json.error || 'Sending visitors failed.' });
      const drafts = json.newly_created_crs?.length || 0;
      setNotice({
        signal: 'hold',
        text: drafts
          ? 'Sent 360 checkout visitors. The drawer sells best and fails about one payment in twenty-five; the autopilot drafted a rollout all the same.'
          : 'Sent 360 checkout visitors. The drawer sells best and fails about one payment in twenty-five, under the 4.5% limit. The autopilot\u2019s model is weighing that now; its decision appears in the log below within a few seconds.',
      });
    } finally {
      setBusy(null);
    }
  };

  const sendVisitors = async (count = 180) => {
    setBusy('cohort');
    try {
      const { res, json } = await post('/api/simulate/cohort', { count }, {}, () => void sendVisitors(count));
      if (!res.ok) return setNotice({ signal: 'stop', text: json.error || 'Sending visitors failed.' });
      const drafts = json.newly_created_crs?.length || 0;
      const stops = json.auto_executed_kill_switches?.length || 0;
      setNotice({
        signal: stops ? 'stop' : drafts ? 'hold' : 'go',
        text: `Sent ${count} simulated visitors through Flagsmith: ${json.simulation?.exposuresRecorded ?? 0} exposures, ${
          json.simulation?.eventsTracked ?? 0
        } conversion events. ${
          stops
            ? 'The sentinel ended an experiment on control after a guardrail breach.'
            : drafts
            ? `The autopilot drafted ${drafts} rollout${drafts > 1 ? 's' : ''}. Each needs Flagsmith and a human to agree.`
            : 'The live read has moved. Flagsmith recomputes its own figures when asked.'
        }`,
      });
    } finally {
      setBusy(null);
    }
  };

  /** `delayMs` below the default slows the upsell arm without making it time out. */
  const injectRegression = async (delayMs?: number) => {
    setBusy(delayMs ? 'slow' : 'chaos');
    try {
      const { res, json } = await post('/api/simulate/chaos-guardrail', { sessions: 90, delay_ms: delayMs }, {}, () => void injectRegression(delayMs));
      setSelectedFeature('exp_ai_concierge_strategy');
      setSelectedMetricId('m_response_latency_mean');
      if (!res.ok) return setNotice({ signal: 'stop', text: json.error || 'The simulation failed.' });
      const stop = json.auto_executed_kill_switches?.[0];
      setNotice(
        stop
          ? { signal: 'stop', text: `The fault flag slowed the upsell agent for ${json.chaos?.conciergeCalls ?? 60} real model calls. ${stop.justification}` }
          : {
              signal: 'hold',
              text: `The fault flag slowed the upsell agent for ${json.chaos?.conciergeCalls ?? 60} real model calls, and the flag is off again. No limit was crossed. If the arm is close to one, the sentinel\u2019s model is deciding now and its answer appears in the log below; otherwise the experiment is not running or flagr_sentinel_armed is off in Flagsmith.`,
            }
      );
    } finally {
      setBusy(null);
    }
  };

  const approve = async (
    crId: string,
    handle: string,
    type: 'AI_AGENT' | 'HUMAN_OPERATOR',
    withToken = false
  ) => {
    const headers: Record<string, string> = {};
    if (withToken) {
      const token = sessionStorage.getItem(OPERATOR_TOKEN_KEY) || '';
      if (!token) {
        // Ask in the console's own dialog; submitting it calls approve again with the token saved.
        setTokenDraft('');
        setTokenAsk({ kind: 'approve', crId, handle, type });
        return;
      }
      headers['X-Operator-Token'] = token;
    }
    setBusy(`approve:${crId}`);
    try {
      const { res, json } = await post(
        '/api/governance/approve',
        { change_request_id: crId, reviewer_handle: handle, reviewer_type: type },
        headers
      );
      if (res.ok) return setNotice({ signal: 'go', text: json.message });
      // A wrong token is asked for again next time, not remembered.
      if (json.code === 'REJECTED_OPERATOR_TOKEN') sessionStorage.removeItem(OPERATOR_TOKEN_KEY);
      setNotice({
        signal: json.code === 'REJECTED_AWAITING_FLAGSMITH_CONFIRMATION' ? 'hold' : 'stop',
        text: `${json.code || 'Refused'}. ${json.message || json.error || ''}`,
      });
    } finally {
      setBusy(null);
    }
  };

  const submitToken = () => {
    // Pasted tokens often carry a space, a newline or the shell's trailing % with them.
    const token = tokenDraft.trim().replace(/%$/, '');
    const ask = tokenAsk;
    if (!token || !ask) return;
    sessionStorage.setItem(OPERATOR_TOKEN_KEY, token);
    setTokenAsk(null);
    setTokenDraft('');
    if (ask.kind === 'approve') void approve(ask.crId, ask.handle, ask.type, true);
    else ask.retry();
  };

  const newRound = async () => {
    setConfirmRound(false);
    setBusy('reset');
    try {
      const { res, json } = await post('/api/reset', {}, {}, () => void newRound());
      setNotice(
        res.ok
          ? { signal: 'go', text: 'New round. Fresh experiments are running in Flagsmith, with no data yet.' }
          : { signal: 'stop', text: json.error || 'Could not start a new round.' }
      );
    } finally {
      setBusy(null);
    }
  };

  const refreshFlagsmith = async (featureName: string) => {
    setBusy('refresh');
    try {
      const { res, json } = await post('/api/flagsmith/refresh-results', { feature_name: featureName });
      const outcome = json.refreshed?.[featureName];
      if (!res.ok) setNotice({ signal: 'stop', text: json.error || 'Flagsmith did not answer.' });
      else if (outcome?.throttled_for_seconds)
        setNotice({
          signal: 'hold',
          text: `Flagsmith recomputes at most once every five minutes. Next refresh for ${featureName} in ${outcome.throttled_for_seconds} s.`,
        });
      else setNotice({ signal: 'go', text: `Flagsmith recomputed its results for ${featureName}.` });
    } finally {
      setBusy(null);
    }
  };

  const runCli = async (command?: string) => {
    const cmd = command ?? cliInput;
    setCliInput(cmd);
    setBusy('cli');
    try {
      const res = await fetch('/api/cli/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: cmd }),
      });
      const json = await res.json();
      if (json.result) setCliHistory((prev) => [json.result, ...prev.slice(0, 11)]);
    } finally {
      setBusy(null);
    }
  };

  const trackFromStorefront = async (
    eventName: string,
    identityId: string,
    traits: Record<string, string | number | boolean>,
    value: number,
    featureName: string
  ) => {
    await post('/api/track', {
      event_name: eventName,
      identity_id: identityId,
      traits,
      value,
      feature_name: featureName,
    });
  };

  const evaluateForStorefront = async (
    identityId: string,
    traits: Record<string, string | number | boolean>
  ): Promise<FlagsmithEvaluatedFlag[]> => {
    const res = await fetch('/api/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity_id: identityId, traits, record_exposure: true }),
    });
    const json = await res.json();
    fetchState();
    return (json.flags as FlagsmithEvaluatedFlag[]) || [];
  };

  if (!snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper px-6">
        <div className="max-w-md text-center">
          <Wordmark className="justify-center" />
          {loadError ? (
            <>
              <p className="mt-6 flex items-center justify-center gap-2 text-sm">
                <Lamp signal="stop" /> {loadError}
              </p>
              <p className="mt-2 text-sm text-ink-2">
                Flagr needs its server and a Flagsmith instance. Run <code>npm run flagsmith:up</code>,{' '}
                <code>npm run flagsmith:bootstrap</code> and <code>npm run dev</code>.
              </p>
            </>
          ) : (
            <p className="mt-6 flex items-center justify-center gap-2 text-sm text-ink-2">
              <Lamp signal="accent" pulse /> Connecting to Flagsmith&hellip;
            </p>
          )}
        </div>
      </div>
    );
  }

  const fs = snapshot.flagsmith;
  const exp = snapshot.experiments.find((e) => e.feature_name === selectedFeature) || snapshot.experiments[0];
  const report =
    snapshot.bayesian_reports.find((r) => r.feature_name === exp.feature_name) || snapshot.bayesian_reports[0];
  const metric = exp.metrics.find((m) => m.id === selectedMetricId) || exp.metrics[0];
  const liveRows: VariantMetricStats[] = report.metric_reports[metric.id] || [];
  const official = snapshot.official_results?.[exp.feature_name] || null;
  const officialRows = official?.metrics[metric.id] || [];
  const featureState = snapshot.environment_document.feature_states.find((f) => f.feature.name === exp.feature_name);
  const refreshWait = official?.next_refresh_allowed_at
    ? Math.max(0, Math.ceil((Date.parse(official.next_refresh_allowed_at) - now) / 1000))
    : 0;
  const pendingCount = snapshot.change_requests.filter((c) => c.status === 'PENDING_HUMAN_APPROVAL').length;
  const cliPresets = buildCliPresets(fs.environment_key);

  const stoppedCount = snapshot.change_requests.filter((c) => c.status === 'AUTO_EXECUTED_GUARDRAIL').length;
  const navItems: NavItem[] = [
    { id: 'WAR_ROOM', label: 'Experiments', short: 'Tests', icon: FlaskConical, waiting: pendingCount || undefined, alarm: stoppedCount || undefined },
    { id: 'STOREFRONT', label: 'Storefront', short: 'Shop', icon: Store },
    { id: 'CLI_TERMINAL', label: 'Flagsmith CLI', short: 'CLI', icon: TerminalSquare },
  ];
  const goTo = (id: string) => {
    setActiveTab(id as Tab);
    window.scrollTo({ top: 0 });
    if (id === 'CLI_TERMINAL' && cliHistory.length === 0) runCli('flagsmith flag list');
  };
  const flagsmithLine = fs.connected
    ? `Flagsmith ${fs.flagsmith_version ?? ''} \u00b7 ${fs.project.name} / ${fs.environment_name}`
    : 'Flagsmith unreachable';

  return (
    <div className="flex min-h-screen bg-paper">
      <Dialog open={tokenAsk !== null} onClose={() => setTokenAsk(null)} label={tokenAsk?.kind === 'action' ? 'Operator only' : 'Key 3 of 3'} title="Operator token">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitToken();
          }}
        >
          <p className="text-sm text-ink-2">
            {tokenAsk?.kind === 'action'
              ? 'This is a public demo. Sending traffic, injecting a fault and starting a new round change the shared experiments and spend model credits, so they need the same token as an approval. '
              : 'A rollout needs a secret no agent holds. '} Flagr printed it on the server console at startup and saved it in{' '}
            <code className="text-ink">.flagsmith-local/operator-token</code>.
          </p>
          <label htmlFor="operator-token" className="label mt-4 block">
            Token
          </label>
          <input
            id="operator-token"
            type="password"
            autoFocus
            autoComplete="off"
            value={tokenDraft}
            onChange={(e) => setTokenDraft(e.target.value)}
            className="mt-1.5 h-11 w-full border border-rule bg-paper px-3 font-mono text-sm outline-none focus:border-ink"
          />
          <p className="mt-2 font-mono text-2xs text-ink-3">cat .flagsmith-local/operator-token</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setTokenAsk(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" disabled={!tokenDraft.trim()}>
              Approve the rollout
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog open={confirmRound} onClose={() => setConfirmRound(false)} label="Flagsmith" title="Start a new round?">
        <p className="text-sm text-ink-2">
          Every running Flagsmith experiment is ended on control. It stays in Flagsmith as history, and a fresh one is
          started with no data.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmRound(false)}>
            Cancel
          </Button>
          <Button variant="accent" onClick={newRound}>
            Start a new round
          </Button>
        </div>
      </Dialog>
      {!phone && (
        <Sidebar
          items={navItems}
          groups={[
            { label: '', ids: ['WAR_ROOM'] },
            { label: 'Application', ids: ['STOREFRONT'] },
            { label: 'Tools', ids: ['CLI_TERMINAL'] },
          ]}
          active={activeTab}
          onSelect={goTo}
          onHome={onHome}
          footer={(collapsed) =>
            collapsed ? (
              <div className="flex flex-col items-center gap-2 py-3">
                <a href={fs.dashboard_url || undefined} target="_blank" rel="noreferrer" title={flagsmithLine} className="flex h-9 w-9 items-center justify-center">
                  <Lamp signal={fs.connected ? 'go' : 'stop'} pulse={fs.connected} />
                </a>
                <ThemeToggle />
              </div>
            ) : (
              <div className="space-y-2.5 px-4 py-3.5">
                <a href={fs.dashboard_url || undefined} target="_blank" rel="noreferrer" title="Open the Flagsmith dashboard" className="flex items-start gap-2.5 text-xs text-ink-2 hover:text-ink">
                  <Lamp signal={fs.connected ? 'go' : 'stop'} pulse={fs.connected} className="mt-1" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">
                      {fs.connected ? `Flagsmith ${fs.flagsmith_version ?? ''}` : 'Flagsmith unreachable'}
                    </span>
                    <span className="block truncate">{fs.project.name} / {fs.environment_name}</span>
                  </span>
                  <ArrowUpRight className="ml-auto mt-0.5 h-3 w-3 shrink-0" />
                </a>
                <p className="text-2xs leading-relaxed text-ink-3" title="Who decides for the sentinel and the autopilot">
                  {snapshot.agents?.mode === 'model'
                    ? `Agents reason with ${snapshot.agents.model} on ${snapshot.agents.provider}, inside fixed limits.`
                    : 'No model configured: the agents act on fixed rules.'}
                </p>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-xs text-ink-2">
                    <Lamp signal={fs.sentinel_armed ? 'go' : 'off'} /> Sentinel {fs.sentinel_armed ? 'armed' : 'disarmed'}
                  </span>
                  <ThemeToggle />
                </div>
              </div>
            )
          }
        />
      )}

      <div className={`flex min-w-0 flex-1 flex-col ${phone ? 'pb-24' : ''}`}>
      {phone && (
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-rule bg-paper/95 px-4 backdrop-blur">
          <button type="button" onClick={onHome} aria-label="Flagr overview">
            <Wordmark />
          </button>
          <span className="flex items-center gap-2 font-mono text-2xs text-ink-2">
            <Lamp signal={fs.connected ? 'go' : 'stop'} pulse={fs.connected} />
            {fs.connected ? `Flagsmith ${fs.flagsmith_version ?? ''}` : 'unreachable'}
          </span>
        </header>
      )}

      {/* Action bar */}
      <div className="border-b border-rule bg-surface">
        <div className="mx-auto flex w-full max-w-[90rem] flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3 sm:px-8">
          <dl className="flex flex-wrap items-center gap-x-8 gap-y-2">
            {[
              ['Exposures sent', snapshot.totals.exposures.toLocaleString()],
              ['Events sent', snapshot.totals.tracked_events.toLocaleString()],
              ['Events in Flagsmith', fs.warehouse?.total_events_received?.toLocaleString() ?? '—'],
            ].map(([k, v]) => (
              <div key={k} className="flex items-baseline gap-2">
                <dt className="label">{k}</dt>
                <dd className="num text-sm">{v}</dd>
              </div>
            ))}
            {(fs.events_rejected > 0 || !fs.warehouse) && (
              <div className="flex items-baseline gap-2 text-stop" title={fs.events_fault || undefined}>
                <dt className="label text-stop">{fs.warehouse ? 'Refused by Flagsmith' : 'Warehouse'}</dt>
                <dd className="num text-sm">{fs.warehouse ? fs.events_rejected.toLocaleString() : 'none connected'}</dd>
              </div>
            )}
            <div className="flex items-center gap-2">
              <dt className="label">Sentinel</dt>
              <dd className="flex items-center gap-1.5 text-sm">
                <Lamp signal={fs.sentinel_armed ? 'go' : 'off'} /> {fs.sentinel_armed ? 'Armed' : 'Disarmed'}
              </dd>
            </div>
            {!wsConnected && <Tag tone="hold">live updates paused</Tag>}
          </dl>
          <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto [&>button]:min-h-[44px] [&>button]:flex-1 sm:[&>button]:min-h-0 sm:[&>button]:flex-none">
            <Button variant="primary" disabled={busy !== null} onClick={() => sendVisitors(180)}>
              {busy === 'cohort' ? 'Sending…' : 'Send 180 visitors'}
            </Button>
            <Button
              variant="ghost"
              disabled={busy !== null}
              onClick={sendRiskyWinner}
              title="360 checkout visitors for whom the drawer sells best but fails one payment in twenty-five: a winner the autopilot's model may decline to draft"
            >
              {busy === 'risky' ? 'Sending…' : 'Send a risky winner'}
            </Button>
            <Button
              variant="ghost"
              disabled={busy !== null || !snapshot.concierge?.available}
              onClick={() => injectRegression(5000)}
              title="Turns flagr_concierge_fault on with a 5 second delay and sends 90 visitors to the AI concierge (about a minute and a half). The arm slows without breaking, so the sentinel's model decides."
            >
              {busy === 'slow' ? 'Fault flag on, calling the model…' : 'Slow one arm'}
            </Button>
            <Button
              variant="hold"
              disabled={busy !== null || !snapshot.concierge?.available}
              onClick={() => injectRegression()}
              title="Turns flagr_concierge_fault on in Flagsmith with an 18 second delay, sends 90 visitors to the AI concierge (real model calls, about two minutes), then turns it off. The upsell arm's answers time out."
            >
              {busy === 'chaos' ? 'Fault flag on, calling the model…' : 'Inject a fault'}
            </Button>
            <Button variant="ghost" disabled={busy !== null} onClick={() => setConfirmRound(true)} title="End running experiments on control and start fresh ones in Flagsmith">
              {busy === 'reset' ? 'Starting…' : 'New round'}
            </Button>
          </div>
        </div>
      </div>

      {/* Notice */}
      {notice && (
        <div
          role="status"
          className={`border-b ${
            notice.signal === 'stop'
              ? 'border-stop/30 bg-stop/[0.06]'
              : notice.signal === 'hold'
              ? 'border-hold/30 bg-hold/[0.07]'
              : 'border-go/30 bg-go/[0.06]'
          }`}
        >
          <div className="mx-auto flex w-full max-w-[90rem] items-start gap-3 px-4 py-2.5 text-sm sm:px-8">
            <Lamp signal={notice.signal} className="mt-1.5" />
            <p className="flex-1">{notice.text}</p>
            <button type="button" onClick={() => setNotice(null)} className="text-xs text-ink-3 underline hover:text-ink">
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[90rem] px-4 py-6 sm:px-8 sm:py-8">
        {/* ============================== Experiments ============================== */}
        {activeTab === 'WAR_ROOM' && (
          <div className="grid gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="min-w-0">
              {/* Experiment selector */}
              <div className="grid border border-rule sm:grid-cols-3" role="tablist" aria-label="Experiments">
                {snapshot.bayesian_reports.map((rep, i) => {
                  const e = snapshot.experiments.find((x) => x.feature_name === rep.feature_name);
                  const selected = rep.feature_name === exp.feature_name;
                  const status = STATUS[rep.status];
                  const top = [...(rep.metric_reports[rep.primary_metric_id] || [])]
                    .filter((s) => s.variant_key !== e?.control_variant_key)
                    .sort((a, b) => b.chance_to_beat_control_pct - a.chance_to_beat_control_pct)[0];
                  return (
                    <button
                      key={rep.feature_name}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setSelectedFeature(rep.feature_name)}
                      className={`relative px-4 py-3 text-left transition-colors ${i > 0 ? 'border-t border-rule sm:border-l sm:border-t-0' : ''} ${
                        selected ? 'bg-surface' : 'hover:bg-surface/60'
                      }`}
                    >
                      {selected && <span className="absolute inset-x-0 top-0 h-0.5 bg-ink" />}
                      <div className="flex items-center gap-2">
                        <Lamp signal={status.signal} pulse={rep.status === 'RUNNING'} />
                        <span className="truncate font-mono text-sm font-medium">{rep.feature_name}</span>
                      </div>
                      <div className="mt-1.5 flex items-baseline justify-between gap-3 text-xs text-ink-3">
                        <span>
                          {status.text}, <span className="num">{rep.total_exposures}</span> exposed
                        </span>
                        {top && rep.total_exposures > 0 && rep.status === 'RUNNING' && (
                          <span className="num inline-flex items-center gap-1.5 text-ink-2" title="Live chance to beat control, best challenger">
                            <Hollow className="!h-1.5 !w-1.5 !border" /> {top.chance_to_beat_control_pct}%
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Experiment head */}
              <div className="mt-8 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="min-w-0">
                  <a
                    href={exp.flagsmith_dashboard_url || fs.dashboard_url || undefined}
                    target="_blank"
                    rel="noreferrer"
                    className="label inline-flex items-center gap-1 hover:text-ink"
                  >
                    Flagsmith experiment #{exp.flagsmith_experiment_id ?? '?'} <ArrowUpRight className="h-3 w-3" />
                  </a>
                  <h1 className="display-tight mt-1.5 text-2xl">{exp.title.replace(/^Experiment \d+:\s*/, '')}</h1>
                </div>
                <Tag tone={STATUS[exp.status].signal}>{STATUS[exp.status].text}</Tag>
              </div>
              <p className="mt-3 max-w-[46rem] border-l-2 border-rule pl-4 text-sm text-ink-2">
                <span className="text-ink">Hypothesis.</span> {exp.hypothesis}
              </p>

              {/* Traffic split */}
              <section className="mt-8">
                <div className="flex items-end justify-between border-b border-ink pb-2">
                  <h2 className="display-tight text-lg">Traffic</h2>
                  <span className="flex gap-6 font-mono text-2xs text-ink-3">
                    <span>share</span>
                    <span className="w-16 text-right">exposed</span>
                  </span>
                </div>
                {featureState && (
                  <TrackDiagram
                    status={exp.status}
                    arms={featureState.multivariate_feature_state_values.map((arm) => ({
                      key: arm.key,
                      label: arm.label.replace(/^(Control|Variant [A-Z]):\s*/, ''),
                      weight: arm.default_percentage_allocation,
                      isControl: arm.key === exp.control_variant_key,
                      detail: (
                        <span className="num block w-16 text-sm">
                          {(report.metric_reports[report.primary_metric_id] || []).find((s) => s.variant_key === arm.key)
                            ?.exposures ?? 0}
                        </span>
                      ),
                    }))}
                  />
                )}
                <p className="mt-2 text-xs text-ink-3">
                  Sample ratio check, live read: p = <span className="num">{report.srm_p_value}</span>
                  {report.srm_detected ? (
                    <span className="text-stop"> (mismatch: do not act on these results)</span>
                  ) : (
                    ' (split as configured)'
                  )}
                  . Flagsmith:{' '}
                  {official?.srm_p_value === null || official?.srm_p_value === undefined
                    ? 'not reported'
                    : `p = ${official.srm_p_value}`}
                  .
                </p>
              </section>

              {/* Results: both reads */}
              <section className="mt-10">
                <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-ink pb-2">
                  <h2 className="display-tight text-lg">Results</h2>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Solid className="text-ink" /> Flagsmith, {official?.as_of ? `as of ${clock(official.as_of)}` : 'not computed yet'}
                      {official?.is_final ? ' (final)' : ''}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Hollow className="text-ink" /> Flagr live read
                    </span>
                    <Button
                      size="sm"
                      disabled={busy !== null || refreshWait > 0 || official?.is_final === true || exp.status !== 'RUNNING'}
                      onClick={() => refreshFlagsmith(exp.feature_name)}
                      title="Flagsmith recomputes on request, at most once every five minutes"
                    >
                      <RefreshCw className="h-3 w-3" />
                      {official?.is_final
                        ? 'Results are final'
                        : refreshWait > 0
                        ? `Refresh in ${Math.floor(refreshWait / 60)}:${String(refreshWait % 60).padStart(2, '0')}`
                        : 'Ask Flagsmith to recompute'}
                    </Button>
                  </div>
                </div>

                {/* Metric selector */}
                <div className="scroll-thin flex gap-1 overflow-x-auto border-b border-rule" role="tablist" aria-label="Metrics">
                  {exp.metrics.map((m) => {
                    const active = m.id === metric.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSelectedMetricId(m.id)}
                        className={`relative flex shrink-0 items-center gap-2 px-3 py-2.5 text-sm ${
                          active ? 'text-ink' : 'text-ink-3 hover:text-ink'
                        }`}
                      >
                        {m.label}
                        {m.role === 'GUARDRAIL' ? <Tag tone="hold">guardrail</Tag> : m.role === 'PRIMARY' ? <Tag>primary</Tag> : null}
                        {active && <span className="absolute inset-x-3 -bottom-px h-0.5 bg-ink" />}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-xs text-ink-3">
                  <span className="font-mono">{metric.event_name}</span>, {metric.aggregation.toLowerCase()},{' '}
                  {metric.direction === 'INCREASE' ? 'higher is better' : 'lower is better'}
                  {metric.guardrail_threshold !== undefined && (
                    <>
                      . Guardrail: the sentinel stops the experiment if a variant passes{' '}
                      <span className="num text-ink-2">{formatValue(metric, metric.guardrail_threshold)}</span>
                    </>
                  )}
                  .
                </p>

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[44rem] text-sm">
                    <thead>
                      <tr className="border-b border-rule text-left text-xs text-ink-3">
                        <th className="py-2 pr-4 font-normal">Arm</th>
                        <th className="py-2 pr-4 text-right font-normal">Exposed</th>
                        <th className="py-2 pr-4 text-right font-normal">Value</th>
                        <th className="py-2 pr-4 text-right font-normal">Lift vs control</th>
                        <th className="w-64 py-2 font-normal">
                          <span className="flex justify-between">
                            <span>Chance to beat control</span>
                            <span className="num">{exp.win_probability_threshold}% to ship</span>
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rule">
                      {liveRows.map((row, i) => {
                        const isControl = row.variant_key === exp.control_variant_key;
                        const off = officialRows.find((o) => o.variant_key === row.variant_key);
                        return (
                          <tr key={row.variant_key} className="align-middle">
                            <td className="py-3 pr-4">
                              <div className="flex items-center gap-2">
                                <span className={`inline-block h-0.5 w-3 bg-current ${SERIES_TEXT[i] ?? 'text-ink'}`} />
                                <span className="font-mono font-medium">{row.variant_key}</span>
                                {isControl && <Tag>control</Tag>}
                                {row.guardrail_breached && <Tag tone="stop">over limit</Tag>}
                              </div>
                            </td>
                            <td className="py-3 pr-4 text-right">
                              <Pair official={off ? off.n : '—'} live={row.exposures} />
                            </td>
                            <td className="py-3 pr-4 text-right">
                              <Pair
                                official={off && off.n > 0 ? formatValue(metric, officialValue(metric, off)) : '—'}
                                live={row.exposures > 0 ? formatValue(metric, row.observed_rate_or_mean) : '—'}
                              />
                            </td>
                            <td className="py-3 pr-4 text-right">
                              {isControl ? (
                                <span className="text-xs text-ink-3">baseline</span>
                              ) : (
                                <Pair
                                  official={
                                    off?.lift_pct === null || off?.lift_pct === undefined
                                      ? 'collecting'
                                      : `${off.lift_pct >= 0 ? '+' : ''}${off.lift_pct}%`
                                  }
                                  live={row.exposures > 0 ? `${row.expected_lift_pct >= 0 ? '+' : ''}${row.expected_lift_pct}%` : '—'}
                                />
                              )}
                            </td>
                            <td className="py-3">
                              {isControl ? (
                                <span className="text-xs text-ink-3">&mdash;</span>
                              ) : (
                                <div className="flex items-center gap-3">
                                  <ReadGauge
                                    className="flex-1"
                                    threshold={exp.win_probability_threshold}
                                    official={off?.chance_to_win_pct ?? null}
                                    live={row.exposures > 0 ? row.chance_to_beat_control_pct : null}
                                  />
                                  <div className="w-[4.25rem] shrink-0">
                                    <Pair
                                      official={
                                        off?.chance_to_win_pct === null || off?.chance_to_win_pct === undefined
                                          ? '—'
                                          : `${off.chance_to_win_pct}%`
                                      }
                                      live={row.exposures > 0 ? `${row.chance_to_beat_control_pct}%` : '—'}
                                    />
                                  </div>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {officialRows.length === 0 && (
                  <p className="mt-3 text-xs text-ink-3">
                    Flagsmith has not computed results for this experiment yet. It needs 50 identities per arm (and 5
                    conversions for a rate) before it reports a comparison.
                  </p>
                )}
              </section>

              {/* Live posterior */}
              <section className="mt-10">
                <PosteriorChart stats={liveRows} unit={metric.unit} controlKey={exp.control_variant_key} direction={metric.direction} />
              </section>

              {/* By trait */}
              {report.segment_cohorts.length > 0 && (
                <details className="mt-10 border-t border-rule pt-4">
                  <summary className="cursor-pointer text-sm text-ink-2 hover:text-ink">
                    Live read by identity trait ({exp.metrics[0]?.label.toLowerCase()})
                  </summary>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[36rem] text-sm">
                      <thead>
                        <tr className="border-b border-rule text-left text-xs text-ink-3">
                          <th className="py-2 pr-4 font-normal">Trait</th>
                          <th className="py-2 pr-4 text-right font-normal">Exposed</th>
                          <th className="py-2 pr-4 font-normal">Leading arm</th>
                          <th className="py-2 pr-4 text-right font-normal">Its rate</th>
                          <th className="py-2 text-right font-normal">vs control</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rule">
                        {report.segment_cohorts.map((seg) => (
                          <tr key={`${seg.trait_key}:${seg.trait_value}`}>
                            <td className="py-2 pr-4 font-mono text-xs">
                              {seg.trait_key}={seg.trait_value}
                            </td>
                            <td className="num py-2 pr-4 text-right">{seg.total_exposures}</td>
                            <td className="py-2 pr-4 font-mono text-xs">{seg.leading_variant_key}</td>
                            <td className="num py-2 pr-4 text-right">{seg.leading_variant_rate}%</td>
                            <td className="num py-2 text-right text-ink-2">
                              {seg.relative_lift_pct >= 0 ? '+' : ''}
                              {seg.relative_lift_pct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>

            {/* Sign-off rail */}
            <aside className="min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto scroll-thin">
              <div className="flex items-end justify-between border-b border-ink pb-2">
                <h2 className="display-tight text-lg">Sign-off</h2>
                <span className="label">{pendingCount} waiting</span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-ink-2">
                The sentinel may end an experiment on control by itself. A rollout is only ever drafted: applying one
                takes the operator token, an approver that is not an agent, and Flagsmith&rsquo;s own results.
              </p>

              <div className="mt-4 space-y-4">
                {snapshot.change_requests.length === 0 ? (
                  <div className="border border-dashed border-rule px-4 py-6 text-center text-sm text-ink-2">
                    Nothing to sign.
                    <span className="mt-1 block text-xs text-ink-3">
                      Send visitors. When the live read gives a variant a 95% chance to beat control, with 60 identities
                      per arm, a rollout is drafted here.
                    </span>
                  </div>
                ) : (
                  [...snapshot.change_requests]
                    // The experiment on screen first, so its slip is the one that is open.
                    .sort((a, b) => Number(b.feature_name === exp.feature_name) - Number(a.feature_name === exp.feature_name))
                    .map((cr) => (
                      <ApprovalSlip
                        key={cr.id}
                        cr={cr}
                        busy={busy !== null}
                        folded={cr.feature_name !== exp.feature_name}
                        onOpen={() => setSelectedFeature(cr.feature_name)}
                        onApprove={approve}
                      />
                    ))
                )}
              </div>

              <div className="mt-10 flex items-end justify-between border-b border-ink pb-2">
                <h2 className="display-tight text-lg">Decision log</h2>
                <span className="label">this session</span>
              </div>
              {snapshot.audit_log.length === 0 ? (
                <p className="mt-3 text-xs text-ink-3">Every draft, refusal and change in Flagsmith is listed here.</p>
              ) : (
                <ol className="divide-y divide-rule">
                  {snapshot.audit_log.map((entry) => (
                    <li key={entry.id} className="py-2.5">
                      <div className="flex items-center gap-2 text-xs">
                        <Lamp signal={AUDIT_SIGNAL(entry.action)} />
                        <span className="font-medium first-letter:uppercase">{humanise(entry.action)}</span>
                        <span className="num ml-auto text-2xs text-ink-3">{clock(entry.timestamp)}</span>
                      </div>
                      <p className="mt-1 pl-4 text-xs leading-relaxed text-ink-2">
                        <span className="font-mono text-ink-3">{entry.actor}</span> {entry.details}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </aside>
          </div>
        )}

        {/* ============================== Storefront ============================== */}
        {activeTab === 'STOREFRONT' && (
          <Storefront onTrackEvent={trackFromStorefront} onEvaluateIdentity={evaluateForStorefront} />
        )}

        {/* ============================== CLI ============================== */}
        {activeTab === 'CLI_TERMINAL' && (
          <div className="grid gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink pb-2">
                <h1 className="display-tight text-2xl">Flagsmith CLI</h1>
                <span className="label">v{fs.cli_version ?? '2'} &middot; read-only here</span>
              </div>
              <p className="mt-3 max-w-prose text-sm text-ink-2">
                Commands run on the Flagr server with the real <code>flagsmith</code> binary against{' '}
                <span className="font-mono text-xs">{fs.api_url}</span>. A web page is the wrong place to hold the keys
                to production, so anything that could change Flagsmith is refused before it reaches the CLI.
              </p>

              <ul className="mt-6 grid gap-x-8 sm:grid-cols-2">
                {cliPresets.map((preset) => (
                  <li key={preset.label} className="border-b border-rule">
                    <button
                      type="button"
                      onClick={() => runCli(preset.cmd)}
                      disabled={busy === 'cli'}
                      className="group w-full py-2.5 text-left"
                    >
                      <span className="block text-sm group-hover:text-accent">{preset.label}</span>
                      <span className="block truncate font-mono text-2xs text-ink-3">{preset.cmd}</span>
                    </button>
                  </li>
                ))}
              </ul>

              <form
                className="mt-6 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  runCli();
                }}
              >
                <label htmlFor="cli-input" className="sr-only">
                  Flagsmith CLI command
                </label>
                <div className="flex flex-1 items-center gap-2 bg-term px-3 font-mono text-sm text-term-ink">
                  <span className="select-none text-term-ink/40">$</span>
                  <input
                    id="cli-input"
                    type="text"
                    value={cliInput}
                    onChange={(e) => setCliInput(e.target.value)}
                    spellCheck={false}
                    autoComplete="off"
                    className="h-10 w-full bg-transparent text-term-ink outline-none placeholder:text-term-ink/30"
                    placeholder="flagsmith flag list"
                  />
                </div>
                <Button type="submit" variant="primary" size="lg" disabled={busy === 'cli'}>
                  Run
                </Button>
              </form>

              <Terminal className="mt-3 min-h-[16rem]">
                {cliHistory.length === 0 ? (
                  <Line kind="note"># Pick a command above, or type one and press Run.</Line>
                ) : (
                  cliHistory.map((item, idx) => (
                    <div key={`${item.executed_at}-${idx}`} className={idx > 0 ? 'mt-4 border-t border-white/10 pt-4' : ''}>
                      <Line kind="cmd">{item.command.replace(/^flagsmith /, 'flagsmith ')}</Line>
                      {item.stdout && <Line>{item.stdout}</Line>}
                      {item.stderr && <Line kind={item.exit_code === 0 ? 'note' : 'err'}>{item.stderr}</Line>}
                      <Line kind="note">
                        # exit {item.exit_code}
                        {item.duration_ms ? ` in ${Math.round(item.duration_ms)} ms` : item.exit_code === 126 ? ', refused by Flagr' : ''}
                      </Line>
                    </div>
                  ))
                )}
              </Terminal>
            </div>

            <aside className="min-w-0 space-y-10">
              <div>
                <div className="border-b border-ink pb-2">
                  <h2 className="display-tight text-lg">Agent Skill</h2>
                </div>
                <p className="mt-3 text-sm text-ink-2">
                  The same CLI drives a packaged skill that takes a coding agent through a whole experiment: flag,
                  metrics, experiment, start, split check, results, and a guarded stop or rollout.
                </p>
                <dl className="mt-4 divide-y divide-rule border-y border-rule text-sm">
                  {[
                    ['Whole job', '13 commands, 659 tokens of output'],
                    ['Needs', 'only the flagsmith binary'],
                    ['start, ship', 'refuse without a named human'],
                    ['ship', 'refuses under 95% in Flagsmith'],
                  ].map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-3 py-2.5">
                      <dt className="label pt-0.5">{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 font-mono text-2xs text-ink-3">skills/flagsmith-experiment-ops/SKILL.md</p>
              </div>

              <div>
                <div className="flex items-end justify-between border-b border-ink pb-2">
                  <h2 className="display-tight text-lg">Sent to Flagsmith</h2>
                  <span className="label">latest events</span>
                </div>
                {snapshot.recent_tracked_events.length === 0 ? (
                  <p className="mt-3 text-xs text-ink-3">No conversion events yet in this round.</p>
                ) : (
                  <ol className="divide-y divide-rule">
                    {snapshot.recent_tracked_events.slice(0, 12).map((ev) => (
                      <li key={ev.id} className="flex items-baseline gap-3 py-2 text-xs">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-mono text-ink">{ev.event_name}</span>
                          <span className="block truncate text-ink-3">
                            {ev.variant_key} &middot; {ev.identity_id}
                          </span>
                        </span>
                        <span className="num shrink-0 text-ink-2">{ev.value}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </aside>
          </div>
        )}
        {/* ============================== More (phone) ============================== */}
        {activeTab === 'MORE' && (
          <div>
            <h1 className="display-tight border-b border-ink pb-2 text-2xl">More</h1>
            <ul className="mt-4 divide-y divide-rule border border-rule bg-surface">
              <li>
                <a href={fs.dashboard_url || undefined} target="_blank" rel="noreferrer" className="flex min-h-[68px] items-center gap-3 px-4 py-3 active:bg-ink/5">
                  <Lamp signal={fs.connected ? 'go' : 'stop'} pulse={fs.connected} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">Flagsmith dashboard</span>
                    <span className="block truncate text-xs text-ink-3">{flagsmithLine}</span>
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-ink-3" />
                </a>
              </li>
              <li>
                <button type="button" onClick={onHome} className="flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left active:bg-ink/5">
                  <span className="flex-1">
                    <span className="block font-medium">Overview</span>
                    <span className="block text-xs text-ink-3">How Flagr works, and how to run it</span>
                  </span>
                </button>
              </li>
              <li className="flex min-h-[68px] items-center gap-3 px-4 py-3">
                <span className="flex-1">
                  <span className="block font-medium">Theme</span>
                  <span className="block text-xs text-ink-3">Switch between light and dark</span>
                </span>
                <ThemeToggle />
              </li>
              <li className="flex min-h-[68px] items-center gap-3 px-4 py-3">
                <Lamp signal={fs.sentinel_armed ? 'go' : 'off'} />
                <span className="flex-1">
                  <span className="block font-medium">Sentinel {fs.sentinel_armed ? 'armed' : 'disarmed'}</span>
                  <span className="block text-xs text-ink-3">Set by the flagr_sentinel_armed flag in Flagsmith</span>
                </span>
              </li>
            </ul>
            <p className="mt-4 text-center font-mono text-2xs text-ink-3">
              SDK {fs.sdk_version ?? '?'} &middot; CLI v{fs.cli_version ?? '?'}
            </p>
          </div>
        )}
      </main>
      </div>
      {phone && (
        <BottomNav
          items={[...navItems, { id: 'MORE', label: 'More', short: 'More', icon: Menu }]}
          active={activeTab}
          onSelect={goTo}
        />
      )}
    </div>
  );
};

export default App;
