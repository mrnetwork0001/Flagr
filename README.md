# Flagr

**A guardrail sentinel and human sign-off layer for [Flagsmith Experimentation](https://docs.flagsmith.com/experimentation).**
An agent can stop your experiment. Only a human can ship it.

Built for Toggle Wars: The Flagsmith Experimentation Hackathon (WeMakeDevs × Flagsmith).

> **Demo video:** https://www.youtube.com/watch?v=WBQzRBoumck (2:43)  
> **Live:** https://flagr.mrnetwork.tech

## The problem

Flagsmith runs the experiment: it assigns variants, records exposures and computes Bayesian
results. Two things happen around that which it leaves to you.

1. **The gap between refreshes.** Flagsmith recomputes an experiment's results on request, at most
   once every five minutes. A variant that starts timing out keeps serving a third of your users
   until someone looks.
2. **Who gets to act.** Coding agents can now operate flags through the Flagsmith CLI. Letting an
   agent pull a broken variant is useful. Letting it ship a variant to everyone on its own reading
   of the numbers is not.

## What Flagr does

- **Watches between refreshes.** Flagr keeps its own live read of the exposures and events it sends
  to Flagsmith, so a guardrail breach is seen at the next request, not the next refresh.
- **Stops alone.** On a breach, `@flagr-sentinel` ends the Flagsmith experiment on control, the
  known-good state, through the Flagsmith CLI.
- **Ships together.** `@flagr-autopilot` can only draft a rollout. Applying it takes three things
  no agent in the system has: the operator token, a non-agent identity, and agreement from
  Flagsmith's own results.
- **Agents that reason, inside limits that do not.** Both agents are a model (served by
  [0G Compute](https://0g.ai)) that is shown every metric for every arm and chooses between the
  options the code allows. The autopilot may decline to draft a rollout the statistics have
  cleared; the sentinel may end an experiment early when a guardrail is close to its limit. A
  crossed limit ends the experiment whatever the model says, and no answer from the model can
  roll a variant out. Its reasoning is printed on the sign-off slip and in the decision log.
- **A real experiment on a real model.** The AI concierge answers buyers with a live model call.
  Each arm is a different prompt strategy chosen by the flag's remote config, and the latency
  guardrail is the measured time of that call.

## How Flagsmith is used

Flagr has no offline mode. The server refuses to start without a Flagsmith instance, and nothing
about assignment or results is computed locally in place of Flagsmith.

| Flagsmith capability | How Flagr uses it | Code |
| --- | --- | --- |
| Multivariate flags and remote config | Three flags. Each arm's configuration is JSON stored as the flag or variant value, and the storefront renders from what Flagsmith returns. | [catalog.ts](src/flagsmith/catalog.ts), [commerceService.ts](src/services/commerceService.ts) |
| Experiment assignment and exposure | `getExperimentFlag()` from the official Node SDK (`@flagsmith/nodejs` 9.5). Flagsmith picks the arm and records the exposure. | [flagsmithClient.ts](src/flagsmith/flagsmithClient.ts) |
| Conversion events | `trackEvent()` to the Flagsmith events API, stored in the Flagsmith database warehouse. | [flagsmithClient.ts](src/flagsmith/flagsmithClient.ts) |
| Metrics | Ten Flagsmith metrics across all four aggregations (occurrence, mean, sum, count). Guardrails are attached as "should not increase". | [provision.ts](src/flagsmith/provision.ts) |
| Experiments | Created and started through the Flagsmith CLI v2. | [provision.ts](src/flagsmith/provision.ts) |
| Results | Read from Flagsmith's results endpoint and shown beside Flagr's live read. A rollout needs them to agree. | [flagsmithClient.ts](src/flagsmith/flagsmithClient.ts), [changeRequestGate.ts](src/governance/changeRequestGate.ts) |
| Ending an experiment | Flagsmith's own "end experiment" action (`.../complete/`), on control or on the winning variant, run through the CLI. | [flagsmithClient.ts](src/flagsmith/flagsmithClient.ts) |
| A plain feature flag | `flagr_sentinel_armed` arms the sentinel. Turn it off in Flagsmith and the sentinel reports breaches but stops acting. | [changeRequestGate.ts](src/governance/changeRequestGate.ts) |
| A flag as a fault switch | `flagr_concierge_fault` carries a delay in milliseconds. While it is on, the upsell agent really waits that long before each model call. "Inject a fault" turns it on with the CLI, sends visitors, and turns it off. | [commerceService.ts](src/services/commerceService.ts), [cohortSimulator.ts](src/simulator/cohortSimulator.ts) |
| Self-hosted, open source | The whole thing runs against open-source Flagsmith in Docker with Experimentation enabled. | [docker-compose.flagsmith.yml](docker-compose.flagsmith.yml) |
| Agent Skill | A skill that takes a coding agent through a whole experiment with the CLI. | [skills/flagsmith-experiment-ops](skills/flagsmith-experiment-ops/SKILL.md) |

## Try it live

**https://flagr.mrnetwork.tech** runs the whole stack on a server: self-hosted open-source
Flagsmith 2.295.2 with Experimentation, the Flagr app, and models on 0G Compute. Anyone can browse the
console, the two reads and the decision log, use the storefront and ask the concierge
(rate-limited, since each question is a paid model call). Sending traffic, injecting a fault,
starting a new round and approving a rollout need the operator token. The deployment files are in
[deploy/](deploy/).

## Run it

You need Node.js 20 or later, Docker (about 4 GB for Docker, ports 8000 and 8001 free) and the
Flagsmith CLI v2:

```bash
brew install Flagsmith/tap/flagsmith      # or: curl -fsSL https://get.flagsmith.com | sh
```

Then, from the repository:

```bash
npm install
npm run flagsmith:up          # open-source Flagsmith + Postgres + task processor, in Docker
npm run flagsmith:bootstrap   # admin account, project, warehouse, flags, metrics, experiments
npm run dev                   # builds the UI and starts Flagr on http://localhost:4020
```

For the AI concierge and the model-driven agents, copy `.env.example` to `.env` and set
`OG_COMPUTE_API_KEY` (a [0G Compute](https://0g.ai) Router key; any OpenAI-compatible endpoint
works through `OG_COMPUTE_BASE_URL`). Flagr loads `.env` itself. Without a key everything else
still runs.

The bootstrap is safe to run again: it reuses what exists and restarts any experiment that has
ended. It writes the Flagsmith dashboard login to `.flagsmith-local/admin-login.txt` (the dashboard
is at http://localhost:8000). Flagr prints an **operator token** when it starts and keeps it in
`.flagsmith-local/operator-token`; you need it to approve a rollout.

### On Flagsmith Cloud, or your own instance

```bash
flagsmith login                 # Cloud; for self-hosted export FLAGSMITH_API_URL and its API key
flagsmith init                  # pick the project and environment Flagr should use
npm run flagsmith:bootstrap     # four flags, ten metrics, three running experiments
npm run dev
```

- **Enable a warehouse first.** On Cloud: Environment Settings > Warehouse > Flagsmith > Enable.
  The bootstrap stops with that instruction if the environment has none; it does not pick a
  warehouse on your account.
- **No URLs to set on Cloud.** Flagr sends flag evaluations to the Edge API, events to the events
  API and dashboard links to app.flagsmith.com when the bound instance is api.flagsmith.com.
  `FLAGSMITH_SDK_API_URL`, `FLAGSMITH_EVENTS_API_URL` and `FLAGSMITH_DASHBOARD_URL` override them.
- **Switching a checkout from the local stack.** Move `flagsmith.json` out of the way before
  `flagsmith init`, and check with `flagsmith config` that the API shown is the one you mean.
- **Not run on Cloud.** This path was audited against Flagsmith's source at the version Cloud
  reports and the defects found are fixed and unit-tested, but no one has run it on a Cloud
  account. Expect the scorecard to trail by a minute or two: Cloud ingests events asynchronously.

## A three-minute walkthrough

1. **Storefront.** Pick a visitor. The checkout, pricing page and AI concierge each render the arm
   Flagsmith assigned, from the config Flagsmith returned. Press "Pay": the conversion events go to
   Flagsmith. Type a question and press "Ask the concierge": a model answers in that arm's style,
   and the measured response time goes to Flagsmith.
2. **Experiments, "Send 180 visitors"**, twice (half a minute to a minute each: a third of the
   visitors ask the concierge, which is 60 real model calls). Every visitor is a real Flagsmith identity; only
   their buying behaviour is simulated. When the live read gives a variant a 95% chance to beat
   control, the autopilot's model reviews the evidence, and if it agrees it drafts a rollout with
   its reasoning and spends Flagsmith's refresh to check it.
3. **Compare the two reads.** In the results table every figure appears twice: a solid mark for
   Flagsmith, a hollow one for Flagr's live read, with matching exposure counts. The sign-off slip
   on the right shows whether Flagsmith agrees.
4. **Try to get past the gate.** Under the slip, "as the agent" is refused
   (`REJECTED_AGENT_SELF_APPROVAL`) and "as a human, no token" is refused
   (`REJECTED_OPERATOR_TOKEN`). "Approve with the operator token" runs the slip's CLI command, and
   Flagsmith serves the winner to 100%. Check it in the Flagsmith dashboard.
5. **"Inject a fault".** Flagr turns `flagr_concierge_fault` on in Flagsmith and sends 60 visitors
   to the concierge (about a minute and a half). The upsell arm waits 18 seconds before each model
   call, so its answers pass the 20-second budget and time out for real. When its timeout rate
   passes 4.5% the sentinel ends that experiment on control, and the flag is turned off again.
6. **Watch the models decide.** Start a new round, then:
   - **"Send a risky winner"** sends 360 checkout visitors for whom the drawer sells best but fails
     one payment in thirty: under the 4.5% limit, far above control. The statistics clear it; the
     autopilot's model has declined to draft it, and says why in the decision log.
   - **"Slow one arm"** turns the fault flag on with a 4.5 second delay. The upsell arm slows
     without crossing its limit, so the decision is the sentinel's model's: in our run it ended the
     experiment at a 10.1 s mean against a 12 s limit, citing the gap to control.
7. **Flagsmith CLI.** A read-only terminal on the real CLI. Reads work; "A write (refused here)"
   shows a change being stopped before it reaches the CLI.

"New round" ends the running experiments on control, keeps them in Flagsmith as history, and starts
fresh ones. The interface follows your system theme; the toggle in the header, or `?theme=light` /
`?theme=dark` in the URL, overrides it.

## The experiments

Two experiments carry the story. The checkout shows a winner being found and signed off. The
concierge is a real test of three prompt strategies on a live model, with guardrails that can
really be breached.

| Flag | Arms | Primary metric | Also measured |
| --- | --- | --- | --- |
| `exp_checkout_architecture` | 3-step form (control, 34%), AI express drawer (33%), one-click pay (33%) | `checkout_completed`, occurrence | order value (mean and sum), steps (count), payment errors (guardrail, 4.5%) |
| `exp_pricing_packaging_engine` | tier cards (control, 50%), usage ROI slider (50%) | `plan_upgrade_completed`, occurrence | committed ACV (mean) |
| `exp_ai_concierge_strategy` | two-sentence answer (control, 34%), plan comparison (33%), step-by-step upsell (33%): three prompts to one live model | `concierge_assisted_conversion`, occurrence | measured response time of the model call (guardrail, 12 s mean), timeouts and errors (guardrail, 4.5%) |

**Hypothesis for the checkout:** replacing the three-step form with an AI-guided express drawer or
one-click pay raises the purchase rate and the average order value without raising payment errors.

## Two reads of the same data

Flagr sends every exposure and event to Flagsmith and keeps a ledger of what it sent. That gives
two views, and the UI never blends them.

| | Flagsmith scorecard | Flagr live read |
| --- | --- | --- |
| Role | The system of record. Confirms or blocks a rollout. | A between-refresh estimate. Can draft a rollout and trigger a guardrail stop. |
| Freshness | On request, at most every five minutes | Every request |
| Method | Normal approximation on relative lift (delta method) | Beta-Binomial posterior for conversion metrics, by Monte Carlo (4,500 draws per arm) |
| Reports | Lift, 95% credible interval, chance to beat control | The same, plus expected loss, a posterior curve and a breakdown by identity trait |

The two usually agree and the exposure counts match exactly (55, 59 and 66 per arm in both, on the
first run). They can differ at small samples: in that run Flagr gave the checkout drawer a 98.7%
chance to beat control where Flagsmith gave 93.7%. That is why the live read is allowed to draft a
change but not to confirm one. After another 180 visitors Flagsmith gave 99.3%.

One more difference: with keyed variants created at weight 0, as the Flagsmith setup guide
instructs, Flagsmith 2.295.2 returned no sample-ratio p-value for these experiments
(`srm_p_value: null`). Flagr runs its own chi-square check of observed exposures against the
experiment's rollout split and will not draft a rollout on a mismatch.

## The approval gate

| Who | May do | How |
| --- | --- | --- |
| `@flagr-sentinel` | End an experiment on control when a variant breaches a guardrail (20 or more exposures) | Runs `flagsmith api .../experiments/<id>/complete/` with `{"rollout_decision":"control"}` |
| `@flagr-autopilot` | Draft a rollout, and ask Flagsmith to recompute when its refresh window is open | Writes a change request containing the exact CLI command. Changes nothing. |
| A human operator | Apply a drafted rollout | Presents the operator token. Flagr then runs the command with `{"rollout_decision":"variant", ...}`. |

A rollout is refused, with the reason recorded, when the approver is a known agent identity or
declares itself one, when the operator token is missing or wrong, or when Flagsmith's results do
not give the variant a 95% chance to beat control (including "still collecting data" and a
sample ratio mismatch).

This mirrors a choice Flagsmith itself makes: its MCP server exposes experiment reads and creation
to agents but not start, pause or complete.

**What the gate is not.** The operator token is a shared secret kept on the machine that runs
Flagr, not single sign-on. It stops anything that can only reach Flagr's API. It does not stop a
process that can read that machine's files.

## Agent Skill

[skills/flagsmith-experiment-ops](skills/flagsmith-experiment-ops/SKILL.md) takes a coding agent
through a complete Flagsmith experiment with the CLI: preflight, keyed multivariate flag, metrics,
experiment, start, split check, results, and a guarded stop or rollout. It follows the
[Agent Skills specification](https://agentskills.io/specification) and depends only on the
`flagsmith` binary.

- **Small output.** A helper script filters every call with the CLI's own `--jq`. A recorded run of
  the whole job produced 1,464 bytes of output across 13 commands: 659 tokens, counted by the model
  that read them. One unfiltered `flagsmith environment document` on the same instance is 6,602.
  In seven measured agent runs, sessions with the skill took in 880 to 5,303 tokens of command
  output and sessions with raw CLI calls 14,795 to 19,159. See the
  [recorded run and measurements](skills/flagsmith-experiment-ops/references/demo-run.md).
- **Guarded changes.** `start` and `ship` exit with an error until a human's name is passed, and
  `ship` also refuses unless Flagsmith's own results clear the bar. `stop`, which only ever returns
  traffic to control, needs no approval.

## Tests

```bash
npm test
```

75 tests. 68 cover the approval gate, the sentinel, the model-driven agents and their limits, the
live-read statistics, the storefront code paths including the concierge and the fault flag, the read-only terminal's allowlist, the catalog and which hosts Flagr uses on Cloud and
self-hosted, using an in-memory test double for Flagsmith. 7 run against the real instance through
the SDK and CLI; they only read, and are skipped when the CLI cannot authenticate against a bound
instance. `npm audit` reports no advisories.

## Limits

- **The visitors are simulated.** Whether a visitor buys, upgrades or accepts the concierge's
  recommendation is drawn from fixed probabilities per arm in
  [cohortSimulator.ts](src/simulator/cohortSimulator.ts). Their assignment, exposures, events and
  results are real Flagsmith data, and the concierge answers they receive, with their latency and
  failures, are real model calls.
- **The storefront is a demo shop.** No payment is taken. Its three plans and two add-ons exist
  only in this repository.
- **The AI features need a key.** Without `OG_COMPUTE_API_KEY` the concierge is switched off (it
  does not fall back to canned answers) and the two agents act on their rules alone; the console
  says which mode it is in.
- **Model latency moves.** On our key the same prompts averaged 2 to 4 seconds one hour and 4 to 9
  the next, with occasional answers past 15. The limits (12 s mean, 20 s per answer) are set with
  that in mind, and a slow provider can still end the concierge experiment by itself. That is the
  sentinel working, not a fault in the demo.
- **The local stack is a playground.** It uses default secrets and stores events in Flagsmith's own
  Postgres, which Flagsmith recommends for evaluation only.
- **Experimentation is in beta.** Tested against Flagsmith 2.295.2 (open source, self-hosted), CLI
  2.0.0 and `@flagsmith/nodejs` 9.5.0. Flagsmith Cloud is supported in code but has not been run.
- **Flagr's ledger is per process.** It survives restarts on one machine
  (`.flagr-state/`), but two Flagr servers would each see only their own traffic in the live read.
  Flagsmith's scorecard is unaffected.

## Layout

```text
docker-compose.flagsmith.yml          self-hosted open-source Flagsmith with Experimentation
scripts/
  bootstrap-flagsmith.ts              one-command setup of the instance and the catalog
  flagsmith-cli.ts                    the Flagsmith CLI with this project's credentials loaded
  simulate-cohort.ts                  headless traffic, then both reads printed side by side
src/
  index.ts                            HTTP and WebSocket server
  ai/ogCompute.ts                     the model client (0G Compute, OpenAI-compatible)
  flagsmith/
    catalog.ts                        the flags, arms, configs and metrics Flagr asks Flagsmith to run
    cli.ts                            wrapper around the Flagsmith CLI binary
    provision.ts                      creates flags, metrics and experiments through the CLI
    flagsmithClient.ts                SDK evaluation and events, results, experiment completion
    cliRunner.ts                      allowlist for the browser's read-only terminal
  bayesian/bayesianEngine.ts          the live read: posteriors, expected loss, sample-ratio check
  governance/changeRequestGate.ts     sentinel, autopilot and the approval gate: what each may do
  governance/agentAdvisor.ts          the agents' judgement, asked of a model in the background
  simulator/cohortSimulator.ts        simulated visitors and the flag-controlled fault test
  services/commerceService.ts         the storefront's flagged code paths
ui/
  Landing.tsx                         the overview page, with live data from the instance
  App.tsx                             the console: experiments, storefront, CLI
  kit.tsx, diagrams.tsx               shared pieces: lamps, the two read marks, the track diagram
  index.css                           design tokens for the light and dark themes
skills/flagsmith-experiment-ops/      the Agent Skill, its helper script and references
tests/                                unit tests, plus read-only tests against a real instance
```

## Where to look, by track

| Track | Evidence |
| --- | --- |
| 01 Test Something Real | The concierge experiment: one hypothesis, three prompt strategies behind one flag, a live model, latency measured per call and sent as a real event, two guardrails, results in both reads. The checkout experiment shows the same loop ending in a rollout. |
| 02 AI Agents and Feature Flags | Two model-driven agents that act through the Flagsmith CLI. What each does alone (stop on control) and where it must ask (any rollout) is enforced in code and covered by tests; a human approves every rollout; each decision is logged with the model's reasoning and the command that ran. |
| 03 Build on Open Source Flagsmith | Runs on self-hosted open-source Flagsmith with Experimentation: one command for the Docker stack, one for the project, warehouse, flags, metrics and experiments. The bootstrap, the console and the read-only CLI terminal work against any instance. |
| 04 Flagsmith Agent Skills | [SKILL.md](skills/flagsmith-experiment-ops/SKILL.md) and its helper: the whole experiment job in 13 commands and 659 tokens of output, with real token counts, seven measured agent runs and guarded start and ship in the [recorded run](skills/flagsmith-experiment-ops/references/demo-run.md). |

## Licence

MIT. See [LICENSE](LICENSE).
