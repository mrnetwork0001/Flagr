# CLAUDE.md

Flagr is a guardrail sentinel and human sign-off layer for Flagsmith Experimentation. It talks to
a real Flagsmith instance through the official Node SDK and the Flagsmith CLI v2. There is no
offline mode: do not add one, and do not reimplement Flagsmith behaviour (bucketing, exposure,
results) locally.

## Commands

- `npm install`
- `npm run flagsmith:up` starts self-hosted Flagsmith in Docker (ports 8000 and 8001)
- `npm run flagsmith:bootstrap` creates the project, flags, metrics and experiments; safe to re-run
- `npm run dev` builds the UI and starts Flagr on http://localhost:4020
- `npm test` runs the suite; the tests in `tests/liveFlagsmith.test.ts` need the instance and only read
- `npm run typecheck` and `npm run build`
- `npm run flagsmith:cli -- <args>` runs the Flagsmith CLI with the local credentials loaded
- `npm run simulate:cohort [count]` sends simulated visitors and prints both reads

## Rules for agents working here

- Follow `skills/flagsmith-experiment-ops/SKILL.md` for anything that touches Flagsmith.
- Never approve a change request, and never read or use `.flagsmith-local/operator-token`. Rolling
  out a variant is a human's decision.
- Never print or commit anything under `.flagsmith-local/`. `flagsmith.json` is written by
  `flagsmith init` per instance and is git-ignored.
- Ending an experiment on control is allowed when a guardrail is breached; say so when you do it.
- Do not claim Flagsmith does something Flagr does, or the reverse. The README's "Two reads of the
  same data" section is the reference for which is which.

## Where things are

- `src/flagsmith/catalog.ts` is the source of truth for flags, arms and metrics.
- `src/flagsmith/flagsmithClient.ts` is the only file in `src/` that calls the SDK.
- `src/flagsmith/cli.ts` is the only file in `src/` that runs the CLI binary.
- `src/governance/changeRequestGate.ts` holds the sentinel, the autopilot and the approval gate.
  `src/governance/agentAdvisor.ts` asks a model for the agents' judgement; it never acts.
- `src/ai/ogCompute.ts` is the only file in `src/` that calls a model. The key lives in `.env`
  (git-ignored): never print it. With no key the concierge is off; do not add canned answers.
- `flagr_concierge_fault` is the one flag Flagr itself switches (with `--yes`, on a person's click).
- `tests/helpers/inMemoryBackend.ts` is a test double. It must not be imported outside `tests/`.
