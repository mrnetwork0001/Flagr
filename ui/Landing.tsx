import React, { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  ExperimentBayesianReport,
  FlagsmithChangeRequest,
  FlagsmithConnectionStatus,
  FlagsmithEnvironmentDocument,
  FlagsmithExperimentDefinition,
  OfficialExperimentResults,
} from '../src/flagsmith/types';
import {
  Button,
  Hollow,
  Lamp,
  Line,
  ReadGauge,
  ReadLegend,
  Signal,
  Solid,
  Tag,
  Terminal,
  ThemeToggle,
  Wordmark,
  clock,
} from './kit';
import { Burger, Drawer } from './shell';
import { ByteBars, ExperimentStatus, RefreshTimeline, TrackDiagram } from './diagrams';
import { SignalBoard } from './SignalBoard';

type ConsoleTab = 'WAR_ROOM' | 'STOREFRONT' | 'CLI_TERMINAL';

interface LandingProps {
  onLaunchWarRoom: (initialTab?: ConsoleTab) => void;
}

interface LiveState {
  flagsmith: FlagsmithConnectionStatus;
  environment_document: FlagsmithEnvironmentDocument;
  experiments: FlagsmithExperimentDefinition[];
  bayesian_reports: ExperimentBayesianReport[];
  official_results: Record<string, OfficialExperimentResults | null>;
  change_requests: FlagsmithChangeRequest[];
  totals: { exposures: number; tracked_events: number; change_requests: number };
  agents?: {
    mode: 'model' | 'rules';
    model: string | null;
    recent: Array<{
      role: 'sentinel' | 'autopilot';
      decision: string | null;
      rationale: string;
      model: string;
      latency_ms: number;
      decided_at: string;
      error: string | null;
    }>;
  };
}

/** How each model decision reads on the lamp scale: stopping is red, holding back amber. */
const VERDICT_TONE: Record<string, Signal> = { stop: 'stop', wait: 'hold', watch: 'hold', draft: 'go' };

const STATUS_COPY: Record<ExperimentStatus, { text: string; signal: Signal }> = {
  RUNNING: { text: 'Running', signal: 'go' },
  PROMOTED_WINNER: { text: 'Ended, winner at 100%', signal: 'go' },
  GUARDRAIL_HALTED: { text: 'Ended on control', signal: 'stop' },
  PAUSED: { text: 'Paused', signal: 'hold' },
  NOT_STARTED: { text: 'Not started', signal: 'off' },
};

/** Best challenger on the primary metric, with both reads of its chance to beat control. */
function leaderOf(live: LiveState, exp: FlagsmithExperimentDefinition) {
  const report = live.bayesian_reports.find((r) => r.feature_name === exp.feature_name);
  if (!report) return null;
  const stats = (report.metric_reports[report.primary_metric_id] || []).filter(
    (s) => s.variant_key !== exp.control_variant_key
  );
  const best = [...stats].sort((a, b) => b.chance_to_beat_control_pct - a.chance_to_beat_control_pct)[0];
  if (!best) return null;
  const official =
    live.official_results[exp.feature_name]?.metrics[report.primary_metric_id]?.find(
      (row) => row.variant_key === best.variant_key
    )?.chance_to_win_pct ?? null;
  return {
    report,
    variantKey: best.variant_key,
    live: report.total_exposures > 0 ? best.chance_to_beat_control_pct : null,
    official,
    asOf: live.official_results[exp.feature_name]?.as_of ?? null,
  };
}

const Section: React.FC<{
  id: string;
  label: string;
  title: React.ReactNode;
  lede?: React.ReactNode;
  children: React.ReactNode;
}> = ({ id, label, title, lede, children }) => (
  <section id={id} className="border-t border-rule">
    <div className="mx-auto grid max-w-landing gap-y-6 px-4 py-16 sm:px-4 lg:grid-cols-12 lg:gap-x-10 lg:py-24">
      <div className="lg:col-span-2">
        <div className="label lg:sticky lg:top-24">{label}</div>
      </div>
      <div className="min-w-0 lg:col-span-10">
        <h2 className="display-tight max-w-[24ch] text-3xl lg:text-4xl">{title}</h2>
        {lede && <p className="mt-5 max-w-prose text-lg text-ink-2">{lede}</p>}
        <div className="mt-10 lg:mt-12">{children}</div>
      </div>
    </div>
  </section>
);

/** Who performs a step. The tags are literal: they say which system does the work. */
const Actor: React.FC<{ who: 'flagsmith' | 'flagr' | 'human' | 'app' }> = ({ who }) => {
  if (who === 'flagsmith')
    return (
      <Tag>
        <Solid className="!h-1.5 !w-1.5" /> Flagsmith
      </Tag>
    );
  if (who === 'flagr')
    return (
      <Tag>
        <Hollow className="!h-1.5 !w-1.5 !border" /> Flagr
      </Tag>
    );
  if (who === 'human') return <Tag tone="accent">Human</Tag>;
  return <Tag tone="off">Your app</Tag>;
};

