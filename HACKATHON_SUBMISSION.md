# Flagr: submission packet

Toggle Wars: The Flagsmith Experimentation Hackathon (WeMakeDevs × Flagsmith).
Submissions close **29 November, 8:00 PM IST**. Late entries are not accepted.

## Before you submit

- [ ] Public GitHub repository, with this README at its root
- [ ] Demo video recorded and its link added at the top of [README.md](README.md)
- [ ] Every team member registered on the hackathon page with a WeMakeDevs account
- [ ] Tracks chosen on the submission form (the README's "Where to look, by track" covers all four)

## One line

A guardrail sentinel and human sign-off layer for Flagsmith Experimentation: an agent can stop
your experiment, only a human can ship it.

## How Flagsmith is central

Flagr does not start without a Flagsmith instance.

1. **Flags and remote config.** Three multivariate flags; each arm's configuration is the flag or
   variant value in Flagsmith.
2. **Assignment and exposure.** `getExperimentFlag()` from `@flagsmith/nodejs`. Flagsmith picks the
   arm and records the exposure.
3. **Conversions.** `trackEvent()` to the Flagsmith events API. Ten Flagsmith metrics across
   occurrence, mean, sum and count, with guardrails as "should not increase".
4. **Experiments and results.** Created, started, read and ended through the Flagsmith CLI v2.
   Flagsmith's own results decide whether a rollout may be approved.
5. **Self-hosted open source.** Runs on open-source Flagsmith in Docker with Experimentation on.
6. **Agent Skill.** A complete experiment workflow for coding agents, on the Flagsmith CLI.

## Demo video script (about three minutes)

The judging criteria ask the video to show the problem, what was built and how Flagsmith fits in.
Start a new round first ("New round" in the console) so every experiment is fresh.

| Time | Show | Say |
| --- | --- | --- |
| 0:00 | The Flagsmith dashboard at `localhost:8000`: the three experiments, running | "Flagsmith runs the experiment. It refreshes results at most every five minutes, and it leaves open who is allowed to act on them." |
| 0:20 | Storefront. Switch visitors; point at "In the experiment. Flagsmith served" and the arm. Press "Pay". Then ask the concierge a question. | "Each visitor is a Flagsmith identity. The arm and its config come back from the SDK, and the purchase goes to Flagsmith as an event. The concierge is a live model: the flag picks the prompt, and the time you just watched is the latency Flagsmith receives." |
| 0:50 | Experiments. Click "Send 180 visitors" twice (about 25 seconds each; cut the wait). | "Simulated buyers, real Flagsmith assignment, real model calls for the ones who ask the concierge. The hollow marks are Flagr's live read; they move with every visitor." |
| 1:10 | The results table and the sign-off slip. Read the quoted reasoning on the slip. | "The autopilot is a model. It was shown every metric, decided the evidence was enough, and drafted this rollout in its own words. Then it spent Flagsmith's refresh to check it. The solid mark, Flagsmith's number, is the one that counts." |
| 1:35 | Under the slip, click "as the agent", then "as a human, no token". | "Refused, twice. An agent can draft; it cannot ship." |
| 1:55 | Click "Approve with the operator token". Show the experiment completed in the Flagsmith dashboard. | "With the token and Flagsmith's agreement, Flagr runs this exact CLI command. Flagsmith now serves the winner to everyone." |
| 2:20 | Click "Inject a fault" (about 90 seconds; cut the wait). Show `flagr_concierge_fault` on in the Flagsmith dashboard while it runs. | "This turns a real flag on in Flagsmith. The upsell agent now waits before each model call, so its answers genuinely time out. The sentinel sees the timeout rate pass its limit and ends that experiment on control. Stopping is the one thing an agent may do alone." |
| optional | After "New round": click "Send a risky winner", wait a few seconds, read the "Autopilot holds back" line in the decision log. | "Here the statistics say ship. The model looked at the payment errors, 3% against 0% on control, and declined. It is reasoning about the evidence, inside limits it cannot change." |
| 2:40 | Flagsmith CLI: "Flags in this environment", then "A write (refused here)". Then a terminal: `sh skills/flagsmith-experiment-ops/scripts/fsx.sh results <id>`. | "The same CLI drives the Agent Skill: a whole experiment in thirteen commands and about fifteen hundred bytes of output." |

## Numbers you can quote

All from runs on this machine against Flagsmith 2.295.2, CLI 2.0.0, `@flagsmith/nodejs` 9.5.0.

- 180 visitors across three experiments, 60 of them asking the concierge: about 25 seconds, 420 exposures, around 800 events.
- Measured mean response time per concierge arm in one run: 1.9 s (two-sentence answer), 4.1 s (plan comparison), 4.0 s (step-by-step upsell). An hour later the same prompts averaged 4.7 s, 6.4 s and more: model latency moves.
- Fault test, one run (at the earlier 7 s delay and 10 s budget): 60 real model calls in 37 seconds; the upsell arm's timeout rate went from 0% to 25.4% against a 4.5% limit and the sentinel ended the experiment on control.
- Risky winner, live: the drawer led on purchases (32.5% against 18.2%, 99.5% to beat control) with payment errors at 3.17% against 0%; claude-sonnet-5.5 chose to wait.
- Mild slowdown, live: the upsell arm reached a 10.1 s mean against a 12 s limit and 4.7 s on control; claude-sonnet-5.5 chose to stop, and the experiment ended on control.
- Autopilot's model (claude-sonnet-5.5 on 0G Compute) took 2.4 to 6.5 seconds per decision in the background.
- Exposure counts per arm identical in Flagr's ledger and Flagsmith's results (55, 59, 66).
- First run, checkout drawer: Flagr's live read 98.7%, Flagsmith 93.7%. After 180 more visitors
  Flagsmith gave 99.3%.
- Sentinel stop and operator rollout each completed in under 200 ms of CLI time.
- Skill demo run: 13 commands, 1,464 bytes of output for the whole job, 659 tokens as counted by the model.
- Seven measured agent runs: 880 to 5,303 tokens of command output with the skill, 14,795 to 19,159 with raw CLI calls.
- 75 automated tests, 7 of them against the real instance. `npm audit` reports no advisories.

## Submission form answers

Ready to paste. Replace the two links.

**Project title**

Flagr: an agent can stop your experiment, only a human can ship it

**Which tracks are you entering?** Tick all four.

**Demo video:** `<your YouTube or Loom link>`

**GitHub repository:** https://github.com/mrnetwork0001/Flagr (must be public before you submit)

**Live demo or deployment:** https://flagr.mrnetwork.tech (public and read-mostly: traffic, faults, new rounds and approvals need the operator token).

**What did you build, and what problem does it solve?**

Flagsmith Experimentation tells you which variant is winning. It leaves two things to whoever operates it: what happens when a variant breaks between two result refreshes (Flagsmith recomputes at most every five minutes), and who is allowed to act on the numbers once a coding agent is in the loop.

Flagr is a guardrail and sign-off layer that sits on a real Flagsmith instance. It keeps a live read of the exposures and events it sends, and runs two model-driven agents with deliberately unequal powers. The sentinel may end an experiment on control, the known-good state, by itself. The autopilot may only draft a rollout. Applying one needs an operator token, an approver that is not an agent, and Flagsmith's own results at 95% or more. Those limits are code, covered by tests: a crossed guardrail stops the experiment whatever the model says, and no model answer can roll a variant out.

It is for teams that want agents to run experiments without handing them production. It ships with a demo shop whose checkout, pricing page and AI concierge sit behind three Flagsmith experiments; the concierge is a live model, so its latency guardrail measures real calls.

**Which parts of Flagsmith did you use?**

Tick: Feature flags, Experimentation (A/B tests), Remote config, Flagsmith CLI, Flagsmith API, Self-hosted Flagsmith. Do not tick Segments, MCP server or Cloud: Flagr does not use them directly, and Cloud was audited but never run.

**[Track 1] Walk us through your experiment**

Hypothesis: routing buyers' questions to a plan-comparison prompt raises assisted conversions over a two-sentence answer, while mean response time stays under 12 seconds and timeouts and errors stay under 4.5%.

Variants: one multivariate flag, `exp_ai_concierge_strategy`, with a control (two-sentence answer, 34%) and two keyed variants (plan comparison, 33%; step-by-step upsell, 33%). Each arm's remote config selects the prompt sent to a live model.

Metrics, all from SDK events: `concierge_assisted_conversion` (occurrence, primary), `response_latency_ms` (mean, guardrail; the value is the measured wall-clock time of the model call), `concierge_timeout_or_error` (occurrence, guardrail).

Traffic is simulated buyers who are real Flagsmith identities assigned by `getExperimentFlag`; whether a buyer accepts a recommendation is drawn from fixed odds per arm, and the answers, latencies and failures are real. In one run the comparison arm converted at 40% against 23% for control, with mean response times of 2.0 s, 4.2 s and 4.5 s across the arms. Exposure counts per arm in Flagsmith's results matched what the application sent exactly (46/35/40 in the audit run). When we switched on a fault flag that delays the upsell arm, its timeout rate went from 0% to 25% and the experiment was ended on control.

A second experiment, on the checkout, shows the same loop ending in a signed-off rollout.

**[Track 1] Experiment results:** screenshots of the experiment's Results tab in the Flagsmith dashboard at http://localhost:8000 (login in `.flagsmith-local/admin-login.txt`).

**[Track 2] How does your agent work with Flagsmith?**

Through the Flagsmith CLI v2 for every admin action (reading experiments and results with `flagsmith api`, ending an experiment through `.../complete/`), and the Node SDK for assignment and events. No MCP server.

Two agents, both a model (claude-sonnet-5.5) that is shown every metric for every arm and chooses between options the code allows:

- The sentinel watches guardrails between Flagsmith's five-minute refreshes. A crossed limit ends the experiment on control at the next request instead of the next refresh, so a broken variant serves for seconds, not minutes. Near a limit the model decides whether to stop early; in a live run it stopped an arm at a 10.1 s mean against a 12 s limit.
- The autopilot drafts a rollout as a change request holding the exact CLI command, with its reasoning. It can decline: in a live run it held back a variant that led on purchases because its payment errors were at 3.2% against 0% on control.

A human approves every rollout. The gate runs the command only with an operator token, a non-agent approver and Flagsmith's own results at 95% or more; an agent approving itself is refused with `REJECTED_AGENT_SELF_APPROVAL`. Every decision is logged with the model's reasoning and the command that ran.

**[Track 3] How did you build on self-hosted Flagsmith?**

Docker Compose: the open-source Flagsmith image with Postgres and the task processor, Experimentation enabled, and the Flagsmith database as the warehouse. `npm run flagsmith:up` starts it and `npm run flagsmith:bootstrap` creates the admin account, CLI key, project, warehouse connection, four flags, ten metrics and three running experiments, all through the Flagsmith CLI. We tested it from a fresh clone against a brand-new instance: 63 seconds, and safe to re-run.

Around it: a console that shows Flagsmith's results beside a live read of the same events, a read-only browser terminal on the real CLI, and the approval gate. Another developer can point it at any instance by running `flagsmith init` in the checkout; the bootstrap and `src/flagsmith/cli.ts`, `provision.ts` and `flagsmithClient.ts` are reusable on their own.

**[Track 4] What does your skill do?**

`flagsmith-experiment-ops` takes an agent through a whole experiment: preflight, keyed multivariate flag, metrics, experiment, start, split check, results, and a guarded stop or rollout. A helper script, `fsx.sh`, wraps `flagsmith feature create`, `feature variant add`, `flag get`, `evaluate`, `config`, `auth status` and `flagsmith api` (experiment-metrics, experiments, start, results, results/refresh, complete), filtering every call with the CLI's own `--jq`, so jq itself is not needed.

Safety: `start` and `ship` exit with an error until a human's name is passed with `--approved-by`; `ship` also refuses unless Flagsmith's results give the variant 95% or more and the arm sizes match the split; `stop`, which only returns traffic to control, needs no approval. The skill never passes `--yes`.

Tested with Claude Code on claude-opus-5 (three runs) and claude-haiku-5-5 (one run), against the same instructions with raw CLI calls in place of the helper (three runs).

**[Track 4] Token count for your demo run**

The recorded run is 13 commands with 1,464 bytes of output: 659 tokens, counted by the model (claude-opus-5) from its usage report, not estimated from bytes. Loading the skill costs 154 tokens per session for its name and description and 2,417 for `SKILL.md`. In measured agent sessions, command output was 880 to 5,303 tokens with the skill and 14,795 to 19,159 with raw CLI calls. Full table in `skills/flagsmith-experiment-ops/references/demo-run.md`.

**What did you like about Flagsmith, and what would you improve?**

Liked: the CLI v2 made the whole product scriptable, and built-in `--jq` let us keep an agent's context small without another dependency. Self-hosting with Experimentation is one compose file and one environment variable. Experiment results come with lift, a credible interval and a chance to beat control, which was enough to gate a rollout on.

Got in the way:

- `srm_p_value` is always null for experiments whose variants have weight 0 on the flag, which is how the experiment rollout works. Two of our test agents refused to ship because the check never reported. We compute it ourselves now.
- Ending an experiment does not recompute its results, so the final scorecard misses the last traffic until someone refreshes once more.
- The self-hosted events URL differs from Cloud's, and an SDK pointed at the wrong one drops events with only a log line. A startup check would save people an afternoon.
- The CLI will not change a flag non-interactively without `--yes`, which is all or nothing. A scoped confirmation, or a dry-run that prints what would change, would suit agents better.
- One refresh per five minutes is fine for people and tight for automation; a webhook when results are recomputed would remove the polling.

Next: guardrail limits as a first-class field on an experiment metric, so a tool like ours reads them from Flagsmith instead of defining them itself.
