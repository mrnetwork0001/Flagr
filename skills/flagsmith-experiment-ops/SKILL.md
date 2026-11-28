---
name: flagsmith-experiment-ops
description: Runs a Flagsmith A/B experiment end to end with the Flagsmith CLI v2. Creates the keyed multivariate flag, the metrics and the experiment, starts it, checks the traffic split, reads results in a few lines, and either ends it on control or rolls out a winner once a human approves. Use when asked to set up, check, stop or ship an A/B test, experiment or multivariate flag in Flagsmith.
license: MIT
compatibility: Needs the Flagsmith CLI v2 or later (`flagsmith`) on PATH and a POSIX shell. Needs Experimentation enabled and a warehouse on the environment. Run end to end on self-hosted Flagsmith; written for Flagsmith Cloud too, where it has not been run.
metadata:
  cli-version: "2.0.0"
  tested-against: "Flagsmith 2.295.2 (self-hosted, open source)"
---

# Run a Flagsmith experiment with the CLI

`scripts/fsx.sh` wraps the Flagsmith CLI so each step is one command that prints a few lines.
Use it instead of raw `flagsmith api` calls: the raw payloads are 1 to 10 KB each and you need
about five fields from them. Paths below are relative to this skill's directory.

## Rules

1. **Stopping is yours; shipping is not.** You may end an experiment on control without asking
   when a guardrail is clearly breached (`fsx.sh stop`), then say so immediately. Starting an
   experiment or rolling out a variant changes what users are served: ask the human first and pass
   their name with `--approved-by`. Never invent that name and never approve your own proposal.
2. **Flagsmith's results decide, not yours.** `fsx.sh ship` refuses unless Flagsmith's own
   results give the variant at least a 95% chance to beat control and the arm sizes match the
   split (fsx checks the sample ratio itself; Flagsmith reports none for these experiments). Do
   not work around a refusal with a raw API call.
3. **Never pass `--yes`** to a `flagsmith` command to skip its confirmation, and never run
   `flag update`, `flag disable` or `feature delete` on a flag with a running experiment.
4. **Never print credentials.** Check access with `fsx.sh preflight`; do not `cat` env files or
   echo `FLAGSMITH_API_KEY*`.
5. **Spend refreshes carefully.** Flagsmith recomputes results at most once every five minutes
   per experiment. Refresh after traffic has arrived, not before.

## Workflow

Run from the directory that holds `flagsmith.json`. If any step fails, stop and show the error.

1. **Preflight.** Confirms CLI v2, authentication, the bound project and environment, and a
   usable warehouse. No warehouse means no experiment: send the human to connect one (on
   Flagsmith Cloud: Environment Settings > Warehouse > Flagsmith > Enable).
   ```sh
   sh scripts/fsx.sh preflight
   ```
2. **Flag.** A multivariate flag whose own value is the control, plus one keyed variant per
   challenger. Keys are required (a variant without a key records no exposures) and `control` is
   reserved. Safe to re-run.
   ```sh
   sh scripts/fsx.sh flag checkout_cta "Buy now" bold="Get it today" calm="Add to basket"
   ```
3. **Metrics.** One per thing you will measure; the event name is case-sensitive and must match
   what the application sends. Prints the metric id (`m12`). Safe to re-run.
   ```sh
   sh scripts/fsx.sh metric "Purchase rate" purchase occurrence up
   sh scripts/fsx.sh metric "Checkout error rate" checkout_error occurrence down
   ```
4. **Experiment.** Give each variant its share (control gets the rest) and each metric its
   expected direction: `increase` or `decrease` for goals, `not_increase` or `not_decrease` for
   guardrails. List the primary metric first. This creates the experiment but does not start it.
   ```sh
   sh scripts/fsx.sh experiment checkout_cta "CTA copy" "Direct copy lifts purchases" \
     bold=33,calm=33 m12:increase,m13:not_increase
   ```
5. **Show the plan, get a yes, start.** Starting locks the flag and begins splitting traffic.
   ```sh
   sh scripts/fsx.sh start 7 --approved-by "<name the human gave>"
   sh scripts/fsx.sh verify checkout_cta 30     # split over 30 throwaway identities, nothing recorded
   ```
   If `verify` shows one arm straight after a start or a rollout, wait a minute and run it again:
   on Flagsmith Cloud the SDK API picks changes up asynchronously.
6. **Instrument the app** if it is not already (see `references/api.md`): identify the user, call
   the SDK's experiment-flag method where the variation is shown, and track the conversion event
   with the same identifier.
7. **Read results.** One line per metric: per-arm sample and mean, then lift, 95% credible
   interval and chance to beat control for each variant.
   ```sh
   sh scripts/fsx.sh results 7 --refresh
   ```
8. **Decide.**

   | What the results say | Do |
   | --- | --- |
   | Primary metric says `collecting data` (under 50 identities or 5 conversions per arm) | Wait. Do not refresh again for five minutes. |
   | Only a guardrail says `collecting data` and its mean is near zero in every arm | Not a breach: a rare event may never reach 5 conversions. Say so when you propose the rollout. |
   | `sample_ratio=MISMATCH` | Stop reading the numbers. Report it; the assignment or the tracking is broken. |
   | A guardrail metric's variant is clearly worse and its `win` is under 5% | `fsx.sh stop <id>`, then report. |
   | Primary metric `win` is 95% or more, guardrails fine | Tell the human, propose the rollout, wait for a yes, then `fsx.sh ship <id> <variant> --approved-by "<name>"`. |
   | Anything else | Keep running. Report the numbers, not a verdict. |

After a rollout or a stop the experiment is `completed`, the flag is unlocked, and fsx asks
Flagsmith for the final results (read them with `fsx.sh results <id>` a minute later).
Suggest removing the unused variants once the change is permanent.

## If you need more

- `sh scripts/fsx.sh list [flag]` finds experiment ids; `sh scripts/fsx.sh status <id>` shows
  state, split and the metric ids with their names.
- `references/api.md` has the raw CLI call behind every step, SDK snippets and troubleshooting.
  Read it only when a step fails or the task is outside this workflow.
- For any other read, filter at the source: `flagsmith <command> --jq '<filter>'`.
