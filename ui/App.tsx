import React, { useState, useEffect, useCallback } from 'react';
import {
  FlagsmithEnvironmentDocument,
  FlagsmithExperimentDefinition,
  ExperimentBayesianReport,
  FlagsmithChangeRequest,
  FlagsmithAuditEntry,
  FlagsmithExposureEvent,
  FlagsmithTrackedEvent,
  FlagsmithEvaluatedFlag,
  CLIExecutionResult,
} from '../src/flagsmith/types';
import { PosteriorChart } from './components/PosteriorChart';
import { StorefrontArena } from './components/StorefrontArena';
import {
  Flag,
  Activity,
  ShieldAlert,
  CheckCircle2,
  Terminal,
  Store,
  BarChart3,
  Play,
  RotateCcw,
  Lock,
  UserCheck,
  Bot,
  AlertOctagon,
  Sliders,
  Code2,
  Sparkles,
  Layers,
} from 'lucide-react';

interface FlagrSnapshot {
  upstream_status?: {
    mode: string;
    api_url: string;
    environment_key_masked: string;
    connected: boolean;
    last_sync_at: string | null;
    upstream_latency_ms: number | null;
    synced_flags_count: number;
    last_error: string | null;
  };
  environment_document: FlagsmithEnvironmentDocument;
  experiments: FlagsmithExperimentDefinition[];
  bayesian_reports: ExperimentBayesianReport[];
  change_requests: FlagsmithChangeRequest[];
  audit_log: FlagsmithAuditEntry[];
  recent_exposures: FlagsmithExposureEvent[];
  recent_tracked_events: FlagsmithTrackedEvent[];
  totals: {
    exposures: number;
    tracked_events: number;
    change_requests: number;
  };
  timestamp: string;
}

interface AppProps {
  initialTab?: 'WAR_ROOM' | 'STOREFRONT' | 'CLI_TERMINAL';
  onHome?: () => void;
}

const CLI_PRESETS = [
  {
    label: 'flagsmith flag list',
    cmd: 'flagsmith flag list',
  },
  {
    label: 'Evaluate VIP Segment Override',
    cmd: 'flagsmith evaluate exp_checkout_architecture --identity usr_vip_fast_919 --trait vip_fast_track=true --trait plan_tier=growth',
  },
  {
    label: 'Evaluate Enterprise Seat Segment',
    cmd: 'flagsmith evaluate exp_pricing_packaging_engine --identity usr_enterprise_eu_42 --trait plan_tier=enterprise --trait seat_count=40',
  },
  {
    label: 'Hydrate Frontend SDK (--js)',
    cmd: 'flagsmith eval --identity usr_growth_na_804 --trait plan_tier=growth --js',
  },
  {
    label: 'CI Assertion (--test)',
    cmd: 'flagsmith evaluate guardrail_kill_switch_protection --identity ci_runner_01 --test',
  },
  {
    label: 'Environment Document JSON',
    cmd: 'flagsmith environment document',
  },
];

