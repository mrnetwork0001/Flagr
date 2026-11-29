# Flagr

**A guardrail sentinel and human sign-off layer for [Flagsmith Experimentation](https://docs.flagsmith.com/experimentation): an agent can stop your experiment, only a human can ship it.**

Flagr runs on top of a real Flagsmith instance. Flagsmith assigns the variants, records the exposures and computes the results. Flagr watches every experiment between Flagsmith's five-minute result refreshes with two model-driven agents of deliberately unequal power: the **sentinel** may end an experiment on control by itself, the **autopilot** may only draft a rollout. Everything is measured against one rule: **a rollout ships only when Flagr's live read, Flagsmith's own result (95% or more) and a human holding the operator token all agree.**

Built for Toggle Wars, the Flagsmith Experimentation hackathon (WeMakeDevs × Flagsmith) · Live: [flagr.mrnetwork.tech](https://flagr.mrnetwork.tech) · Demo: [youtube.com/watch?v=WBQzRBoumck](https://www.youtube.com/watch?v=WBQzRBoumck) (2:43) · Code: [github.com/mrnetwork0001/Flagr](https://github.com/mrnetwork0001/Flagr) (MIT)

**Judges, start here:** watch the [2:43 demo](https://www.youtube.com/watch?v=WBQzRBoumck), then open [flagr.mrnetwork.tech/app](https://flagr.mrnetwork.tech/app). No login is needed to browse the console, read the decision log (the models' own reasons for stopping, waiting and drafting), use the storefront or ask the AI concierge.

---

## Five things to see, no token needed

| Feature | What it is | Try it on the live site |
| --- | --- | --- |
| **Two reads of the same data** | Every experiment shows Flagsmith's scorecard (solid marks, the record) beside Flagr's live read of the same exposures and events (hollow marks, recomputed on every request). Exposure counts match arm for arm: 168 and 192 in Flagsmith experiment #5, in both reads. | [`/app`](https://flagr.mrnetwork.tech/app), any experiment tab, the Results table |
| **The sentinel** | Ends a Flagsmith experiment on control the moment a guardrail is crossed, at the next request instead of the next refresh. In the recorded live run, a real Flagsmith flag slowed one AI agent until 91% of its answers timed out against a 4.5% limit, and the sentinel ended the experiment on control by itself. *Stopping is the one thing an agent may do alone.* | [`/app`](https://flagr.mrnetwork.tech/app), the `exp_ai_concierge_strategy` tab and the Decision log |
| **The autopilot** | A model (claude-sonnet-5.5) shown every metric for every arm, which may draft a rollout only for a variant the statistics have cleared, and may decline. Live, it held back a winner whose payment errors were 3.7% against 0% on control, held back another because the arm sizes did not match the split (sample-ratio p = 0.0056), and drafted the pricing rollout when the evidence was clean. | [`/app`](https://flagr.mrnetwork.tech/app), the Decision log: "Autopilot holds back" and "Change request drafted" |
| **The three-key sign-off** | A drafted rollout holds the exact Flagsmith CLI command it would run. It runs only with Flagr's live read, Flagsmith's result at 95% or more and a human holding the operator token. An agent approving itself is refused (`REJECTED_AGENT_SELF_APPROVAL`), as is a human with no token (`REJECTED_OPERATOR_TOKEN`). | [`/app`](https://flagr.mrnetwork.tech/app), the Sign-off panel: try "as the agent" and "as a human, no token" |
| **A live AI concierge under test** | `exp_ai_concierge_strategy` splits buyers across three prompts to one live model (two sentences, a plan comparison, a step-by-step upsell). The flag's remote config picks the prompt, and the latency guardrail is the measured time of each real call. | [`/app?tab=storefront`](https://flagr.mrnetwork.tech/app?tab=storefront): pick a visitor, ask a question (8 questions per visitor per 10 minutes) |

### More to explore

| Feature | What it is | Where |
| --- | --- | --- |
| **Storefront** | The app under test: a checkout, a pricing page and the AI concierge, each behind its own Flagsmith experiment flag. Switching visitor is a real `getExperimentFlag()` evaluation; Pay, Commit and Accept send real conversion events. | [`/app?tab=storefront`](https://flagr.mrnetwork.tech/app?tab=storefront) |
| **Read-only Flagsmith CLI** | A browser terminal on the real `flagsmith` binary. Reads run; writes, redirects (`--api-url` and its hidden `--api` alias), `--sdk` and key listings are refused before they reach the CLI. | [`/app?tab=cli`](https://flagr.mrnetwork.tech/app?tab=cli) |
| **Signal board** | The landing page draws one live experiment as railway signalling: traffic in, Flagsmith's points splitting it across the arms, the sentinel's siding back to control and a gate with three key lamps. Line weight is each arm's live share. | [`/`](https://flagr.mrnetwork.tech) |
| **Agent Skill** | `flagsmith-experiment-ops`: a whole experiment with the Flagsmith CLI in 13 commands and 659 tokens of output, guarded start and ship. | [skills/flagsmith-experiment-ops](skills/flagsmith-experiment-ops/SKILL.md) |
| **Operator actions** | "Send 180 visitors", "Send a risky winner", "Slow one arm", "Inject a fault" and "New round" change the shared experiments and spend model credits, so on the public site they ask for the operator token. | the console's action bar |

The console has a collapsible sidebar on desktop (`[` toggles it) and a bottom tab bar on phones. It opens in the dark theme; the header toggle or `?theme=light` switches it. Live updates arrive over a WebSocket, so a decision made in one browser shows in every other.

---

## Why Flagsmith is essential

Flagr has no offline mode. The server refuses to start without a Flagsmith instance, and nothing about assignment, exposure or results is computed in place of Flagsmith.

- **No Flagsmith, no assignment.** Every visitor's arm comes from `getExperimentFlag()` in the official Node SDK (`@flagsmith/nodejs` 9.5.0), which also records the exposure. See [`src/flagsmith/flagsmithClient.ts`](src/flagsmith/flagsmithClient.ts), the only file in `src/` that calls the SDK.
- **No Flagsmith result, no rollout.** The approval gate refuses a rollout until Flagsmith's own results give the variant 95% or more (`REJECTED_AWAITING_FLAGSMITH_CONFIRMATION`). See `approveChangeRequest` in [`src/governance/changeRequestGate.ts`](src/governance/changeRequestGate.ts).
- **No Flagsmith CLI, no action.** Every admin action, including ending an experiment through Flagsmith's own `.../complete/` endpoint, is a real `flagsmith` command shown to the human before it runs. See [`src/flagsmith/cli.ts`](src/flagsmith/cli.ts), the only file in `src/` that runs the CLI.
- **Flags drive the controls too.** `flagr_sentinel_armed` arms or disarms the sentinel, and `flagr_concierge_fault` carries a real delay in milliseconds that the upsell agent waits before every model call. Both are plain Flagsmith flags.

| Flagsmith capability | How Flagr uses it | Code |
| --- | --- | --- |
| Multivariate flags and remote config | Three experiment flags; each arm's configuration is JSON stored as the flag or variant value, and the storefront renders what Flagsmith returns | [`catalog.ts`](src/flagsmith/catalog.ts), [`commerceService.ts`](src/services/commerceService.ts) |
| Experiment assignment and exposure | `getExperimentFlag()`, official Node SDK | [`flagsmithClient.ts`](src/flagsmith/flagsmithClient.ts) |
| Conversion events | `trackEvent()` to the events API, stored in the "Flagsmith database" warehouse | [`flagsmithClient.ts`](src/flagsmith/flagsmithClient.ts) |
| Metrics | Ten metrics across all four aggregations (occurrence, mean, sum, count); guardrails attached as "should not increase" | [`provision.ts`](src/flagsmith/provision.ts) |
| Experiments | Created, started and completed through the Flagsmith CLI v2 | [`provision.ts`](src/flagsmith/provision.ts), [`flagsmithClient.ts`](src/flagsmith/flagsmithClient.ts) |
| Results | Read from Flagsmith's results endpoint; a rollout needs them to agree | [`flagsmithClient.ts`](src/flagsmith/flagsmithClient.ts) |
| Plain feature flags | `flagr_sentinel_armed`, `flagr_concierge_fault` | [`changeRequestGate.ts`](src/governance/changeRequestGate.ts), [`commerceService.ts`](src/services/commerceService.ts) |
| Self-hosted, open source | Flagsmith 2.295.2 in Docker with `EXPERIMENTATION_ENABLED` | [`docker-compose.flagsmith.yml`](docker-compose.flagsmith.yml), [`deploy/`](deploy/) |

---

## Architecture

Four layers: the **storefront and simulated visitors** that generate traffic; **Flagsmith**, which assigns, records and computes; the **Flagr server**, which keeps the live read and runs the gate; and the **models on 0G Compute**, which answer buyers and give the agents their judgement.

### System overview

```mermaid
flowchart LR
  subgraph People
    V[Visitors<br/>simulated buyers]
    O[Operator<br/>holds the token]
  end
  subgraph Flagr["Flagr server (Node)"]
    S[Storefront code<br/>commerceService]
    G[Gateway<br/>flagsmithClient]
    L[Live read<br/>bayesianEngine]
    Gate[Gate<br/>sentinel + autopilot]
    A[Advisor<br/>agentAdvisor]
    UI[Console + landing<br/>WebSocket]
  end
  subgraph FS["Flagsmith 2.295.2 (self-hosted)"]
    API[Admin API]
    SDKAPI[SDK and events API]
    WH[(Flagsmith database<br/>warehouse)]
    TP[Task processor<br/>computes results]
  end
  subgraph Models["0G Compute"]
    M1[gemini-3.1-flash-lite<br/>concierge]
    M2[claude-sonnet-5.5<br/>agents]
  end
  V --> S
  S -- "getExperimentFlag, trackEvent" --> G
  G -- "SDK, environment key" --> SDKAPI
  SDKAPI --> WH
  WH --> TP
  G -- "flagsmith CLI, API key" --> API
  S -- "chat completion" --> M1
  G --> L --> Gate
  Gate -- "evidence, options" --> A
  A -- "chat completion" --> M2
  Gate -- "complete on control" --> G
  O -- "X-Operator-Token" --> Gate
  Gate --> UI
```

The storefront asks the gateway for each visitor's arm and sends each conversion through it. The gateway is the only code that talks to Flagsmith's SDK and runs its CLI; it also writes every exposure and event it sent into a ledger, which the live read recomputes on every request. The gate reads that live read and Flagsmith's results, asks the advisor for a model's judgement in the background, and acts only through the gateway.

### Who holds which key

```mermaid
flowchart LR
  T[Operator token] --> H[A person]
  K[Flagsmith API key] --> C[Flagsmith CLI<br/>on the server]
  E[Environment key] --> SDK[Node SDK<br/>on the server]
  Z[0G Compute key] --> OG[ogCompute.ts]
  H -. "presents it to" .-> Gate[Approval gate]
  C --> Gate
```

| Key | Lives in | Can | Can never |
| --- | --- | --- | --- |
| Operator token | A person's hands; `FLAGR_OPERATOR_TOKEN` or `.flagsmith-local/operator-token` on the server | Approve a drafted rollout; on the public site, also send traffic, inject a fault, start a new round | Be held by an agent: no agent code path reads it, and the gate refuses agent identities even with a valid token |
| Flagsmith API key | `.flagsmith-local/flagsmith.env` (written by the bootstrap), read by the CLI | Administer the project through `flagsmith` commands | Reach the browser: the read-only terminal refuses key listings and redirects |
| Environment key | `flagsmith.json` | Evaluate flags and send events through the SDK | Change any flag or experiment |
| 0G Compute key | `.env` (`OG_COMPUTE_API_KEY`) | Call models for the concierge and the agents | Act: a model's answer is only ever one of the options the gate offers |

### From a visitor to a decision

```mermaid
flowchart LR
  A[Visitor] --> B[getExperimentFlag<br/>Flagsmith picks the arm]
  B --> C[Arm config<br/>remote config]
  C --> D[Storefront renders<br/>or concierge prompt]
  D --> E[trackEvent<br/>conversion, latency]
  E --> F[Flagsmith warehouse]
  F --> G[Flagsmith results<br/>at most every 5 min]
  B --> H[Ledger]
  E --> H
  H --> I[Live read<br/>every request]
  I --> J{Gate}
  G --> J
```

Assignment, exposure and events go to Flagsmith once; the ledger mirrors what was sent, so the live read and Flagsmith's results describe the same data. The live read uses a Beta-Binomial posterior by Monte Carlo (4,500 draws per arm) and its own chi-square sample-ratio check against the rollout split, because Flagsmith reports no sample-ratio p-value for experiments built this way.

### The sentinel: a guardrail stop

```mermaid
sequenceDiagram
  autonumber
  participant V as Visitors
  participant G as Flagr gateway
  participant L as Live read
  participant S as Sentinel
  participant M as Model (0G)
  participant F as Flagsmith
  V->>G: answers time out (fault flag on)
  G->>F: trackEvent concierge_timeout_or_error
  G->>L: same event, ledger
  L->>S: guardrail per arm, every request
  alt limit crossed (20+ visitors, 3+ failures)
    S->>F: flagsmith api .../complete/ rollout_decision control
    Note over S,F: no model is asked
  else two thirds of the limit or more
    S->>M: evidence, options stop or watch
    M-->>S: decision and reasons
    S->>F: complete on control, only if stop
  end
  F-->>V: every identity served control
```

A crossed limit stops the experiment without waiting for a model or listening to one. Below the limit, from two thirds of it, the model may stop early or keep watching; its answer is used only if it is one of those two words. The stop is skipped and logged if `flagr_sentinel_armed` is off in Flagsmith.

### The autopilot and the three-key sign-off

```mermaid
sequenceDiagram
  autonumber
  participant L as Live read
  participant P as Autopilot
  participant M as Model (0G)
  participant F as Flagsmith
  participant H as Operator
  L->>P: a variant at 95% or more, 60+ per arm
  P->>M: every metric, options draft or wait
  M-->>P: decision and reasons
  alt draft
    P->>P: change request with the exact CLI command
    P->>F: results refresh (once per 5 min)
    F-->>P: chance to beat control
    H->>P: approve with X-Operator-Token
    alt agent identity, no token, or Flagsmith under 95%
      P-->>H: refused with a reason code
    else all three keys
      P->>F: flagsmith api .../complete/ rollout_decision variant
      F-->>H: winner served to everyone
    end
  else wait
    P->>P: logged with the model's reasons, nothing drafted
  end
```

An answer outside "draft" or "wait" counts as no answer, and the rule's own draft stands, labelled as resting on the statistics alone. A model can hold a rollout back; it cannot create one the statistics have not cleared.

### Setting it up

```mermaid
flowchart LR
  subgraph Stack["npm run flagsmith:up"]
    direction LR
    P1[Postgres] --> P2[Migrations] --> P3[Flagsmith API<br/>+ task processor]
  end
  subgraph Boot["npm run flagsmith:bootstrap"]
    direction LR
    B1[Admin account<br/>+ CLI key] --> B2[flagsmith init] --> B3[Warehouse] --> B4[4 flags, 10 metrics,<br/>3 experiments]
  end
  subgraph Run["npm run dev"]
    direction LR
    R1[Build UI] --> R2[Flagr on :4020]
  end
  Stack --> Boot --> Run
```

The bootstrap creates an account only on a brand-new self-hosted instance, never on Flagsmith Cloud, and is safe to run again: it reuses what exists. A fresh clone against a brand-new instance took 63 seconds.

**One verifiable run, end to end (2026-11-29, live site):** Flagsmith experiment #5, "Pricing: tier cards or usage slider". Upgrade rate 35.42% for the slider against 16.67% for tier cards; Flagsmith gave the slider a 99.61% chance to beat control (lift 112.5%, credible interval 29.7% to 195.3%) on 168 and 192 exposures, the same counts as Flagr's live read. The autopilot drafted CR-2042, a person approved it with the operator token, Flagr ran the CLI command (exit 0 in 472 ms), and Flagsmith marks the experiment completed with the slider rolled out to everyone. The demo video shows each step.

---

## Safety model

- **The sentinel can only choose control.** It has no code path that selects a variant; its one action is `.../complete/` with `rollout_decision: control`. A test asserts it ([`tests/governanceGate.test.ts`](tests/governanceGate.test.ts)).
- **Hard limits are code, not prompts.** A crossed guardrail stops the experiment whatever the model says. A rollout needs Flagsmith at 95% or more. A model's answer counts only if it is one of the offered words ([`tests/agentAdvisor.test.ts`](tests/agentAdvisor.test.ts)).
- **Noise does not trigger a stop.** A guardrail counts as crossed only with 20 or more exposures on the arm and, for rate metrics, at least 3 failures. Drafting needs 60 identities per arm and no sample-ratio mismatch (chi-square p < 0.005 with 45 or more exposures).
- **No agent holds the token.** Approval checks the token with a constant-time comparison and refuses known agent identities even with a valid one.
- **Kill switch.** Turning `flagr_sentinel_armed` off in Flagsmith stops the sentinel acting; breaches are still logged.
- **The browser terminal is read-only.** The command must come first, writes are refused before they reach the CLI, and redirects, `--sdk`, `--yes` and key listings are blocked ([`src/flagsmith/cliRunner.ts`](src/flagsmith/cliRunner.ts)).
- **A restart loses nothing.** The ledger of what was sent, the decision log, the sign-off slips and the models' past decisions are kept in `.flagr-state/` and read back at start.
- **The public site is locked.** With `FLAGR_PUBLIC=1`, new rounds, traffic waves and the fault test need the operator token; every visitor is limited to 60 requests a minute, and concierge questions to 8 per 10 minutes per visitor and 150 an hour overall. Requests from other origins are refused.
- **Tests:** 76 passing, 69 offline with an in-memory test double for Flagsmith and 7 read-only against the real instance (see Test status below). `npm audit`: 0 advisories.

**What the gate is not.** The operator token is a shared secret on the machine that runs Flagr, not single sign-on. It stops anything that can only reach Flagr's API; it does not stop a process that can read that machine's files.

---

## What's real and what's simulated

| Real | Simulated, and labelled |
| --- | --- |
| Flagsmith 2.295.2, open source, self-hosted in Docker, with Experimentation | Visitors' buying behaviour: whether a simulated visitor buys, upgrades or accepts an answer is drawn from fixed odds per arm ([`cohortSimulator.ts`](src/simulator/cohortSimulator.ts)) |
| Every assignment, exposure, event and result (Flagsmith data) | The fault: a deliberate slowdown, switched on through a real Flagsmith flag. The delay and the timeouts it causes are real |
| Every concierge answer, its latency and its failures (live model calls) | The "risky winner" scenario: one checkout payment in 25 fails for the drawer arm, on purpose |
| Every agent decision and its wording (claude-sonnet-5.5 on 0G Compute) | The shop: its plans and add-ons exist only in this repository, and no payment is taken |
| Every CLI command, run by the real `flagsmith` binary | |

Without `OG_COMPUTE_API_KEY` the concierge is switched off (no canned answers) and the agents act on their rules alone; the console says which mode it is in.

---

## Tech stack

TypeScript on Node.js 20+ with `tsx`, React 18, Vite 6 and Tailwind CSS 3, Archivo, IBM Plex Sans and IBM Plex Mono; `@flagsmith/nodejs` 9.5.0 and Flagsmith CLI 2.0.0 against self-hosted Flagsmith 2.295.2 (Docker, Postgres); `ws` for live updates; models through 0G Compute's OpenAI-compatible Router (claude-sonnet-5.5 for the agents, gemini-3.1-flash-lite for the concierge); Vitest 4.1.12; Docker Compose and nginx with Let's Encrypt for the deployment; the demo film in Remotion 4.0.530 with ElevenLabs voice and music ([`video/`](video/)).

---

## Run it locally

**Prerequisites:** Node.js 20 or later, Docker with about 4 GB free (ports 8000 and 8001), and the Flagsmith CLI v2:

```bash
brew install Flagsmith/tap/flagsmith      # or: curl -fsSL https://get.flagsmith.com | sh
```

**Install and start:**

```bash
npm install
npm run flagsmith:up          # open-source Flagsmith + Postgres + task processor, in Docker
npm run flagsmith:bootstrap   # admin account, project, warehouse, flags, metrics, experiments
npm run dev                   # builds the UI and starts Flagr on http://localhost:4020
```

The bootstrap writes the dashboard login to `.flagsmith-local/admin-login.txt` (dashboard at http://localhost:8000). Flagr prints an operator token when it starts and keeps it in `.flagsmith-local/operator-token`. Both are git-ignored.

**Environment:** copy `.env.example` to `.env`; Flagr loads it at start and exported variables win.

| Variable | What it does | When unset |
| --- | --- | --- |
| `OG_COMPUTE_API_KEY` | Key for 0G Compute's Router (any OpenAI-compatible endpoint works) | Concierge off, agents on rules alone |
| `OG_COMPUTE_BASE_URL` | Model endpoint | `https://router-api.0g.ai/v1` |
| `OG_COMPUTE_MODEL` | The agents' model | `claude-sonnet-5.5` |
| `OG_CONCIERGE_MODEL` | The concierge's model | `gemini-3.1-flash-lite` |
| `FLAGR_OPERATOR_TOKEN` | The secret a person presents to approve | Generated on first start, saved to `.flagsmith-local/operator-token` |
| `PORT`, `HOST` | Where the server listens | `4020`, `127.0.0.1` |
| `FLAGR_PUBLIC`, `FLAGR_PUBLIC_ORIGIN` | Public demo mode and the origin it accepts | Local mode: only localhost origins |
| `FLAGSMITH_API_URL` | Which Flagsmith to use | Read from `flagsmith.json` |
| `FLAGSMITH_SDK_API_URL`, `FLAGSMITH_EVENTS_API_URL`, `FLAGSMITH_DASHBOARD_URL` | Override the SDK, events and dashboard hosts | Derived: the API host when self-hosted, Edge API, events API and app.flagsmith.com on Cloud |
| `FLAGSMITH_CONFIG_PATH`, `FLAGSMITH_CREDENTIALS_FILE` | Where `flagsmith.json` and the CLI key file live | `./flagsmith.json`, `.flagsmith-local/flagsmith.env` |
| `FLAGSMITH_CLI_BIN` | Path to the CLI | `flagsmith` on `PATH` |

**Other commands:**

```bash
npm test                         # the test suite
npm run typecheck && npm run build
npm run flagsmith:cli -- <args>  # the Flagsmith CLI with this project's credentials loaded
npm run simulate:cohort 180      # headless traffic, then both reads side by side
```

**Test status (2026-11-29):**

```text
Test Files  8 passed (8)
     Tests  76 passed (76)
```

**On Flagsmith Cloud or your own instance:** run `flagsmith login` (or export an API key), then `flagsmith init` in the checkout, enable a warehouse (Cloud: Environment Settings > Warehouse > Flagsmith > Enable), then `npm run flagsmith:bootstrap` and `npm run dev`. On Cloud, Flagr sends evaluations to the Edge API and events to the events API without any setting. This path was audited against Flagsmith's source at the version Cloud reports, and the defects found are fixed and unit-tested, but it has not been run on a Cloud account.

---

## Deploying

The live site runs from [`deploy/`](deploy/) on a shared Ubuntu server, beside other services:

1. **Copy the code** to the server (no `.env`, no `.flagsmith-local/`) and write `deploy/.env` there with `POSTGRES_PASSWORD`, `DJANGO_SECRET_KEY`, `FLAGR_OPERATOR_TOKEN` and the `OG_COMPUTE_*` settings. It never enters git.
2. **Start the stack:** `docker compose -p flagr up -d --build` in `deploy/`. Flagsmith binds to `127.0.0.1:8020` and Flagr to `127.0.0.1:4120`, with memory limits (Flagsmith 1 GB, task processor 512 MB, Postgres 384 MB, Flagr 768 MB); about 1 GB in use.
3. **Bootstrap Flagsmith** inside the Flagr container, then keep `flagsmith.json` on the `/data` volume.
4. **Put nginx in front** with [`deploy/nginx-flagr.mrnetwork.tech`](deploy/nginx-flagr.mrnetwork.tech) (WebSocket upgrade, 300-second timeouts for traffic waves) and run `certbot --nginx` for HTTPS.
5. **Public mode** is on in the Compose file (`FLAGR_PUBLIC=1`, `FLAGR_PUBLIC_ORIGIN=https://flagr.mrnetwork.tech`).

**First live run (2026-11-29, 09:25 to 09:55 UTC):** a new round, a risky winner (the autopilot's model waited), a fault (the sentinel ended the concierge experiment at 91% timeouts), two traffic waves and the approval of CR-2042. All of it is in the demo video, recorded on the live site.

The dashboard is not public; reach it with `ssh -N -L 8020:127.0.0.1:8020 <server>` and open http://localhost:8020.

---

## Agent Skill

[`skills/flagsmith-experiment-ops`](skills/flagsmith-experiment-ops/SKILL.md) takes a coding agent through a whole experiment with the Flagsmith CLI: preflight, keyed multivariate flag, metrics, experiment, start, split check, results, and a guarded stop or rollout. It follows the [Agent Skills specification](https://agentskills.io/specification) and depends only on the `flagsmith` binary.

- **Small output.** The helper [`fsx.sh`](skills/flagsmith-experiment-ops/scripts/fsx.sh) filters every call with the CLI's own `--jq`. The recorded run is 13 commands and 659 tokens of output, counted by claude-opus-5 from its usage report. One unfiltered `flagsmith environment document` is 6,602.
- **Measured.** Seven headless Claude Code runs on the same task: 880 to 5,303 tokens of command output with the skill, 14,795 to 19,159 with raw CLI calls ([`references/demo-run.md`](skills/flagsmith-experiment-ops/references/demo-run.md)).
- **Guarded.** `start` and `ship` refuse without `--approved-by <a person>`; `ship` also refuses unless Flagsmith's results give 95% or more and the arm sizes match the split. `stop` returns traffic to control and needs no approval. The skill never passes `--yes`.

---

## Repository map

```text
src/
  index.ts                          HTTP and WebSocket server, public mode, rate limits
  ai/ogCompute.ts                   the only model client (0G Compute, OpenAI-compatible)
  flagsmith/
    catalog.ts                      flags, arms, configs and metrics: the source of truth
    cli.ts                          the only code that runs the Flagsmith CLI; host resolution
    cliRunner.ts                    the browser terminal's read-only allowlist
    flagsmithClient.ts              the only code that calls the SDK; ledger, results, completion
    provision.ts                    creates flags, metrics, experiments and the warehouse
    types.ts                        shared types
  bayesian/bayesianEngine.ts        the live read: posteriors, expected loss, sample-ratio check
  governance/changeRequestGate.ts   sentinel, autopilot and the approval gate: what each may do
  governance/agentAdvisor.ts        asks a model for the agents' judgement, never acts
  services/commerceService.ts       the storefront's flagged code paths and the live concierge
  simulator/cohortSimulator.ts      simulated visitors, the risky winner and the fault test
ui/
  Landing.tsx, SignalBoard.tsx      the landing page and its live signal board
  App.tsx, shell.tsx                the console: sidebar, phone tab bar, dialogs
  components/                       storefront, sign-off slip, posterior chart
  kit.tsx, diagrams.tsx, index.css  shared pieces and design tokens
scripts/
  bootstrap-flagsmith.ts            one-command setup of an instance and the catalog
  flagsmith-cli.ts                  the CLI with local credentials loaded
  simulate-cohort.ts                headless traffic
skills/flagsmith-experiment-ops/    the Agent Skill, fsx.sh and references
tests/                              76 tests; helpers/inMemoryBackend.ts is the test double
deploy/                             Dockerfile, Compose file and nginx site for a server
docker-compose.flagsmith.yml        the local Flagsmith stack
video/                              the demo film (Remotion), with what is real in its README
```

---

## Pre-existing work and credits

- **Flagsmith** (open source, BSD-3-Clause): the server image, the Node SDK and the CLI, used unmodified. The Compose file mirrors Flagsmith's own `docker-compose.yml`.
- **Models** through 0G Compute's Router. **Fonts:** Archivo, IBM Plex Sans and IBM Plex Mono (SIL Open Font License). **Icons:** lucide-react (ISC).
- **Film:** Flagsmith and 0G logos from their own repositories, unaltered; voice, music and sound effects from ElevenLabs.
- The repository's history starts with the first version of Flagr; everything since is in its commits.

## License

MIT. See [LICENSE](LICENSE).

---

*Flagr is a hackathon project. It is not a Flagsmith product, and the operator token is a shared secret, not an identity system. Test it on experiments you can afford to stop.*
