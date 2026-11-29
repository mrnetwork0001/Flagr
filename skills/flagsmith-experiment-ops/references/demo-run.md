# Demo run: one experiment, start to finish

A recorded run of the whole workflow in `SKILL.md` against a self-hosted, open-source Flagsmith
2.295.2 with CLI v2.0.0, on a scratch flag that was deleted afterwards. The approver name is a
placeholder: in a real run it is whoever the agent asked.

## What it costs

Token counts are real, not estimates: each file was sent to `claude-opus-5` through Claude Code
and the prompt tokens read back from the API's usage report, minus the same reading for an empty
prompt. Other models tokenize differently. Bytes divided by four, the usual rule of thumb,
undercounts this material by about half.

| | Bytes | Tokens |
| --- | ---: | ---: |
| Skill name and description, in context for every session | 409 | 154 |
| `SKILL.md`, loaded when the skill is used | 6,229 | 2,417 |
| `references/api.md`, loaded only if a step fails | 6,279 | 2,570 |
| `scripts/fsx.sh`, executed, never loaded | 19,324 | 0 |
| Output of all 13 commands in the transcript below | 1,464 | 659 |

The same reads without the helper, on the same instance:

| Read | Through `fsx.sh` | Raw `flagsmith api` |
| --- | ---: | ---: |
| One experiment's state and split | 171 tokens | 1,419 tokens |
| One experiment's results | 638 tokens | 1,680 tokens |
| `flagsmith environment document` | not needed | 6,602 tokens |

## Measured agent runs

Seven headless Claude Code sessions were given the same task on a scratch flag in a local
Flagsmith 2.295.2: create the flag, two metrics and the experiment, start it, send 300 visitors,
read the results and roll out the winner. The operator's approval was part of the prompt. Four
sessions had this skill; three had the same instructions and rules with raw CLI calls in place of
`fsx.sh`. Everything they created was deleted afterwards.

| Run | Model | Tool calls | Failed calls | Tokens of command output | Output tokens | List price | Ended with |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Skill 1 | claude-opus-5 | 29 | 9 | 5,303 | 9,799 | $0.74 | bold at 100% |
| Skill 2 | claude-opus-5 | 19 | 0 | 3,481 | 5,423 | $0.44 | bold at 100% |
| Skill 3 | claude-opus-5 | 12 | 0 | 880 | 3,931 | $0.30 | bold at 100% |
| Skill 4 | claude-haiku-5-5 | 14 | 0 | 2,037 | 5,904 | $0.01 | not rolled out |
| Raw CLI 1 | claude-opus-5 | 48 | 5 | 14,795 | 18,029 | $1.53 | bold at 100% |
| Raw CLI 2 | claude-opus-5 | 32 | 1 | 18,020 | 15,354 | $1.29 | not rolled out |
| Raw CLI 3 | claude-opus-5 | 29 | 1 | 19,159 | 13,997 | $1.10 | bold at 100% |

What to take from seven runs, and what not to:

- On the same model, the skill runs put 880 to 5,303 tokens of command output into context and
  the raw-CLI runs 14,795 to 19,159. Three runs a side is a direction, not a benchmark.
- Skill run 1's nine failures were the local Flagsmith timing out under load, not the skill. It
  retried and finished.
- Two runs stopped before the rollout for the same reason: Flagsmith reports no sample ratio
  p-value for these experiments, and both agents refused to treat a missing check as a pass. That
  was correct behaviour on a real gap. `fsx.sh` now makes the check itself (see `references/api.md`),
  so the skill no longer waits on a value Flagsmith never fills in.

## Re-run after the helper changed (2026-11-29)

The whole workflow was run again from a fresh public clone against the same local instance, on a
scratch flag that was deleted afterwards, with the repository owner's approval recorded for `start`
and `ship`. Setup, both refusals without an approver, the split check (12/7/11 over 30
identities), results with the helper's own sample-ratio check (`sample_ratio=ok (chi2 2.6)`), a
rollout refused on the evidence (50.4% for the weaker variant) and the rollout of the winner at
99% all behaved as documented.

