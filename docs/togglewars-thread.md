# Toggle Wars: Social Announcement Thread (`Flagr`)

## Post 1 (Main Launch Tweet / X Post)
Just built **Flagr** for Toggle Wars: The @getflagsmith Experimentation Hackathon by @WeMakeDevs_! 🚩⚡

Instead of guessing which product or AI agent variant wins, Flagr runs 3 live multivariate experiments head-to-head:
- Deterministic SHA-256 identity bucketing + Flagsmith Segment Overrides
- All 4 `flagsmith.trackEvent()` metric aggregations (`OCCURRENCE`, `MEAN`, `SUM`, `COUNT`)
- Live Bayesian Monte Carlo posterior curves + Sample Ratio Mismatch ($\chi^2$) checks
- `@flagr-sentinel` autonomous 0% Kill-Switch on SLA breaches (>850ms latency)
- Token-efficient Flagsmith CLI v2 Agent Skill + deterministic Human Change-Request Gate (`REJECTED_AGENT_SELF_APPROVAL`)

## Post 2 (Architecture & CLI v2 Skill Highlight)
Why we paired Flagsmith CLI v2 with an asymmetric Human Governance Gate:
1. `@flagr-sentinel` can DEFENSIVELY isolate a regressing variant to `0%` weight the moment p95 latency or payment errors breach guardrails.
2. `@flagr-autopilot` drafts a 100% Rollout Change Request (`CR-2041`) when Bayesian win probability hits $\ge 95\%$, but is strictly blocked from self-approving production rollouts until a human operator (`@operator-maya`) signs off.