export const App: React.FC<AppProps> = ({ initialTab = 'WAR_ROOM', onHome }) => {
  const [snapshot, setSnapshot] = useState<FlagrSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<'WAR_ROOM' | 'STOREFRONT' | 'CLI_TERMINAL'>(initialTab);
  const [selectedExpFeature, setSelectedExpFeature] = useState<string>('exp_checkout_architecture');
  const [selectedMetricId, setSelectedMetricId] = useState<string>('m_checkout_completed');
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [bannerAlert, setBannerAlert] = useState<{
    type: 'SUCCESS' | 'ERROR' | 'WARNING';
    text: string;
  } | null>(null);
  const [cliInput, setCliInput] = useState<string>('flagsmith flag list');
  const [cliHistory, setCliHistory] = useState<CLIExecutionResult[]>([]);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (res.ok) {
        const data = (await res.json()) as FlagrSnapshot;
        setSnapshot(data);
      }
    } catch {
      // ignore initial fetch race
    }
  }, []);

  useEffect(() => {
    fetchState();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg && msg.data) {
            setSnapshot(msg.data as FlagrSnapshot);
          }
        } catch {
          // ignore parse error
        }
      };
    } catch {
      setWsConnected(false);
    }
    return () => {
      if (ws) ws.close();
    };
  }, [fetchState]);

  // Keep selectedMetricId synced when switching experiment
  useEffect(() => {
    if (!snapshot) return;
    const exp = snapshot.experiments.find((e) => e.feature_name === selectedExpFeature);
    if (exp && !exp.metrics.some((m) => m.id === selectedMetricId)) {
      setSelectedMetricId(exp.metrics[0]?.id || '');
    }
  }, [selectedExpFeature, snapshot, selectedMetricId]);

  const handleSimulateCohort = async (count = 180) => {
    setLoadingAction('cohort');
    try {
      const res = await fetch('/api/simulate/cohort', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count }),
      });
      const json = await res.json();
      if (json.state) setSnapshot(json.state);
      const newCrs = json.newly_created_crs?.length || 0;
      setBannerAlert({
        type: 'SUCCESS',
        text: `Processed +${count} Flagsmith visitor sessions (${json.simulation?.exposuresRecorded || 0} exposures, ${json.simulation?.eventsTracked || 0} trackEvent calls). ${
          newCrs > 0
            ? `@flagr-autopilot drafted ${newCrs} Change Request(s) awaiting human sign-off!`
            : 'Bayesian posteriors updated in real time.'
        }`,
      });
    } finally {
      setLoadingAction(null);
    }
  };

  const handleInjectGuardrailBreach = async () => {
    setLoadingAction('chaos');
    try {
      const res = await fetch('/api/simulate/chaos-guardrail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessions: 45 }),
      });
      const json = await res.json();
      if (json.state) setSnapshot(json.state);
      setSelectedExpFeature('exp_ai_concierge_strategy');
      setSelectedMetricId('m_response_latency_mean');
      setBannerAlert({
        type: 'WARNING',
        text: `Guardrail SLA Breach Injected on exp_ai_concierge_strategy ("variant_b_aggressive_upsell" mean latency > 850ms). @flagr-sentinel automatically executed a Flagsmith 0% Kill-Switch to isolate production traffic!`,
      });
    } finally {
      setLoadingAction(null);
    }
  };

  const handleApproveCR = async (
    crId: string,
    reviewerHandle: string,
    reviewerType: 'AI_AGENT' | 'HUMAN_OPERATOR'
  ) => {
    setLoadingAction(crId + reviewerHandle);
    try {
      const res = await fetch('/api/governance/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          change_request_id: crId,
          reviewer_handle: reviewerHandle,
          reviewer_type: reviewerType,
        }),
      });
      const json = await res.json();
      if (json.state) setSnapshot(json.state);
      if (!res.ok || json.code === 'REJECTED_AGENT_SELF_APPROVAL') {
        setBannerAlert({
          type: 'ERROR',
          text: json.message || 'Blocked by Deterministic Human Governance Gate.',
        });
      } else {
        setBannerAlert({
          type: 'SUCCESS',
          text: json.message,
        });
      }
    } finally {
      setLoadingAction(null);
    }
  };

  const handleReset = async () => {
    setLoadingAction('reset');
    try {
      const res = await fetch('/api/reset', { method: 'POST' });
      const json = await res.json();
      if (json.state) setSnapshot(json.state);
      setBannerAlert({
        type: 'SUCCESS',
        text: 'Environment reset to baseline with 105 initial Flagsmith cohort sessions.',
      });
    } finally {
      setLoadingAction(null);
    }
  };

  const handleRunCLI = async (cmdToRun?: string) => {
    const command = cmdToRun || cliInput;
    setCliInput(command);
    setLoadingAction('cli');
    try {
      const res = await fetch('/api/cli/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command }),
      });
      const json = await res.json();
      if (json.result) {
        setCliHistory((prev) => [json.result, ...prev.slice(0, 14)]);
      }
      if (json.state) setSnapshot(json.state);
    } finally {
      setLoadingAction(null);
    }
  };

  const handleTrackStorefrontEvent = async (
    eventName: string,
    identityId: string,
    traits: Record<string, string | number | boolean>,
    value: number,
    featureName: string
  ) => {
    const res = await fetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_name: eventName,
        identity_id: identityId,
        traits,
        value,
        feature_name: featureName,
      }),
    });
    const json = await res.json();
    if (json.state) setSnapshot(json.state);
  };

  const handleEvaluateStorefrontIdentity = async (
    identityId: string,
    traits: Record<string, string | number | boolean>
  ): Promise<FlagsmithEvaluatedFlag[]> => {
    const res = await fetch('/api/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identity_id: identityId,
        traits,
        record_exposure: true,
      }),
    });
    const json = await res.json();
    fetchState();
    return (json.flags as FlagsmithEvaluatedFlag[]) || [];
  };

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#07090E] text-slate-200 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm font-mono text-indigo-400">
          <Activity className="w-5 h-5 animate-spin" />
          Booting Flagr Flagsmith Experimentation Engine...
        </div>
      </div>
    );
  }

  const currentExp =
    snapshot.experiments.find((e) => e.feature_name === selectedExpFeature) ||
    snapshot.experiments[0];
  const currentReport =
    snapshot.bayesian_reports.find((r) => r.feature_name === currentExp.feature_name) ||
    snapshot.bayesian_reports[0];
  const currentMetric =
    currentExp.metrics.find((m) => m.id === selectedMetricId) || currentExp.metrics[0];
  const currentVariantStats = currentReport.metric_reports[currentMetric.id] || [];

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100 flex flex-col">
      {/* Top Command Header */}
      <header className="border-b border-slate-800/90 bg-[#0A0E17]/95 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {onHome && (
              <button
                onClick={onHome}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-mono transition"
              >
                &larr; Landing
              </button>
            )}
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-emerald-500 flex items-center justify-center shadow-lg shadow-indigo-600/20">
              <Flag className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-white">
                  FLAGR
                </h1>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  Toggle Wars: Flagsmith Experimentation
                </span>
                <span
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono ${
                    wsConnected
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {wsConnected ? 'EDGE + WAREHOUSE LIVE' : 'LOCAL SYNC'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Autonomous Head-to-Head Multivariate Product &amp; AI Experimentation Arena &bull; Bayesian Traffic Autopilot &bull; CLI v2 Skill
              </p>
            </div>
          </div>

          {/* Live Counters & Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="hidden sm:flex items-center gap-3 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-1.5 text-xs font-mono">
              <div>
                <span className="text-slate-500">Exposures:</span>{' '}
                <span className="text-white font-bold">{snapshot.totals.exposures}</span>
              </div>
              <span className="text-slate-700">|</span>
              <div>
                <span className="text-slate-500">trackEvent():</span>{' '}
                <span className="text-emerald-400 font-bold">{snapshot.totals.tracked_events}</span>
              </div>
            </div>

            <button
              onClick={() => handleSimulateCohort(180)}
              disabled={loadingAction !== null}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-indigo-600/20 transition disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              +180 Cohort Visitors
            </button>

            <button
              onClick={handleInjectGuardrailBreach}
              disabled={loadingAction !== null}
              className="px-3.5 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Inject Variant B SLA Breach (Kill-Switch)
            </button>

            <button
              onClick={handleReset}
              disabled={loadingAction !== null}
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 transition"
              title="Reset to Baseline"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 flex items-center gap-2 border-t border-slate-800/60 pt-2 pb-2">
          <button
            onClick={() => setActiveTab('WAR_ROOM')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition ${
              activeTab === 'WAR_ROOM'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            1. Bayesian Experimentation War Room &amp; Governance Gate
          </button>

          <button
            onClick={() => setActiveTab('STOREFRONT')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition ${
              activeTab === 'STOREFRONT'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Store className="w-4 h-4" />
            2. Live Storefront &amp; Variant Playground (&ldquo;Test Something Real&rdquo;)
          </button>

          <button
            onClick={() => {
              setActiveTab('CLI_TERMINAL');
              if (cliHistory.length === 0) {
                handleRunCLI('flagsmith flag list');
              }
            }}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition ${
              activeTab === 'CLI_TERMINAL'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Terminal className="w-4 h-4" />
            3. Flagsmith CLI v2 Skill &amp; Environment Document Inspector
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-7xl w-full mx-auto px-4 py-5 flex-1 space-y-6">
        {bannerAlert && (
          <div
            className={`flex items-center justify-between px-4 py-3 rounded-xl border text-xs font-medium ${
              bannerAlert.type === 'ERROR'
                ? 'bg-rose-950/70 border-rose-500/50 text-rose-200'
                : bannerAlert.type === 'WARNING'
                ? 'bg-amber-950/70 border-amber-500/50 text-amber-200'
                : 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {bannerAlert.type === 'ERROR' ? (
                <AlertOctagon className="w-4 h-4 text-rose-400 shrink-0" />
              ) : bannerAlert.type === 'WARNING' ? (
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{bannerAlert.text}</span>
            </div>
            <button
              onClick={() => setBannerAlert(null)}
              className="text-xs underline opacity-80 hover:opacity-100 ml-4"
            >
              Close
            </button>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 1: BAYESIAN EXPERIMENTATION WAR ROOM */}
        {/* ================================================================= */}
        {activeTab === 'WAR_ROOM' && (
          <div className="space-y-6">
            {/* 3 Experiment Selector Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {snapshot.bayesian_reports.map((rep) => {
                const isSelected = rep.feature_name === selectedExpFeature;
                const primaryStats = rep.metric_reports[rep.primary_metric_id] || [];
                const topArm = [...primaryStats].sort(
                  (a, b) => b.chance_to_beat_control_pct - a.chance_to_beat_control_pct
                )[0];

                return (
                  <button
                    key={rep.experiment_id}
                    onClick={() => setSelectedExpFeature(rep.feature_name)}
                    className={`text-left p-4 rounded-2xl border transition-all ${
                      isSelected
                        ? 'bg-[#101729] border-indigo-500 shadow-lg shadow-indigo-500/10'
                        : 'bg-[#0B0F19] border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-mono font-bold text-indigo-400">
                        {rep.feature_name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                          rep.status === 'PROMOTED_WINNER'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : rep.recommended_action === 'READY_FOR_PROMOTION_CR'
                            ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {rep.status === 'PROMOTED_WINNER'
                          ? '100% PROMOTED'
                          : rep.recommended_action === 'READY_FOR_PROMOTION_CR'
                          ? 'WINNER >= 95% (CR READY)'
                          : 'RUNNING A/B/n'}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-white line-clamp-1">{rep.title}</h3>
                    <div className="mt-3 flex items-center justify-between text-xs text-slate-400 font-mono">
                      <span>Exposures: {rep.total_exposures}</span>
                      {topArm && (
                        <span className="text-emerald-400 font-semibold">
                          {topArm.variant_key}: {topArm.chance_to_beat_control_pct}% win
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Experiment Deep Dive + Governance Column */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left 8 Columns: Bayesian Posterior & Variant Metric Matrix */}
              <div className="lg:col-span-8 space-y-5">
                <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-indigo-400 font-semibold">
                          Flagsmith Multivariate Feature: {currentExp.feature_name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                            currentReport.srm_detected
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          }`}
                        >
                          SRM Chi-Square p={currentReport.srm_p_value} (
                          {currentReport.srm_detected ? 'MISMATCH' : 'HEALTHY BALANCED'})
                        </span>
                      </div>
                      <h2 className="text-base font-bold text-white mt-1">{currentExp.title}</h2>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                        <strong className="text-slate-300">Hypothesis:</strong>{' '}
                        {currentExp.hypothesis}
                      </p>
                    </div>
                  </div>

                  {/* Metric Selector Pills (OCCURRENCE, MEAN, SUM, COUNT, GUARDRAIL) */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
                    <span className="text-[11px] font-mono text-slate-400 mr-1">
                      Flagsmith Metrics:
                    </span>
                    {currentExp.metrics.map((m) => {
                      const active = m.id === currentMetric.id;
                      return (
                        <button
                          key={m.id}
                          onClick={() => setSelectedMetricId(m.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition ${
                            active
                              ? 'bg-indigo-600/25 border-indigo-500 text-white'
                              : 'bg-slate-900/90 border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span>{m.label}</span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                              m.role === 'GUARDRAIL'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-800 text-indigo-300'
                            }`}
                          >
                            {m.aggregation}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Live SVG Bayesian Posterior Density Chart */}
                  <PosteriorChart
                    stats={currentVariantStats}
                    unit={currentMetric.unit}
                    controlKey={currentExp.control_variant_key}
                    direction={currentMetric.direction}
                  />

                  {/* Head-to-Head Variant Bayesian Table */}
                  <div className="overflow-x-auto border border-slate-800/90 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-950/90 text-slate-400 font-mono text-[11px] border-b border-slate-800">
                          <th className="py-2.5 px-3">Multivariate Arm</th>
                          <th className="py-2.5 px-2.5">Traffic Split</th>
                          <th className="py-2.5 px-2.5">Exposures</th>
                          <th className="py-2.5 px-2.5">
                            Observed ({currentMetric.aggregation})
                          </th>
                          <th className="py-2.5 px-2.5">95% Credible Interval</th>
                          <th className="py-2.5 px-2.5">Expected Lift</th>
                          <th className="py-2.5 px-3">Chance to Beat Control</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {currentVariantStats.map((st) => {
                          const isControl = st.variant_key === currentExp.control_variant_key;
                          const isWinner =
                            !isControl &&
                            st.chance_to_beat_control_pct >= currentExp.win_probability_threshold;
                          const isZeroedKillSwitch = st.allocated_weight_pct === 0;

                          return (
                            <tr
                              key={st.variant_key}
                              className={`${
                                isWinner
                                  ? 'bg-emerald-950/20'
                                  : st.guardrail_breached
                                  ? 'bg-rose-950/25'
                                  : 'bg-[#0B0F17]'
                              }`}
                            >
                              <td className="py-3 px-3">
                                <div className="font-semibold text-white flex items-center gap-1.5">
                                  <span>{st.variant_key}</span>
                                  {isControl && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300">
                                      CONTROL
                                    </span>
                                  )}
                                  {isWinner && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                      BAYESIAN WINNER
                                    </span>
                                  )}
                                  {isZeroedKillSwitch && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-rose-500/20 text-rose-300 border border-rose-500/30">
                                      0% ISOLATED
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400">{st.variant_label}</div>
                              </td>
                              <td className="py-3 px-2.5 font-mono font-bold text-indigo-300">
                                {st.allocated_weight_pct}%
                              </td>
                              <td className="py-3 px-2.5 font-mono text-slate-200">
                                {st.exposures}
                              </td>
                              <td className="py-3 px-2.5 font-mono font-bold text-white">
                                {currentMetric.unit === '$'
                                  ? `$${st.observed_rate_or_mean}`
                                  : `${st.observed_rate_or_mean}${currentMetric.unit}`}
                              </td>
                              <td className="py-3 px-2.5 font-mono text-slate-300">
                                [{st.credible_interval_95[0]}, {st.credible_interval_95[1]}]
                              </td>
                              <td className="py-3 px-2.5 font-mono">
                                {isControl ? (
                                  <span className="text-slate-500">Baseline</span>
                                ) : (
                                  <span
                                    className={
                                      st.expected_lift_pct >= 0
                                        ? 'text-emerald-400 font-semibold'
                                        : 'text-rose-400 font-semibold'
                                    }
                                  >
                                    {st.expected_lift_pct >= 0 ? '+' : ''}
                                    {st.expected_lift_pct}%
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3">
                                {isControl ? (
                                  <span className="text-xs font-mono text-slate-500">50.0% (Ref)</span>
                                ) : (
                                  <div className="space-y-1">
                                    <div className="flex items-center justify-between font-mono text-xs">
                                      <span
                                        className={`font-bold ${
                                          st.chance_to_beat_control_pct >= 95
                                            ? 'text-emerald-400'
                                            : st.chance_to_beat_control_pct >= 80
                                            ? 'text-indigo-300'
                                            : 'text-slate-300'
                                        }`}
                                      >
                                        {st.chance_to_beat_control_pct}%
                                      </span>
                                      <span className="text-[10px] text-slate-400">
                                        loss={st.expected_loss}
                                      </span>
                                    </div>
                                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          st.chance_to_beat_control_pct >= 95
                                            ? 'bg-emerald-500'
                                            : 'bg-indigo-500'
                                        }`}
                                        style={{
                                          width: `${Math.min(100, Math.max(4, st.chance_to_beat_control_pct))}%`,
                                        }}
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

                  {/* Segment Cohort Breakdown */}
                  <div className="pt-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-indigo-400" />
                      Flagsmith Trait Segment Cohort Performance ({currentExp.metrics[0]?.label})
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {currentReport.segment_cohorts.map((seg) => (
                        <div
                          key={`${seg.trait_key}:${seg.trait_value}`}
                          className="bg-slate-950/80 border border-slate-800/90 rounded-xl p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
                            <span>
                              {seg.trait_key}={seg.trait_value}
                            </span>
                            <span>n={seg.total_exposures}</span>
                          </div>
                          <div className="text-xs font-semibold text-indigo-300 mt-1 truncate">
                            Leader: {seg.leading_variant_key}
                          </div>
                          <div className="flex items-center justify-between mt-1 font-mono text-[11px]">
                            <span className="text-white font-bold">{seg.leading_variant_rate}%</span>
                            <span className="text-emerald-400">
                              +{seg.relative_lift_pct}% vs Ctrl
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right 4 Columns: AI Autopilot & Deterministic Human Change-Request Gate */}
              <div className="lg:col-span-4 space-y-5">
                <div className="bg-[#0B0F19] border border-indigo-500/30 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                        TRACK 02 + TRACK 04 GOVERNANCE
                      </span>
                      <h3 className="text-sm font-bold text-white mt-1.5 flex items-center gap-1.5">
                        <Lock className="w-4 h-4 text-indigo-400" />
                        Flagsmith Change Requests &amp; Human Gate
                      </h3>
                    </div>
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">
                    <code className="text-indigo-300">@flagr-sentinel</code> autonomously zeroes out variants that breach SLA guardrails, while{' '}
                    <code className="text-indigo-300">@flagr-autopilot</code> drafts{' '}
                    <strong className="text-slate-200">100% Rollout Change Requests</strong> when Bayesian win probability &ge; 95%. AI agents are deterministically blocked from self-approving production promotions.
                  </p>

                  {snapshot.change_requests.length === 0 ? (
                    <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 text-center space-y-2">
                      <Sparkles className="w-5 h-5 text-indigo-400 mx-auto" />
                      <div className="text-xs font-semibold text-slate-200">
                        Gathering Statistical Power...
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Click <strong>+180 Cohort Visitors</strong> in the top bar to drive active experiments past the 95% Bayesian win threshold and trigger Change Request generation.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                      {snapshot.change_requests.map((cr) => (
                        <div
                          key={cr.id}
                          className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${
                            cr.status === 'APPROVED_AND_APPLIED'
                              ? 'bg-emerald-950/20 border-emerald-500/40'
                              : cr.status === 'AUTO_EXECUTED_GUARDRAIL'
                              ? 'bg-amber-950/25 border-amber-500/40'
                              : 'bg-slate-950/90 border-indigo-500/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-indigo-300">
                              {cr.id} &bull; {cr.feature_name}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                                cr.status === 'APPROVED_AND_APPLIED'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : cr.status === 'AUTO_EXECUTED_GUARDRAIL'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-indigo-500/20 text-indigo-300'
                              }`}
                            >
                              {cr.status}
                            </span>
                          </div>

                          <div className="font-semibold text-white">{cr.title}</div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            {cr.justification}
                          </p>

                          <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2 font-mono text-[10px] text-slate-300 overflow-x-auto">
                            $ {cr.cli_command}
                          </div>

                          {cr.status === 'PENDING_HUMAN_APPROVAL' && (
                            <div className="pt-1 grid grid-cols-1 gap-2">
                              <button
                                onClick={() =>
                                  handleApproveCR(cr.id, '@flagr-autopilot', 'AI_AGENT')
                                }
                                disabled={loadingAction !== null}
                                className="w-full py-2 px-3 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 border border-rose-500/40 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition"
                              >
                                <Bot className="w-3.5 h-3.5 text-rose-400" />
                                Test Rogue AI Self-Approval (@flagr-autopilot)
                              </button>
                              <button
                                onClick={() =>
                                  handleApproveCR(cr.id, '@operator-maya', 'HUMAN_OPERATOR')
                                }
                                disabled={loadingAction !== null}
                                className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center justify-center gap-1.5 shadow transition"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                Approve as @operator-maya (100% Production Rollout)
                              </button>
                            </div>
                          )}

                          {cr.reviewed_by && (
                            <div className="text-[11px] font-mono text-emerald-300 pt-1">
                              Signed off by: {cr.reviewed_by}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Live Flagsmith Audit Trail */}
                <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-indigo-400" />
                    Immutable Flagsmith Governance Audit Trail
                  </h4>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {snapshot.audit_log.length === 0 ? (
                      <div className="text-xs text-slate-500 font-mono">
                        No flag mutations recorded yet.
                      </div>
                    ) : (
                      snapshot.audit_log.map((aud) => (
                        <div
                          key={aud.id}
                          className="bg-slate-950/80 border border-slate-800/80 rounded-lg p-2.5 text-[11px] space-y-1"
                        >
                          <div className="flex items-center justify-between font-mono">
                            <span
                              className={`font-bold ${
                                aud.action === 'REJECTED_AGENT_SELF_APPROVAL'
                                  ? 'text-rose-400'
                                  : 'text-indigo-300'
                              }`}
                            >
                              {aud.action}
                            </span>
                            <span className="text-slate-500">{aud.actor}</span>
                          </div>
                          <div className="text-slate-300">{aud.details}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: LIVE STOREFRONT & VARIANT PLAYGROUND */}
        {/* ================================================================= */}
        {activeTab === 'STOREFRONT' && (
          <StorefrontArena
            reports={snapshot.bayesian_reports}
            onTrackEvent={handleTrackStorefrontEvent}
            onEvaluateIdentity={handleEvaluateStorefrontIdentity}
          />
        )}

        {/* ================================================================= */}
        {/* TAB 3: FLAGSMITH CLI V2 & ENVIRONMENT DOCUMENT TERMINAL */}
        {/* ================================================================= */}
        {activeTab === 'CLI_TERMINAL' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      TRACK 04: FLAGSMITH AGENT SKILLS &amp; CLI V2
                    </span>
                    <h2 className="text-base font-bold text-white mt-1 flex items-center gap-2">
                      <Terminal className="w-4 h-4 text-indigo-400" />
                      Interactive Flagsmith CLI v2 Runner
                    </h2>
                  </div>
                </div>

                {/* Preset CLI Command Buttons */}
                <div className="flex flex-wrap gap-2">
                  {CLI_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      onClick={() => handleRunCLI(preset.cmd)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-indigo-950/70 text-slate-300 hover:text-indigo-200 border border-slate-800 hover:border-indigo-500/40 text-xs font-mono transition"
                    >
                      $ {preset.label}
                    </button>
                  ))}
                </div>

                {/* Command Input Box */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRunCLI();
                  }}
                  className="flex gap-2"
                >
                  <div className="flex-1 flex items-center bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 font-mono text-xs">
                    <span className="text-emerald-400 mr-2">$</span>
                    <input
                      type="text"
                      value={cliInput}
                      onChange={(e) => setCliInput(e.target.value)}
                      className="w-full bg-transparent text-white focus:outline-none"
                      placeholder="flagsmith evaluate exp_checkout_architecture --identity usr_123 --trait plan_tier=enterprise"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition"
                  >
                    Execute CLI
                  </button>
                </form>

                {/* Terminal Output Log */}
                <div className="bg-[#05070B] border border-slate-800 rounded-xl p-4 font-mono text-xs space-y-4 max-h-[480px] overflow-y-auto">
                  {cliHistory.length === 0 ? (
                    <div className="text-slate-500">
                      Click any preset command above or press Execute CLI...
                    </div>
                  ) : (
                    cliHistory.map((item, idx) => (
                      <div
                        key={idx}
                        className="border-b border-slate-800/80 pb-3 last:border-b-0 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-emerald-400 font-bold">$ {item.command}</span>
                          <span className="text-slate-500">
                            exit={item.exit_code} &bull; {item.duration_ms}ms
                          </span>
                        </div>
                        {item.stdout && (
                          <pre className="text-slate-200 whitespace-pre-wrap overflow-x-auto text-[11px] leading-relaxed">
                            {item.stdout}
                          </pre>
                        )}
                        {item.stderr && (
                          <pre className="text-rose-400 whitespace-pre-wrap text-[11px]">
                            {item.stderr}
                          </pre>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Right 5 Columns: Agent Skill Spec & Live trackEvent Stream */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-mono text-indigo-400 font-semibold">
                  <Code2 className="w-4 h-4" />
                  skills/flagsmith-experiment-ops/SKILL.md
                </div>
                <h3 className="text-sm font-bold text-white">
                  Token-Efficient Flagsmith CLI v2 Agent Skill
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Packaged in this repository for Claude Code, Antigravity, and Cursor agents. Uses local environment document evaluation (<code className="text-indigo-300">flagsmith environment document</code>), zero-network identity hashing (<code className="text-indigo-300">flagsmith evaluate --identity --trait</code>), CI assertions (<code className="text-indigo-300">--test</code>), and mandatory Human Change Request gates.
                </p>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] text-slate-300 space-y-1">
                  <div className="text-indigo-400"># CLI via npm script:</div>
                  <div>$ npm run flagsmith:cli -- flag list</div>
                  <div>$ npm run flagsmith:cli -- evaluate exp_checkout_architecture --identity usr_ent_42 --trait plan_tier=enterprise</div>
                  <div>$ npm run flagsmith:cli -- environment document</div>
                </div>
              </div>

              <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  Live Flagsmith SDK trackEvent() Telemetry Stream
                </h3>
                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1 font-mono text-[11px]">
                  {snapshot.recent_tracked_events.slice(0, 18).map((ev) => (
                    <div
                      key={ev.id}
                      className="bg-slate-950/90 border border-slate-800/80 rounded-lg px-3 py-2 flex items-center justify-between"
                    >
                      <div className="truncate">
                        <span className="text-emerald-400 font-bold">{ev.event_name}</span>{' '}
                        <span className="text-slate-400">({ev.variant_key})</span>
                        <div className="text-[10px] text-slate-500">
                          id={ev.identity_id} &bull; {ev.feature_name}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-bold ml-2 shrink-0">
                        val={ev.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default App;