## Transcript

Each command is followed by its output, exit code and output size. This was recorded before three
lines of `fsx.sh` output changed: `preflight` now prints `auth: master credential at ...` and
`warehouse: postgres (connected)`, and the results header now ends `sample_ratio=ok (chi2 ...)`
instead of `sample_ratio_p=not reported`.

```text
$ fsx.sh preflight
cli: flagsmith version v2.0.0
auth: master key at http://localhost:8000
project: flagr-arena (#1)  environment: Production (WKaLr4opUq3tR2dQnck7C9)
warehouse: connected
# exit 0, 168 bytes

$ fsx.sh flag skill_demo_cta "Start free trial" "bold=Start building now" "calm=Try it free"
created flag skill_demo_cta
flag skill_demo_cta #7 enabled=true variants: bold#9 calm#10
# exit 0, 88 bytes

$ fsx.sh metric "Skill demo signup rate" skill_demo_signup occurrence up
created metric m15: occurrence of skill_demo_signup (up is better)
# exit 0, 66 bytes

$ fsx.sh metric "Skill demo error rate" skill_demo_error occurrence down
created metric m16: occurrence of skill_demo_error (down is better)
# exit 0, 67 bytes

$ fsx.sh experiment skill_demo_cta "Skill demo: CTA copy" "A more direct call to action lifts signups without raising errors" bold=33,calm=33 m15:increase,m16:not_increase
created experiment 6 on skill_demo_cta: control 34%, bold=33,calm=33. NOT started.
starting locks the flag and begins splitting traffic: fsx.sh start 6 --approved-by <human>
# exit 0, 173 bytes

$ fsx.sh start 6
fsx: this changes what users are served. Ask a human, then pass --approved-by <their name>.
# exit 1, 91 bytes

$ fsx.sh start 6 --approved-by "Maya (demo run, scratch flag)"
experiment 6 is running on skill_demo_cta (started by Maya (demo run, scratch flag))
# exit 0, 84 bytes

$ fsx.sh verify skill_demo_cta 30
split over 30 identities: bold=13 calm=10 control=7
# exit 0, 51 bytes

# (the application sends traffic here: 300 identities through the SDK)

$ fsx.sh results 6 --refresh
as_of 2026-11-28T12:12:13.328645Z final=false sample_ratio_p=not reported
m15: bold n=105 mean=0.514, calm n=110 mean=0.136, control n=85 mean=0.2 => bold lift 157.1% [37.1, 277.2] win 99.5%; calm lift -31.8% [-75.3, 11.6] win 7.6%
m16: bold n=105 mean=0, calm n=110 mean=0, control n=85 mean=0.012 => bold collecting data; calm collecting data
# exit 0, 344 bytes

$ fsx.sh ship 6 calm --approved-by "Maya (demo run, scratch flag)"
fsx: not shipped: Flagsmith gives calm a 7.6% chance to beat control, below 95%
# exit 1, 79 bytes

$ fsx.sh ship 6 bold
fsx: this changes what users are served. Ask a human, then pass --approved-by <their name>.
# exit 1, 91 bytes

$ fsx.sh ship 6 bold --approved-by "Maya (demo run, scratch flag)"
experiment 6 completed: bold is served to 100% on skill_demo_cta. Flagsmith win 99.5%. Approved by Maya (demo run, scratch flag).
# exit 0, 129 bytes

$ fsx.sh verify skill_demo_cta 10
split over 10 identities: bold=10
# exit 0, 33 bytes
```

## What the run shows

- **The whole job.** Flag, metrics, experiment, start, split check, results and rollout, with no
  dashboard step and no hand-written JSON.
- **Two refusals to start or ship without a human.** `start` and `ship` exit 1 until
  `--approved-by` is given.
- **One refusal on the evidence.** Even with an approver, `ship 6 calm` is refused because
  Flagsmith's own results give that variant a 7.6% chance to beat control.
- **The rollout is real.** After `ship 6 bold`, ten fresh identities all evaluate to `bold`.