const Step: React.FC<{
  n: string;
  title: string;
  who: React.ComponentProps<typeof Actor>['who'];
  signal?: Signal;
  last?: boolean;
  children: React.ReactNode;
}> = ({ n, title, who, signal, last, children }) => (
  <li className="relative grid grid-cols-[2.75rem_1fr] gap-x-4 pb-9 last:pb-0">
    {!last && <span className="absolute bottom-0 left-[1.3125rem] top-9 w-px bg-rule" aria-hidden="true" />}
    <span
      className={`num relative z-10 flex h-[2.75rem] w-[2.75rem] items-center justify-center rounded-full border bg-paper text-sm ${
        signal === 'stop'
          ? 'border-stop text-stop'
          : signal === 'hold'
          ? 'border-hold text-hold'
          : signal === 'go'
          ? 'border-go text-go'
          : 'border-ink text-ink'
      }`}
    >
      {n}
    </span>
    <div className="pt-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="display-tight text-xl">{title}</h3>
        <Actor who={who} />
      </div>
      <div className="mt-2 max-w-prose text-ink-2">{children}</div>
    </div>
  </li>
);

const C: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <code className="rounded-sm bg-sunken px-1 py-px text-[0.86em] text-ink">{children}</code>
);

export const Landing: React.FC<LandingProps> = ({ onLaunchWarRoom }) => {
  const [live, setLive] = useState<LiveState | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [menu, setMenu] = useState(false);
  const [boardIndex, setBoardIndex] = useState(0);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const res = await fetch('/api/state');
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as LiveState;
        if (mounted) {
          setLive(data);
          setUnreachable(false);
        }
      } catch {
        if (mounted) setUnreachable(true);
      }
    };
    load();
    const timer = setInterval(load, 4000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const fs = live?.flagsmith;
  const headline = live?.experiments[boardIndex] ?? live?.experiments[0];
  const lastVerdict = live?.agents?.recent[0];
  const headlineState = headline
    ? live?.environment_document.feature_states.find((f) => f.feature.name === headline.feature_name)
    : undefined;
  const headlineLeader = live && headline ? leaderOf(live, headline) : null;
  const headlineReport = headlineLeader?.report;
  const headlineCr = live?.change_requests.find(
    (cr) => headline && cr.feature_name === headline.feature_name && cr.action_type === 'PROMOTE_WINNING_VARIANT'
  );

  // The three things a rollout needs, read from the live state of the headline experiment.
  const keys: Array<{ name: string; signal: Signal; state: string }> = [
    {
      name: 'Live read finds a winner',
      signal: headlineLeader?.live != null && headlineLeader.live >= 95 ? 'go' : 'off',
      state:
        headlineLeader?.live != null
          ? `${headlineLeader.live}% for ${headlineLeader.variantKey}`
          : 'no traffic yet',
    },
    {
      name: 'Flagsmith agrees',
      signal:
        headlineLeader?.official != null && headlineLeader.official >= 95
          ? 'go'
          : headlineLeader?.official != null
          ? 'hold'
          : 'off',
      state:
        headlineLeader?.official != null
          ? `${headlineLeader.official}% as of ${clock(headlineLeader.asOf)}`
          : 'not computed yet',
    },
    {
      name: 'A human signs',
      signal: headlineCr?.status === 'APPROVED_AND_APPLIED' ? 'go' : headlineCr ? 'hold' : 'off',
      state:
        headlineCr?.status === 'APPROVED_AND_APPLIED'
          ? `${headlineCr.reviewed_by} at ${clock(headlineCr.reviewed_at)}`
          : headlineCr
          ? `${headlineCr.id} is waiting`
          : 'nothing drafted',
    },
  ];

  return (
    <div className="min-h-screen bg-paper">
      {/* Navigation */}
      <header className="sticky top-0 z-30 border-b border-rule bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-landing items-center justify-between gap-6 px-4 sm:px-4">
          <a href="/" aria-label="Flagr home">
            <Wordmark />
          </a>
          <div className="flex items-center gap-5">
            <nav className="hidden items-center gap-6 text-sm text-ink-2 lg:flex" aria-label="Sections">
              <a href="#problem" className="hover:text-ink">Problem</a>
              <a href="#mechanism" className="hover:text-ink">How it works</a>
              <a href="#reads" className="hover:text-ink">Two reads</a>
              <a href="#gate" className="hover:text-ink">The gate</a>
              <a href="#skill" className="hover:text-ink">Agent Skill</a>
              <a href="#run" className="hover:text-ink">Run it</a>
            </nav>
            <ThemeToggle />
            <span className="lg:hidden">
              <Burger open={menu} onClick={() => setMenu((m) => !m)} controls="landing-menu" />
            </span>
          </div>
        </div>
      </header>
      <Drawer id="landing-menu" open={menu} onClose={() => setMenu(false)} title="Menu">
        <nav className="flex flex-col py-2" aria-label="Sections">
          {[
            ['#problem', 'Problem'],
            ['#mechanism', 'How it works'],
            ['#reads', 'Two reads'],
            ['#gate', 'The gate'],
            ['#live', 'Running now'],
            ['#skill', 'Agent Skill'],
            ['#run', 'Run it'],
          ].map(([href, label]) => (
            <a key={href} href={href} tabIndex={menu ? 0 : -1} onClick={() => setMenu(false)} className="flex min-h-[52px] items-center border-b border-rule px-5 text-base active:bg-ink/5">
              {label}
            </a>
          ))}
        </nav>
        <div className="mt-auto space-y-2 p-4">
          <Button variant="accent" size="lg" block tabIndex={menu ? 0 : -1} onClick={() => onLaunchWarRoom('WAR_ROOM')}>
            Open the console
          </Button>
          <Button variant="outline" size="lg" block tabIndex={menu ? 0 : -1} onClick={() => onLaunchWarRoom('STOREFRONT')}>
            Visit the storefront
          </Button>
        </div>
      </Drawer>

      {/* Hero */}
      <section className="hero-field relative overflow-hidden border-b border-rule">
        <div className="relative mx-auto max-w-landing px-4 pb-10 pt-10 sm:px-4 lg:pt-12">
          <p className="label flex min-w-0 items-start gap-2.5 [&>span]:mt-0.5">
            <Lamp signal={fs?.connected ? 'go' : unreachable ? 'stop' : 'off'} pulse={fs?.connected} />
            {fs?.connected
              ? `Live \u00b7 Flagsmith ${fs.flagsmith_version ?? ''} \u00b7 ${fs.project.name} / ${fs.environment_name}`
              : unreachable
              ? 'Flagr server not reachable'
              : 'Connecting to Flagsmith\u2026'}
          </p>

          <h1 className="hero-type mt-5">
            <span className="hollow-type block">An agent can stop</span>
            <span className="hollow-type block">your experiment.</span>
            <span className="block text-accent">Only a human</span>
            <span className="block text-accent">can ship it.</span>
          </h1>

          <div className="mt-9 grid gap-x-12 gap-y-10 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-4">
              <p className="text-lg leading-relaxed text-ink-2">
                Flagsmith assigns the variants, records the exposures and computes the results. Flagr
                watches between Flagsmith&rsquo;s five-minute refreshes with two model-driven agents:
                one may end an experiment on control, the other may only draft a rollout. Shipping
                takes Flagsmith&rsquo;s own scorecard and a human.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Button variant="accent" size="lg" onClick={() => onLaunchWarRoom('WAR_ROOM')}>
                  Open the console
                </Button>
                <Button variant="outline" size="lg" onClick={() => onLaunchWarRoom('STOREFRONT')}>
                  Visit the flagged storefront
                </Button>
              </div>
              <p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
                <span className="inline-flex items-center gap-1.5">
                  <Hollow className="text-ink" /> hollow: an estimate, an agent
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Solid className="text-accent" /> solid: the record, a person
                </span>
              </p>
            </div>

            {/* The signal board: one experiment, drawn from this instance */}
            <div className="min-w-0 lg:col-span-8">
              <div className="border border-ink/80 bg-surface/80 backdrop-blur-sm">
                <div className="flex items-stretch border-b border-ink/80" role="tablist" aria-label="Experiment on the board">
                  {(live?.experiments ?? []).map((exp, i) => (
                    <button
                      key={exp.id}
                      type="button"
                      role="tab"
                      aria-selected={i === boardIndex}
                      onClick={() => setBoardIndex(i)}
                      className={`flex min-w-0 flex-1 items-center gap-2 border-r border-rule px-3 py-2.5 text-left font-mono text-2xs last:border-r-0 ${
                        i === boardIndex ? 'bg-paper text-ink' : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      <Lamp signal={STATUS_COPY[exp.status].signal} />
                      <span className="truncate">{exp.feature_name.replace(/^exp_/, '')}</span>
                    </button>
                  ))}
                  {!live && <span className="label px-4 py-2.5">Signal board</span>}
                </div>

                {live && headline && headlineState ? (
                  <>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 pt-3.5">
                      <div className="min-w-0 text-sm font-medium">{headline.title}</div>
                      <div className="font-mono text-2xs text-ink-3">
                        Flagsmith experiment #{headline.flagsmith_experiment_id ?? '?'} &middot;{' '}
                        {headlineReport?.total_exposures ?? 0} identities &middot; {STATUS_COPY[headline.status].text.toLowerCase()}
                      </div>
                    </div>
                    <div className="scroll-thin overflow-x-auto">
                    <SignalBoard
                      className="min-w-[640px] px-2 pb-2 pt-1"
                      state={headline.status}
                      keys={keys.map((k) => k.signal === 'go')}
                      arms={headlineState.multivariate_feature_state_values.map((arm) => {
                        const stat = headlineReport?.metric_reports[headlineReport.primary_metric_id]?.find(
                          (s) => s.variant_key === arm.key
                        );
                        const isControl = arm.key === headline.control_variant_key;
                        return {
                          key: arm.key,
                          isControl,
                          weight: arm.default_percentage_allocation,
                          chance: isControl || !stat || !stat.exposures ? null : stat.chance_to_beat_control_pct,
                        };
                      })}
                    />
                    </div>
                    <ul className="grid border-t border-rule sm:grid-cols-3">
                      {keys.map((key, k) => (
                        <li key={key.name} className="flex items-start gap-2.5 border-b border-rule px-4 py-3 last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0">
                          <Lamp signal={key.signal} className="mt-1" />
                          <span className="min-w-0">
                            <span className="block text-xs font-medium">
                              Key {k + 1}: {key.name}
                            </span>
                            <span className="num block truncate text-2xs text-ink-3">{key.state}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <div className="px-4 py-16 text-sm text-ink-2">
                    {unreachable
                      ? 'The board draws a running experiment from Flagsmith. Start Flagr with npm run dev to see it.'
                      : 'Reading the experiments from Flagsmith\u2026'}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Status board */}
          <dl className="mt-10 grid grid-cols-2 border border-rule bg-surface/70 backdrop-blur-sm sm:grid-cols-3 lg:grid-cols-6">
            {[
              { k: 'Exposures sent', v: live ? live.totals.exposures.toLocaleString() : '\u2014', u: 'this round' },
              { k: 'Events sent', v: live ? live.totals.tracked_events.toLocaleString() : '\u2014', u: 'through the SDK' },
              { k: 'In Flagsmith', v: fs?.warehouse?.total_events_received?.toLocaleString() ?? '\u2014', u: 'events in the warehouse' },
              { k: 'Model decisions', v: live?.agents ? String(live.agents.recent.length) : '\u2014', u: live?.agents?.model ?? 'no model configured' },
              { k: 'Awaiting a human', v: live ? String(live.change_requests.filter((c) => c.status === 'PENDING_HUMAN_APPROVAL').length) : '\u2014', u: 'drafted rollouts' },
              { k: 'Sentinel', v: fs ? (fs.sentinel_armed ? 'Armed' : 'Disarmed') : '\u2014', u: 'flagr_sentinel_armed' },
            ].map((cell) => (
              <div key={cell.k} className="border-b border-r border-rule px-4 py-4 lg:border-b-0 lg:last:border-r-0">
                <dt className="label whitespace-nowrap">{cell.k}</dt>
                <dd className="num mt-2 text-2xl leading-none text-ink">{cell.v}</dd>
                <dd className="mt-1.5 truncate font-mono text-2xs text-ink-3">{cell.u}</dd>
              </div>
            ))}
          </dl>

          {/* The latest thing a model decided, in its own words */}
          <div className="border-x border-b border-rule bg-surface/70 px-4 py-3.5 backdrop-blur-sm">
            {lastVerdict ? (
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                <span className="label !text-ink">Latest decision</span>
                <span className="font-mono text-xs">@flagr-{lastVerdict.role}</span>
                <Tag tone={VERDICT_TONE[lastVerdict.decision ?? ''] ?? 'off'}>{lastVerdict.decision ?? 'no answer'}</Tag>
                <span className="min-w-0 flex-1 basis-80 text-ink-2">
                  &ldquo;{lastVerdict.rationale || lastVerdict.error}&rdquo;
                </span>
                <span className="font-mono text-2xs text-ink-3">
                  {lastVerdict.model}, {(lastVerdict.latency_ms / 1000).toFixed(1)} s, {clock(lastVerdict.decided_at)}
                </span>
              </p>
            ) : (
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-ink-2">
                <span className="label !text-ink">Latest decision</span>
                {live?.agents?.mode === 'model'
                  ? `No model decision yet this session. Send visitors in the console and ${live.agents.model} will weigh the evidence here.`
                  : 'The agents act on fixed rules until a model is configured.'}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Problem */}
      <Section
        id="problem"
        label="Problem"
        title="Flagsmith runs the experiment. Two things sit just outside it."
        lede="Experimentation gives you assignment, exposure tracking and Bayesian results. It leaves two questions to whoever operates it, and both get sharper once a coding agent is the one operating."
      >
        <div className="grid gap-x-12 gap-y-12 lg:grid-cols-2">
          <div>
            <h3 className="display-tight text-xl">The gap between refreshes</h3>
            <p className="mt-3 max-w-prose text-ink-2">
              Flagsmith recomputes an experiment&rsquo;s results on request, at most once every five
              minutes. A variant that starts timing out just after a refresh keeps serving a third of
              your users until the next one, and only if someone asks for it.
            </p>
            <RefreshTimeline className="mt-8" />
          </div>
          <div>
            <h3 className="display-tight text-xl">Who is allowed to act</h3>
            <p className="mt-3 max-w-prose text-ink-2">
              The Flagsmith CLI makes every part of an experiment scriptable, so an agent can drive
              it. Pulling a broken variant is a job you want done in seconds. Shipping a variant to
              every user on an agent&rsquo;s own reading of the numbers is a different kind of
              decision.
            </p>
            <div className="mt-8 border-l-2 border-ink pl-5">
              <p className="text-lg">
                Flagsmith draws the same line. Its MCP server lets an agent read and create
                experiments, but not start, pause or complete one.
              </p>
              <p className="mt-2 text-sm text-ink-3">
                Flagr applies that rule to the CLI, where nothing enforces it for you.
              </p>
            </div>
          </div>
        </div>
      </Section>

      {/* Mechanism */}
      <Section
        id="mechanism"
        label="How it works"
        title="One line of traffic in. Two ways out, with different keys."
        lede="Every step below is real code in this repository. The tag beside each one says which system does the work."
      >
        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <ol>
            <Step n="1" title="Your app asks for the flag" who="app">
              The storefront calls <C>getExperimentFlag()</C> from the official Node SDK with the
              visitor&rsquo;s identity and traits.
            </Step>
            <Step n="2" title="Flagsmith assigns the arm" who="flagsmith">
              Flagsmith picks the arm from the experiment&rsquo;s split, returns that arm&rsquo;s
              configuration as the flag value, and records the exposure. The storefront renders
              whatever comes back.
            </Step>
            <Step n="3" title="Conversions go to Flagsmith" who="flagsmith">
              Purchases, upgrades, response latency and errors are sent with <C>trackEvent()</C> and
              measured by ten Flagsmith metrics across all four aggregations. Guardrails are attached
              as &ldquo;should not increase&rdquo;.
            </Step>
            <Step n="4" title="Flagr keeps a live read" who="flagr">
              Flagr keeps a ledger of what it sent and re-reads it on every request: a Beta-Binomial
              posterior per arm, expected loss, and a sample-ratio check against the rollout split.
            </Step>
            <Step n="5a" title="A guardrail breaks: stop" who="flagr" signal="stop">
              The sentinel ends the Flagsmith experiment on control through the CLI. It needs no
              approval, because control is the known-good state. A crossed limit always stops; close
              to the limit, a model weighs the evidence and may stop early. It has no code path that
              selects a variant.
            </Step>
            <Step n="5b" title="A variant looks like a winner: draft" who="flagr" signal="hold">
              A model is shown every metric for every arm and decides whether the evidence is enough.
              If it is, the autopilot writes a change request holding the exact CLI command and the
              model&rsquo;s reasoning, then spends Flagsmith&rsquo;s refresh to check its own
              estimate. Nothing in Flagsmith changes.
            </Step>
            <Step n="6" title="A human applies it" who="human" signal="go" last>
              With the operator token, a non-agent identity and Flagsmith&rsquo;s agreement, Flagr runs
              the command. Flagsmith ends the experiment and serves the winner to everyone.
            </Step>
          </ol>

          <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <Terminal title="storefront, steps 1 to 3 (Node SDK)">
              <Line kind="note">{'// Flagsmith picks the arm and records the exposure'}</Line>
              <Line>{'const flag = await flagsmith.getExperimentFlag('}</Line>
              <Line>{"  'exp_checkout_architecture', userId, traits);"}</Line>
              <Line>{'const config = JSON.parse(flag.value);'}</Line>
              <Line>&nbsp;</Line>
              <Line kind="note">{'// the conversion, joined to the exposure by identity'}</Line>
              <Line>{"flagsmith.trackEvent('checkout_completed',"}</Line>
              <Line>{'  { identifier: userId, value: 1 });'}</Line>
            </Terminal>
            <Terminal title="step 5a, the sentinel (Flagsmith CLI)">
              <Line kind="cmd">{`echo '{"rollout_decision":"control"}' \\`}</Line>
              <Line>{'  | flagsmith api api/v1/environments/$ENV/\\'}</Line>
              <Line>{'      experiments/$ID/complete/ --input -'}</Line>
            </Terminal>
            <Terminal title="step 6, after a human approves">
              <Line kind="cmd">{`echo '{"rollout_decision":"variant",`}</Line>
              <Line>{`        "rollout_variant":12}' \\`}</Line>
              <Line>{'  | flagsmith api api/v1/environments/$ENV/\\'}</Line>
              <Line>{'      experiments/$ID/complete/ --input -'}</Line>
            </Terminal>
          </div>
        </div>
      </Section>

      {/* Two reads */}
      <Section
        id="reads"
        label="Two reads"
        title="The live read is pencil. Flagsmith is ink."
        lede="Flagr sends every exposure and event to Flagsmith and keeps a ledger of what it sent. That gives two views of the same data. They are drawn differently everywhere in the interface, and only one of them can confirm a rollout."
      >
        <div className="grid gap-x-12 gap-y-12 lg:grid-cols-2">
          <div>
            <div className="flex items-end justify-between gap-4 border-b border-ink pb-2">
              <h3 className="display-tight text-xl">Chance to beat control, right now</h3>
              <span className="label">95% to ship</span>
            </div>
            {live ? (
              <ul className="divide-y divide-rule">
                {live.experiments.map((exp) => {
                  const lead = leaderOf(live, exp);
                  return (
                    <li key={exp.feature_name} className="py-4">
                      <div className="flex items-baseline justify-between gap-4">
                        <span className="min-w-0 truncate font-mono text-sm">{lead?.variantKey ?? exp.feature_name}</span>
                        <span className="num shrink-0 text-xs text-ink-2">
                          <Solid className="mr-1 !h-2 !w-2 align-middle text-ink" />
                          {lead?.official != null ? `${lead.official}%` : 'not computed'}
                          <Hollow className="ml-3 mr-1 !h-2 !w-2 align-middle text-ink" />
                          {lead?.live != null ? `${lead.live}%` : 'no traffic'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-ink-3">{exp.feature_name}</div>
                      <ReadGauge className="mt-2" live={lead?.live ?? null} official={lead?.official ?? null} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-6 text-sm text-ink-2">Start Flagr to see both reads for each experiment.</p>
            )}
            <ReadLegend className="mt-3" />
            <p className="mt-6 max-w-prose text-sm text-ink-2">
              A recorded example of why it matters. At about 60 identities per arm the live read gave
              the checkout drawer a 98.7% chance to beat control and Flagsmith gave 93.7%. The
              autopilot drafted a rollout and the gate stayed shut. After 180 more visitors Flagsmith
              gave 99.3% and the gate opened.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[30rem] text-left text-sm">
              <thead>
                <tr className="border-b border-ink align-bottom">
                  <th className="w-28 pb-2 font-normal" />
                  <th className="pb-2 pr-4 font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      <Solid className="text-ink" /> Flagsmith scorecard
                    </span>
                  </th>
                  <th className="pb-2 font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      <Hollow className="text-ink" /> Flagr live read
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule align-top">
                {[
                  ['Role', 'The record. Confirms or blocks a rollout.', 'An estimate. Can draft a rollout and trigger a stop.'],
                  ['Freshness', 'On request, at most every five minutes', 'Every request'],
                  [
                    'Method',
                    'Normal approximation on relative lift (delta method)',
                    'Beta-Binomial posterior, 4,500 Monte Carlo draws per arm',
                  ],
                  [
                    'Reports',
                    'Lift, 95% credible interval, chance to beat control',
                    'The same, plus expected loss and a posterior curve',
                  ],
                  [
                    'Sample ratio',
                    'Not reported for these experiments on 2.295.2',
                    'Chi-square against the rollout split; blocks a draft on mismatch',
                  ],
                ].map(([row, a, b]) => (
                  <tr key={row}>
                    <th className="label py-3 pr-4 font-normal">{row}</th>
                    <td className="py-3 pr-4 text-ink">{a}</td>
                    <td className="py-3 text-ink-2">{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Section>

      {/* The gate */}
      <Section
        id="gate"
        label="The gate"
        title="Unequal powers, on purpose."
        lede="Moving traffic back to control is always safe, so an agent may do it alone. Moving everyone to a new variant is not, so it takes three things no agent in the system has."
      >
        <div className="grid gap-x-12 gap-y-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
          <div className="min-w-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-ink">
                    <th className="pb-2 font-medium">Who</th>
                    <th className="pb-2 text-center font-medium">End on control</th>
                    <th className="pb-2 text-center font-medium">Draft a rollout</th>
                    <th className="pb-2 text-center font-medium">Apply a rollout</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {[
                    { who: '@flagr-sentinel', what: 'Model-driven agent. Watches guardrails.', cells: [true, false, false] },
                    { who: '@flagr-autopilot', what: 'Model-driven agent. Watches for winners.', cells: [false, true, false] },
                    { who: 'Operator', what: 'Human, holding the token.', cells: [true, true, true] },
                  ].map((row) => (
                    <tr key={row.who}>
                      <td className="py-3.5 pr-4">
                        <div className="font-mono text-sm font-medium">{row.who}</div>
                        <div className="text-xs text-ink-3">{row.what}</div>
                      </td>
                      {row.cells.map((allowed, i) => (
                        <td key={i} className="py-3.5 text-center">
                          {allowed ? (
                            <span className="inline-flex items-center gap-2 text-go">
                              <Lamp signal="go" /> <span className="text-xs">may</span>
                            </span>
                          ) : (
                            <span className="text-ink-3" aria-label="may not">
                              &mdash;
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="display-tight mt-12 text-xl">The three keys</h3>
            <ol className="mt-4 grid gap-x-8 gap-y-6 sm:grid-cols-3">
              {[
                {
                  t: 'The operator token',
                  d: 'A secret printed on the Flagr server console. Calling yourself human is not enough.',
                },
                {
                  t: 'A non-agent identity',
                  d: 'Known agent handles are refused even when they present a valid token.',
                },
                {
                  t: 'Flagsmith\u2019s agreement',
                  d: 'Its own results must give the variant 95% or more, with no sample ratio mismatch.',
                },
              ].map((key, i) => (
                <li key={key.t} className="border-t border-ink pt-3">
                  <div className="num text-xs text-ink-3">Key {i + 1}</div>
                  <div className="mt-1 font-medium">{key.t}</div>
                  <p className="mt-1.5 text-sm text-ink-2">{key.d}</p>
                </li>
              ))}
            </ol>
          </div>

          <div>
            <Terminal title="POST /api/governance/approve: the four answers">
              <Line kind="note"># the agent approves its own change</Line>
              <Line kind="err">403 REJECTED_AGENT_SELF_APPROVAL</Line>
              <Line>&nbsp;</Line>
              <Line kind="note"># &ldquo;I am human&rdquo;, no token</Line>
              <Line kind="err">403 REJECTED_OPERATOR_TOKEN</Line>
              <Line>&nbsp;</Line>
              <Line kind="note"># operator token, but Flagsmith is below 95%</Line>
              <Line kind="err">403 REJECTED_AWAITING_FLAGSMITH_CONFIRMATION</Line>
              <Line>&nbsp;</Line>
              <Line kind="note"># operator token, Flagsmith at 95% or more</Line>
              <Line kind="ok">200 APPROVED_AND_APPLIED</Line>
              <Line>ran: flagsmith api &hellip;/complete/ --input -</Line>
              <Line>exit 0</Line>
            </Terminal>
            <p className="mt-4 text-sm text-ink-2">
              <span className="font-medium text-ink">What the gate is not.</span> The token is a
              shared secret on the machine that runs Flagr, not single sign-on. It stops anything
              that can only reach the API. It does not stop a process that can read that
              machine&rsquo;s files.
            </p>
          </div>
        </div>
      </Section>

      {/* Running now */}
      <Section
        id="live"
        label="Running now"
        title="Three experiments on one storefront."
        lede="The checkout shows a winner being found and signed off. The AI concierge is a real test of three prompts on a live model, with guardrails that can really be breached. The pricing page covers the remaining metric types."
      >
        {live ? (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-ink">
                    <th className="pb-2 font-medium">Flag</th>
                    <th className="pb-2 font-medium">State in Flagsmith</th>
                    <th className="pb-2 font-medium">Split</th>
                    <th className="pb-2 text-right font-medium">Exposed</th>
                    <th className="pb-2 pl-8 font-medium">Leading arm</th>
                    <th className="w-56 pb-2 font-medium">Chance to beat control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {live.experiments.map((exp) => {
                    const lead = leaderOf(live, exp);
                    const state = live.environment_document.feature_states.find(
                      (f) => f.feature.name === exp.feature_name
                    );
                    const status = STATUS_COPY[exp.status];
                    return (
                      <tr key={exp.feature_name}>
                        <td className="py-3.5 pr-4">
                          <div className="font-mono text-sm font-medium">{exp.feature_name}</div>
                          <div className="text-xs text-ink-3">
                            {exp.metrics.length} metrics, {exp.metrics.filter((m) => m.role === 'GUARDRAIL').length}{' '}
                            guardrails
                          </div>
                        </td>
                        <td className="py-3.5 pr-4">
                          <span className="inline-flex items-center gap-2">
                            <Lamp signal={status.signal} pulse={exp.status === 'RUNNING'} /> {status.text}
                          </span>
                          <div className="num text-xs text-ink-3">experiment #{exp.flagsmith_experiment_id ?? '?'}</div>
                        </td>
                        <td className="num py-3.5 pr-4">
                          {state?.multivariate_feature_state_values.map((v) => v.default_percentage_allocation).join(' / ')}
                        </td>
                        <td className="num py-3.5 text-right">{lead?.report.total_exposures ?? 0}</td>
                        <td className="py-3.5 pl-8 pr-4 font-mono text-sm">
                          {lead?.live != null ? lead.variantKey : '\u2014'}
                        </td>
                        <td className="py-3.5">
                          <ReadGauge live={lead?.live ?? null} official={lead?.official ?? null} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
              <ReadLegend />
              <Button variant="outline" onClick={() => onLaunchWarRoom('WAR_ROOM')}>
                Open these in the console
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-ink-2">Start Flagr to see the experiments as Flagsmith reports them.</p>
        )}
      </Section>

      {/* Agent Skill */}
      <Section
        id="skill"
        label="Agent Skill"
        title="A whole experiment in thirteen commands."
        lede="The same workflow is packaged as an Agent Skill for the Flagsmith CLI. It takes a coding agent from an idea to a running experiment and a human-approved rollout, and keeps Flagsmith's JSON out of the agent's context."
      >
        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
          <div>
            <ByteBars
              rows={[
                { label: 'The whole job, 13 commands', bytes: 659 },
                { label: 'One unfiltered environment document', bytes: 6602, tone: 'muted' },
              ]}
              unit="tokens"
            />
            <p className="mt-4 text-sm text-ink-2">
              Tokens as counted by the model that read them, on a recorded run against this
              instance. A helper script filters every call with the CLI&rsquo;s own <C>--jq</C>, so
              jq itself is not needed.
            </p>
            <ul className="mt-8 space-y-4 border-t border-rule pt-6 text-sm">
              <li>
                <span className="font-medium">Guarded.</span>{' '}
                <span className="text-ink-2">
                  <C>start</C> and <C>ship</C> exit with an error until a human&rsquo;s name is passed.
                </span>
              </li>
              <li>
                <span className="font-medium">Evidence-bound.</span>{' '}
                <span className="text-ink-2">
                  <C>ship</C> also refuses unless Flagsmith&rsquo;s results clear 95%.
                </span>
              </li>
              <li>
                <span className="font-medium">Stop is free.</span>{' '}
                <span className="text-ink-2">
                  <C>stop</C> only ever returns traffic to control, so it needs no approval.
                </span>
              </li>
            </ul>
            <p className="mt-6 font-mono text-xs text-ink-3">skills/flagsmith-experiment-ops/SKILL.md</p>
          </div>

          <Terminal title="recorded run, abridged">
            <Line kind="cmd">fsx.sh flag skill_demo_cta &quot;Start free trial&quot; bold=&hellip; calm=&hellip;</Line>
            <Line>flag skill_demo_cta #7 enabled=true variants: bold#9 calm#10</Line>
            <Line kind="cmd">fsx.sh experiment skill_demo_cta &hellip; bold=33,calm=33 m15:increase,m16:not_increase</Line>
            <Line>created experiment 6 on skill_demo_cta: control 34%, bold=33,calm=33. NOT started.</Line>
            <Line kind="cmd">fsx.sh start 6</Line>
            <Line kind="err">fsx: this changes what users are served. Ask a human, then pass --approved-by.</Line>
            <Line kind="cmd">fsx.sh start 6 --approved-by &quot;Maya&quot;</Line>
            <Line>experiment 6 is running on skill_demo_cta</Line>
            <Line kind="cmd">fsx.sh verify skill_demo_cta 30</Line>
            <Line>split over 30 identities: bold=13 calm=10 control=7</Line>
            <Line kind="note"># the application sends traffic</Line>
            <Line kind="cmd">fsx.sh results 6 --refresh</Line>
            <Line>m15: bold n=105 mean=0.514, calm n=110 mean=0.136, control n=85 mean=0.2</Line>
            <Line>{'  => bold lift 157.1% win 99.5%; calm lift -31.8% win 7.6%'}</Line>
            <Line kind="cmd">fsx.sh ship 6 calm --approved-by &quot;Maya&quot;</Line>
            <Line kind="err">fsx: not shipped: Flagsmith gives calm a 7.6% chance to beat control, below 95%</Line>
            <Line kind="cmd">fsx.sh ship 6 bold --approved-by &quot;Maya&quot;</Line>
            <Line kind="ok">experiment 6 completed: bold is served to 100%. Flagsmith win 99.5%.</Line>
          </Terminal>
        </div>
      </Section>

      {/* Division of labour */}
      <Section
        id="built-on"
        label="Built on Flagsmith"
        title="What Flagsmith does, and what Flagr adds."
        lede="Flagr has no offline mode. The server refuses to start without a Flagsmith instance, and nothing about assignment or results is computed locally in its place."
      >
        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
          <div>
            <div className="flex items-center gap-2 border-b border-ink pb-2 font-medium">
              <Solid className="text-ink" /> Flagsmith
            </div>
            <ul className="divide-y divide-rule text-sm">
              {[
                ['Multivariate flags', 'Three flags. Each arm\u2019s configuration is the flag value.'],
                ['Assignment and exposure', 'getExperimentFlag() from @flagsmith/nodejs.'],
                ['Conversion events', 'trackEvent() into the environment\u2019s experiment warehouse.'],
                ['Metrics', 'Ten, across occurrence, mean, sum and count.'],
                ['Experiment lifecycle', 'Created, started and completed through the CLI v2.'],
                ['Results', 'Lift, credible interval and chance to beat control.'],
                ['A plain flag', 'flagr_sentinel_armed arms or disarms the sentinel.'],
                ['A fault switch', 'flagr_concierge_fault really delays one arm while it is on.'],
              ].map(([k, v]) => (
                <li key={k} className="grid grid-cols-[11rem_1fr] gap-4 py-3">
                  <span className="font-medium">{k}</span>
                  <span className="text-ink-2">{v}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="flex items-center gap-2 border-b border-ink pb-2 font-medium">
              <Hollow className="text-ink" /> Flagr
            </div>
            <ul className="divide-y divide-rule text-sm">
              {[
                ['A live read', 'Between Flagsmith\u2019s refreshes, from the same events.'],
                ['Expected loss', 'What you risk by picking each arm.'],
                ['Sample-ratio check', 'Against the experiment\u2019s rollout split.'],
                ['Guardrail sentinel', 'A model inside a hard limit. Ends on control, nothing else.'],
                ['Rollout drafts', 'A model\u2019s decision and the exact CLI command, not run.'],
                ['A live AI concierge', 'One model, three prompts, latency measured per call.'],
                ['Approval gate', 'Token, non-agent approver, Flagsmith\u2019s agreement.'],
                ['Decision log', 'Every draft, refusal and change, with the command.'],
              ].map(([k, v]) => (
                <li key={k} className="grid grid-cols-[11rem_1fr] gap-4 py-3">
                  <span className="font-medium">{k}</span>
                  <span className="text-ink-2">{v}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      {/* Run it */}
      <Section
        id="run"
        label="Run it"
        title="Four commands, on open-source Flagsmith."
        lede="The bootstrap creates the admin account, project, warehouse, flags, metrics and experiments. It is safe to run again: it reuses what exists and restarts any experiment that has ended."
      >
        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <Terminal title="from the repository">
            <Line kind="cmd">npm install</Line>
            <Line kind="cmd">npm run flagsmith:up</Line>
            <Line kind="note">{'  # Flagsmith, Postgres and the task processor, in Docker'}</Line>
            <Line kind="cmd">npm run flagsmith:bootstrap</Line>
            <Line kind="note">{'  # project, warehouse, 4 flags, 10 metrics, 3 experiments'}</Line>
            <Line kind="cmd">npm run dev</Line>
            <Line kind="note">{'  # this page, on http://localhost:4020'}</Line>
          </Terminal>
          <dl className="divide-y divide-rule border-y border-rule text-sm">
            {[
              ['You need', 'Node.js 20+, Docker, the Flagsmith CLI v2'],
              [
                'Flagsmith',
                fs?.flagsmith_version
                  ? `${fs.flagsmith_version}, open source, self-hosted`
                  : '2.295.2, open source, self-hosted',
              ],
              ['Node SDK', `@flagsmith/nodejs ${fs?.sdk_version ?? '9.5.0'}`],
              ['CLI', `flagsmith v${fs?.cli_version ?? '2.0.0'}`],
              ['Tests', '52, of which 7 run against the live instance'],
            ].map(([k, v]) => (
              <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-4 py-3">
                <dt className="label pt-0.5">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Section>

      {/* Footer */}
      <footer className="border-t border-ink">
        <div className="mx-auto grid max-w-landing gap-x-10 gap-y-8 px-4 py-12 sm:px-4 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Wordmark />
            <p className="mt-3 max-w-xs text-sm text-ink-2">
              Built for Toggle Wars, the Flagsmith experimentation hackathon by WeMakeDevs. MIT
              licensed.
            </p>
            {fs?.dashboard_url && (
              <a
                href={fs.dashboard_url}
                target="_blank"
                rel="noreferrer"
                className="link mt-4 inline-flex items-center gap-1 text-sm"
              >
                Open the Flagsmith dashboard <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
          <div className="lg:col-span-8">
            <div className="label">What is simulated, and what is not</div>
            <ul className="mt-3 grid gap-x-10 gap-y-3 text-sm text-ink-2 sm:grid-cols-2">
              <li>
                <span className="text-ink">The visitors are simulated.</span> Whether they buy is
                drawn from fixed odds per arm. Their assignment, exposures, events and results are
                real Flagsmith data, and the concierge answers they get are real model calls.
              </li>
              <li>
                <span className="text-ink">The storefront is a demo shop.</span> No payment is taken.
                The concierge and both agents are live models and need a key; without one they are
                switched off, not faked.
              </li>
              <li>
                <span className="text-ink">The local stack is a playground.</span> It uses default
                secrets and stores events in Flagsmith&rsquo;s own Postgres.
              </li>
              <li>
                <span className="text-ink">Experimentation is in beta.</span> Details here are specific
                to the versions listed above.
              </li>
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
};
