import React, { useEffect, useState } from 'react';
import {
  Flag,
  ArrowRight,
  BarChart3,
  ShieldAlert,
  Terminal,
  Lock,
  CheckCircle2,
  Sparkles,
  Store,
  Activity,
  Sliders,
  Bot,
  Layers,
} from 'lucide-react';
import { ExperimentBayesianReport, FlagsmithChangeRequest } from '../src/flagsmith/types';

interface LandingProps {
  onLaunchWarRoom: (initialTab?: 'WAR_ROOM' | 'STOREFRONT' | 'CLI_TERMINAL') => void;
}

interface LiveLandingState {
  bayesian_reports: ExperimentBayesianReport[];
  change_requests: FlagsmithChangeRequest[];
  totals: {
    exposures: number;
    tracked_events: number;
    change_requests: number;
  };
  upstream_status?: {
    mode: string;
    api_url: string;
    environment_key_masked: string;
    synced_flags_count: number;
  };
}

export const Landing: React.FC<LandingProps> = ({ onLaunchWarRoom }) => {
  const [live, setLive] = useState<LiveLandingState | null>(null);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const res = await fetch('/api/state');
        if (res.ok && mounted) {
          const data = (await res.json()) as LiveLandingState;
          setLive(data);
        }
      } catch {
        // ignore offline race
      }
    };
    load();
    const timer = setInterval(load, 3000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#06080D] text-slate-100 flex flex-col">
      {/* Top Navbar */}
      <header className="border-b border-slate-800/80 bg-[#080B12]/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-emerald-500 flex items-center justify-center shadow-lg shadow-indigo-600/20">
              <Flag className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-tight text-white text-base">
                  FLAGR
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  WeMakeDevs &times; Flagsmith &bull; Toggle Wars
                </span>
              </div>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs text-slate-400 font-medium">
            <a href="#live-proof" className="hover:text-white transition">
              Live Experiments
            </a>
            <a href="#architecture" className="hover:text-white transition">
              How It Works
            </a>
            <a href="#cli-skill" className="hover:text-white transition">
              CLI v2 Agent Skill
            </a>
            <a href="#governance" className="hover:text-white transition">
              Human Safety Gate
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => onLaunchWarRoom('STOREFRONT')}
              className="hidden sm:flex px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-semibold items-center gap-1.5 transition"
            >
              <Store className="w-3.5 h-3.5 text-indigo-400" />
              Live Storefront
            </button>
            <button
              onClick={() => onLaunchWarRoom('WAR_ROOM')}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-indigo-600/25 transition"
            >
              Open War Room (/app)
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-800/80 py-14 md:py-20">
        <div className="max-w-7xl mx-auto px-4 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-950/80 border border-indigo-500/40 text-indigo-300 text-xs font-mono">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Track 01 ($2,000) + Track 02 (AI Agents) + Track 03 (OSS) + Track 04 (CLI v2 Skill)
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
              Put product &amp; AI variants head-to-head with{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-indigo-300 to-emerald-400">
                Flagsmith Experimentation
              </span>
              .
            </h1>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
              <strong>Flagr</strong> runs <strong>3 live multivariate A/B/n experiments</strong> across a real SaaS Checkout, Usage-Anchored Pricing Engine, and AI Architecture Concierge. It streams real{' '}
              <code className="text-indigo-300 font-mono">flagsmith.trackEvent()</code> telemetry into a <strong>Bayesian Monte Carlo Posterior Engine</strong>, autonomously triggers <strong>Flagsmith 0% Kill-Switches</strong> when SLA guardrails breach, and enforces a <strong>Deterministic Human Change-Request Gate</strong> before promoting winners to 100% traffic.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={() => onLaunchWarRoom('WAR_ROOM')}
                className="px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold flex items-center gap-2 shadow-xl shadow-indigo-600/25 transition"
              >
                <BarChart3 className="w-4 h-4" />
                Enter Bayesian Experimentation War Room
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => onLaunchWarRoom('STOREFRONT')}
                className="px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 text-sm font-semibold flex items-center gap-2 transition"
              >
                <Store className="w-4 h-4 text-emerald-400" />
                Test the 3 Flagged Product Surfaces Live
              </button>

              <button
                onClick={() => onLaunchWarRoom('CLI_TERMINAL')}
                className="px-4 py-3 rounded-xl bg-slate-950 hover:bg-slate-900 text-slate-300 border border-slate-800 text-xs font-mono flex items-center gap-2 transition"
              >
                <Terminal className="w-4 h-4 text-indigo-400" />
                Run Flagsmith CLI v2
              </button>
            </div>

            {/* Live Engine Telemetry Ribbon */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4">
              <div className="bg-[#0B101C] border border-slate-800/90 rounded-xl p-3">
                <div className="text-[11px] font-mono text-slate-400">Live Exposures</div>
                <div className="text-xl font-extrabold font-mono text-white mt-0.5">
                  {live?.totals.exposures ?? 315}
                </div>
              </div>
              <div className="bg-[#0B101C] border border-slate-800/90 rounded-xl p-3">
                <div className="text-[11px] font-mono text-slate-400">trackEvent() Calls</div>
                <div className="text-xl font-extrabold font-mono text-emerald-400 mt-0.5">
                  {live?.totals.tracked_events ?? 560}
                </div>
              </div>
              <div className="bg-[#0B101C] border border-slate-800/90 rounded-xl p-3">
                <div className="text-[11px] font-mono text-slate-400">Multivariate Arms</div>
                <div className="text-xl font-extrabold font-mono text-indigo-400 mt-0.5">
                  8 Variants
                </div>
              </div>
              <div className="bg-[#0B101C] border border-slate-800/90 rounded-xl p-3">
                <div className="text-[11px] font-mono text-slate-400">Metric Types</div>
                <div className="text-xs font-bold font-mono text-slate-200 mt-1.5">
                  OCC &bull; MEAN &bull; SUM &bull; CNT
                </div>
              </div>
            </div>
          </div>

          {/* Right 5 Columns: Live Telemetry Card from Running Server */}
          <div className="lg:col-span-5">
            <div className="bg-[#0B0F19] border border-indigo-500/35 rounded-2xl p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-mono font-bold text-white">
                    LIVE FLAGSMITH EXPERIMENT TELEMETRY
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {live?.upstream_status?.environment_key_masked || 'ser.flagr_prod...wars'}
                </span>
              </div>

              <div className="space-y-3">
                {(live?.bayesian_reports || []).map((rep) => {
                  const primaryStats = rep.metric_reports[rep.primary_metric_id] || [];
                  const leader = [...primaryStats].sort(
                    (a, b) => b.chance_to_beat_control_pct - a.chance_to_beat_control_pct
                  )[0];

                  return (
                    <div
                      key={rep.experiment_id}
                      className="bg-slate-950/90 border border-slate-800/90 rounded-xl p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono font-bold text-indigo-400">
                          {rep.feature_name}
                        </span>
                        <span className="text-[10px] font-mono text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded">
                          SRM p={rep.srm_p_value}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-white">{rep.title}</div>
                      {leader && (
                        <div className="flex items-center justify-between text-[11px] font-mono pt-1 text-slate-300">
                          <span>Leader: {leader.variant_key}</span>
                          <span className="text-emerald-400 font-bold">
                            {leader.chance_to_beat_control_pct}% Win Prob ({leader.expected_lift_pct >= 0 ? '+' : ''}
                            {leader.expected_lift_pct}% Lift)
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                onClick={() => onLaunchWarRoom('WAR_ROOM')}
                className="w-full py-2.5 px-4 rounded-xl bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 border border-indigo-500/40 text-xs font-mono font-semibold flex items-center justify-center gap-2 transition"
              >
                Inspect Live Posterior Curves &amp; Trigger Chaos Tests
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: How It Works (4 Pillars) */}
      <section id="architecture" className="py-14 border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 space-y-8">
          <div>
            <span className="text-xs font-mono uppercase tracking-wider text-indigo-400 font-semibold">
              End-to-End Architecture
            </span>
            <h2 className="text-2xl font-extrabold text-white mt-1">
              Why Removing Flagsmith Breaks Every Layer of Flagr
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
            <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 space-y-2.5">
              <Sliders className="w-5 h-5 text-indigo-400" />
              <h3 className="text-sm font-bold text-white">
                1. Deterministic SHA-256 Buckets &amp; Segments
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Evaluates Flagsmith Segment Overrides (<code className="text-indigo-300">enterprise_high_seat_segment</code>, <code className="text-indigo-300">vip_fast_track_checkout_segment</code>) before hashing <code className="text-indigo-300">(feature_id, identity_id)</code> into reproducible <code className="text-indigo-300">0..100%</code> multivariate allocations.
              </p>
            </div>

            <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 space-y-2.5">
              <Layers className="w-5 h-5 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">
                2. All 4 Flagsmith Metric Aggregations
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Real <code className="text-emerald-300">flagsmith.trackEvent()</code> ingestion across <strong>OCCURRENCE</strong> (conversion rate), <strong>MEAN</strong> (AOV &amp; latency ms), <strong>SUM</strong> (gross revenue), and <strong>COUNT</strong> (interaction depth).
              </p>
            </div>

            <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 space-y-2.5">
              <Sparkles className="w-5 h-5 text-amber-400" />
              <h3 className="text-sm font-bold text-white">
                3. Conjugate Bayesian &amp; SRM Chi-Square Engine
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Seeded deterministic Monte Carlo sampler (4,500 draws/arm) computes exact <strong>Chance to Beat Control</strong>, <strong>95% Credible Intervals</strong>, <strong>Expected Loss</strong>, and <strong>Pearson &chi;&sup2; SRM</strong> diagnostics.
              </p>
            </div>

            <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 space-y-2.5">
              <Lock className="w-5 h-5 text-rose-400" />
              <h3 className="text-sm font-bold text-white">
                4. Sentinel Kill-Switch &amp; Human CR Gate
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                <code className="text-indigo-300">@flagr-sentinel</code> autonomously zeroes out variants breaching latency/error SLAs, while <code className="text-indigo-300">@flagr-autopilot</code> drafts 100% Rollout CRs that block AI self-approval (<code className="text-rose-300">REJECTED_AGENT_SELF_APPROVAL</code>).
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: CLI v2 Skill & Human Safety Gate */}
      <section id="cli-skill" className="py-14">
        <div className="max-w-7xl mx-auto px-4 grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs font-mono text-emerald-400 font-semibold">
              <Terminal className="w-4 h-4" />
              TRACK 04: FLAGSMITH CLI V2 AGENT SKILL
            </div>
            <h3 className="text-lg font-bold text-white">
              Token-Efficient CLI v2 Skill Packaged in Repository
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Located at <code className="text-indigo-300">skills/flagsmith-experiment-ops/SKILL.md</code>. Teaches Claude Code, Antigravity, and Cursor agents how to evaluate identities, verify segment overrides, hydrate frontend bundles (<code className="text-indigo-300">--js</code>), and run CI assertions (<code className="text-indigo-300">--test</code>).
            </p>
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 font-mono text-[11px] text-slate-300 space-y-1.5">
              <div className="text-emerald-400">$ npm run flagsmith:cli -- flag list</div>
              <div className="text-emerald-400">
                $ npm run flagsmith:cli -- evaluate exp_checkout_architecture --identity usr_vip_fast_919 --trait vip_fast_track=true
              </div>
              <div className="text-emerald-400">
                $ npm run flagsmith:cli -- eval --identity usr_growth_na_804 --js
              </div>
              <div className="text-emerald-400">
                $ npm run flagsmith:cli -- evaluate guardrail_kill_switch_protection --test
              </div>
            </div>
          </div>

          <div
            id="governance"
            className="bg-[#0B0F19] border border-indigo-500/30 rounded-2xl p-6 space-y-4 flex flex-col justify-between"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-mono text-indigo-400 font-semibold">
                <ShieldAlert className="w-4 h-4" />
                TRACK 02: DETERMINISTIC HUMAN GOVERNANCE GATE
              </div>
              <h3 className="text-lg font-bold text-white">
                Asymmetric Safety: Autonomous Defense, Human-Gated Rollout
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Why shouldn&apos;t an AI agent have unrestricted write permissions to production feature flags? In Flagr, agents can <strong>defensively</strong> zero out a regressing variant during an incident, but <strong>offensively</strong> promoting a winning variant to 100% production traffic requires a verified human operator (<code className="text-emerald-300">@operator-maya</code>).
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="bg-rose-950/30 border border-rose-500/30 rounded-xl p-3 text-xs">
                  <div className="font-mono font-bold text-rose-300 flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5" />
                    @flagr-autopilot (AI)
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1">
                    Self-approval of <code className="text-rose-300">CR-2041</code> blocked with{' '}
                    <code className="text-rose-300">HTTP 403 REJECTED_AGENT_SELF_APPROVAL</code>.
                  </div>
                </div>
                <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-3 text-xs">
                  <div className="font-mono font-bold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    @operator-maya (Human)
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1">
                    Verified human sign-off applies <code className="text-emerald-300">100%</code> weight promotion via Flagsmith CLI v2.
                  </div>
                </div>
              </div>
            </div>

            <button
              onClick={() => onLaunchWarRoom('WAR_ROOM')}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg transition"
            >
              Launch Interactive War Room &amp; Test Rogue AI Block
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
