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
