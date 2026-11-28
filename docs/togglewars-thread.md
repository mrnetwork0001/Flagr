# Social thread

## Post 1

Built Flagr for Toggle Wars, the @getflagsmith experimentation hackathon by @WeMakeDevs_.

The idea: an agent can stop your experiment, but only a human can ship it.

- Flagsmith assigns variants, records exposures and computes results (real SDK, real CLI v2, self-hosted open source)
- A sentinel ends the experiment on control the moment a guardrail breaks
- An autopilot can only draft a rollout; both are a model working inside limits the code enforces
- The AI concierge under test is a live model: the flag picks the prompt, the guardrail is measured latency
- Shipping needs an operator token and Flagsmith's own results to agree

## Post 2

What surprised us: two honest reads of the same data can disagree.

At about 60 users per arm our live estimate said 98.7% chance to beat control. Flagsmith's scorecard said 93.7%. So the live read may draft a change, and only Flagsmith's number may confirm it. 180 visitors later Flagsmith said 99.3% and the gate opened.

## Post 3

Also in the repo: an Agent Skill that runs a whole Flagsmith experiment through the CLI in 13 commands and 659 tokens of output, and refuses to start or ship without a named human.
