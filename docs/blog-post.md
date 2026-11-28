# An agent can stop your experiment. Only a human can ship it.

*What we learned building Flagr, a guardrail and sign-off layer on top of Flagsmith
Experimentation, for the Toggle Wars hackathon.*

## The question

Flagsmith Experimentation gives you the hard parts of an A/B test: it assigns variants, records
exposures, joins them to your conversion events and reports Bayesian results. The Flagsmith CLI v2
then makes all of that scriptable, which means a coding agent can drive it.

That raises a question the tooling does not answer for you: once an agent can operate your
experiments, what should it be allowed to do alone?

Our answer is that the two directions are not equal. Sending everyone back to control is always
safe. Sending everyone to a new variant is not. So in Flagr an agent may do the first by itself and
may only propose the second.

## What we built

Flagr sits beside a real Flagsmith instance (we used the open-source build, self-hosted in Docker).
A small storefront has three experiments running on it: a checkout redesign, a pricing page and an
AI concierge. Each arm's configuration is the flag value in Flagsmith, so the app renders whatever
Flagsmith returns.

Around that, three parts:

- **A sentinel.** It watches guardrail metrics such as response latency and error rate. When a
  variant breaches one, it ends the Flagsmith experiment on control. Near the limit a model
  decides whether to stop early; past it, the stop does not wait for anyone's opinion.
- **An autopilot.** When a variant looks like a winner, a model reads every metric and decides
  whether to draft a change request containing the exact CLI command that would roll it out. It
  changes nothing.

The concierge is the experiment we trust most, because nothing in it is scripted: each arm is a
different prompt to a live model, and the guardrail is the time the call actually took. To show
the sentinel a real regression we added a second flag whose value is a delay; while it is on, one
arm waits before every call and its answers time out for real.
- **An approval gate.** The command runs only if the approver holds an operator token, is not a
  known agent identity, and Flagsmith's own results agree.

## Two things that surprised us

**Our first version did not use Flagsmith at all.** It had a class named after the Flagsmith client
that did its own bucketing, and a "CLI" that parsed command strings. It demoed well and proved
nothing. Wiring in the official SDK and CLI surfaced things an imitation never could: results that
refresh on a five-minute budget, and a control arm that reports a different evaluation reason from
the other arms, which quietly broke our first sample-ratio check.

**Two honest statistical reads can disagree.** Flagsmith recomputes results at most once every five
minutes, so Flagr keeps its own live estimate of the same events in between. On our first run, at
about 60 identities per arm, our Beta-Binomial estimate gave a variant a 98.7% chance to beat
control. Flagsmith, which uses a normal approximation on relative lift, gave 93.7%. Neither is
wrong; they are different methods on a small sample. But it settled a design question: the live
read may draft a change and may trigger a stop, and only Flagsmith's number may confirm a rollout.
After another 180 visitors Flagsmith said 99.3% and the gate opened.

## The skill

We also packaged the workflow as an Agent Skill for the Flagsmith CLI. The lesson there was about
output, not instructions. An experiment's detail and results are each over a kilobyte of JSON, and
the environment document is close to ten. A helper script that filters each call with the CLI's
built-in `--jq` brought a whole experiment, from creating the flag to rolling out the winner, down
to 13 commands and 1,464 bytes of output, which the model counts as 659 tokens. One unfiltered
environment document is 6,602. The same script refuses to start or ship without a named
human, and refuses to ship when Flagsmith's results do not clear the bar.

## What it is not

The buyers in the demo are simulated, though their assignments and events are real Flagsmith
data and the concierge answers they receive are real model calls. The operator token is a shared secret on one machine, not single sign-on. And Experimentation
is in beta, so the details here are specific to Flagsmith 2.295.

The code, the skill and a one-command local setup are in the repository.
