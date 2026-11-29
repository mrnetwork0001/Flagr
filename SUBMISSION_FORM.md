# Toggle Wars submission form

Answers for every field, ready to paste. Numbers are from the live run on https://flagr.mrnetwork.tech
on 2026-11-29 (Flagsmith experiment #5, rolled out through change request CR-2042).

## Part 1: Project details

**Project title**

Flagr: an agent can stop your experiment. Only a human can ship it.

**Which tracks are you entering?**

All four: Track 1, Track 2, Track 3, Track 4.

**Demo video**

https://www.youtube.com/watch?v=WBQzRBoumck

**GitHub repository**

https://github.com/mrnetwork0001/Flagr

**Live demo or deployment**

https://flagr.mrnetwork.tech

**What did you build, and what problem does it solve?**

Flagsmith Experimentation tells you which variant is winning. It leaves two things to whoever runs it: what happens when a variant breaks between two result refreshes (Flagsmith recomputes at most every five minutes), and who is allowed to act on the numbers once a coding agent is in the loop.

Flagr is a guardrail and sign-off layer on top of a real Flagsmith instance. It keeps a live read of the exposures and events it sends to Flagsmith and runs two model-driven agents with deliberately unequal powers. The sentinel may end an experiment on control, the known-good state, by itself. The autopilot may only draft a rollout. Applying one takes three keys: Flagr's live read, Flagsmith's own result at 95% or more, and a human holding the operator token. Those limits are code, covered by tests: a crossed guardrail stops the test whatever the model says, an agent approving itself is refused, and no model answer can roll a variant out.

It is for teams that want agents to run experiments without handing them production. It ships with a demo shop whose checkout, pricing page and AI concierge sit behind three Flagsmith experiments; the concierge is a live model, so its latency guardrail measures real calls. Everything runs on self-hosted, open-source Flagsmith, set up with one command.

**Which parts of Flagsmith did you use?**

Tick: Feature flags, Experimentation (A/B tests), Remote config, Flagsmith CLI, Flagsmith API, Self-hosted Flagsmith.

## Part 2: Track details

**[Track 1] Walk us through your experiment**

Hypothesis: showing a usage slider with a return-on-investment estimate, instead of three fixed tier cards, raises the share of visitors who upgrade and the contract value they commit to.

Variants: one multivariate flag, `exp_pricing_packaging_engine`, with tier cards as control and the usage slider as a keyed variant, split 50/50 by the Flagsmith experiment. Each arm's layout comes from the flag's remote config, and every visitor is a Flagsmith identity assigned with `getExperimentFlag()` in the official Node SDK.

Metrics, from SDK events sent with `trackEvent()`: Upgrade rate (occurrence of `plan_upgrade_completed`, primary) and Contract value (mean of `acv_committed_usd`). Traffic is simulated buyers, as the rules allow; their assignment, exposures, events and results are real Flagsmith data.

Results (Flagsmith experiment #5, 360 identities): upgrade rate 35.42% for the slider against 16.67% for tier cards, a 112.5% lift with a 99.61% chance to beat control in Flagsmith's own results. Contract value rose from $416.51 to $1,072.63 (99.83%). The exposure counts in Flagsmith (168 and 192) matched what the app sent exactly. The autopilot drafted the rollout, Flagsmith confirmed it, and a person approved it with the operator token; Flagsmith now serves the slider to everyone.

The same flow runs two more experiments, including an AI concierge where each arm is a different prompt to a live model and the latency guardrail is the measured time of each call.

**[Track 1] Experiment results**

Upload 2 or 3 screenshots of experiment #5's Results in the Flagsmith dashboard (see "Screenshots" below).

**[Track 2] How does your agent work with Flagsmith?**

Both agents work through the Flagsmith CLI v2: every admin action, including ending an experiment through Flagsmith's own `.../complete/` endpoint, is a real `flagsmith` command, shown to the human before it runs. Assignment and events go through the official Node SDK. No MCP server.

The job: watch experiments between Flagsmith's five-minute refreshes and act within limits.

- The sentinel watches guardrails. A crossed limit ends the experiment on control at the next request instead of the next refresh, so a broken variant serves for seconds, not up to five minutes. In the live run a Flagsmith flag slowed one AI agent; its timeouts reached 91% against a 4.5% limit, and the sentinel ended the experiment on control by itself.
- The autopilot drafts rollouts as change requests holding the exact CLI command. Both agents are a model (claude-sonnet-5.5 on 0G Compute) shown every metric for every arm, choosing only between options the code allows. In the live run it held back a winner whose payment errors were 3.7% against 0% on control, held back another because the arm sizes did not match the split (sample-ratio p = 0.0056), and drafted the pricing rollout when the evidence was clean.

The human approves on a sign-off slip. The command runs only with the operator token, a non-agent approver and Flagsmith's own result at 95% or more. An agent approving itself is refused (`REJECTED_AGENT_SELF_APPROVAL`), as is a human without the token. Every decision is logged with the model's reasoning and the command that ran.

**[Track 3] How did you build on self-hosted Flagsmith?**

Flagsmith runs in Docker Compose: the open-source image with Postgres and the task processor, Experimentation enabled, and the "Flagsmith database" warehouse. `npm run flagsmith:up` starts it and `npm run flagsmith:bootstrap` creates the admin account, a CLI key, the project, the warehouse connection, four flags, ten metrics and three running experiments, all through the Flagsmith CLI. Tested from a fresh clone against a brand-new instance: 63 seconds, safe to re-run.

Around it we built a console that shows Flagsmith's results beside a live read of the same events, a read-only browser terminal on the real CLI, the guardrail sentinel and the approval gate. It is deployed at https://flagr.mrnetwork.tech with a Compose file that runs Flagsmith and Flagr side by side on a shared server, bound to localhost with memory limits, behind nginx (`deploy/`).

Another developer can run the whole thing with two commands, or point it at their own Flagsmith with `flagsmith init`. The bootstrap and `src/flagsmith/` (CLI wrapper, provisioning, SDK gateway) are reusable on their own.

**[Track 4] What does your skill do?**

`flagsmith-experiment-ops` takes an agent through a whole experiment: preflight, keyed multivariate flag, metrics, experiment, start, split check, results, and a guarded stop or rollout. Its helper, `fsx.sh`, wraps `flagsmith feature create`, `feature variant add`, `flag get`, `evaluate`, `config`, `auth status` and `flagsmith api` (experiment metrics, experiments, start, results, refresh, complete), filtering every call with the CLI's own `--jq`.

Safety: `start` and `ship` exit with an error until a human's name is passed with `--approved-by`. `ship` also refuses unless Flagsmith's results give the variant 95% or more and the arm sizes match the split (the helper computes the sample-ratio check, because Flagsmith reports none for these experiments). `stop`, which only returns traffic to control, needs no approval. The skill never passes `--yes`.

Tested with Claude Code on claude-opus-5 (three runs) and claude-haiku-5-5 (one run), against the same instructions with raw CLI calls in place of the helper (three runs).

**[Track 4] Token count for your demo run**

659 tokens of command output for the whole recorded run (13 commands), counted by the model (claude-opus-5) from its usage report, not estimated from bytes. Loading the skill costs 154 tokens per session for its name and description and 2,417 for SKILL.md. In measured agent sessions, command output was 880 to 5,303 tokens with the skill and 14,795 to 19,159 with raw CLI calls.

## Part 3: Feedback

**What did you like about Flagsmith, and what would you improve?**

Liked: the CLI v2 made the whole product scriptable, and its built-in `--jq` let us keep an agent's context small without another dependency. Self-hosting with Experimentation is one compose file and one environment variable. Results come with lift, an interval and a chance to beat control, which was enough to gate a rollout on.

Got in the way:

- `srm_p_value` is always null for experiments whose variants have weight 0 on the flag, which is how the experiment rollout works. Two of our test agents refused to ship because the check never reported, so we compute it ourselves.
- Ending an experiment does not recompute its results, so the final scorecard misses the last traffic until someone refreshes once more.
- Right after experiments are replaced, the SDK keeps serving the old ones for a few seconds, so early visitors silently miss the new experiment.
- The self-hosted events URL differs from Cloud's, and an SDK pointed at the wrong one drops events with only a log line. A startup check would save people an afternoon.
- The CLI will not change a flag non-interactively without `--yes`, which is all or nothing. A dry-run that prints what would change would suit agents better.
- One results refresh per five minutes is fine for people and tight for automation; a webhook when results are recomputed would remove the polling.

Next: guardrail limits as a first-class field on an experiment metric, so tools like ours read them from Flagsmith instead of defining them.

## Screenshots for Track 1

The live server's Flagsmith dashboard is only reachable through an SSH tunnel. In Terminal:

```bash
ssh root@38.49.213.208 "docker exec flagr-flagr-1 cat /data/admin-login.txt"   # dashboard login
ssh -N -L 8020:127.0.0.1:8020 root@38.49.213.208                                 # leave running
```

Open http://localhost:8020, log in, go to project flagr-arena > Experiments > experiment #5
("Pricing: tier cards or usage slider"), and screenshot its results.
