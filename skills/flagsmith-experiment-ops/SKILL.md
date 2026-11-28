---
name: flagsmith-experiment-ops
description: Token-efficient, production-safe Flagsmith CLI v2 Agent Skill for multivariate A/B/n experimentation, local environment document caching, identity/trait evaluation, CI assertions, and human-gated rollout promotion.
---

# 🚩 Flagsmith CLI v2 Experimentation & Safe Rollout Agent Skill

Use this skill whenever an AI coding agent (Claude Code, Antigravity, Cursor, Codex) needs to inspect, evaluate, test, or update **Flagsmith** feature flags and multivariate experiments via the **Flagsmith CLI v2** (`flagsmith`).

## 1. Token Efficiency Rules (Minimize Context Bloat)
1. **Never dump full unparsed REST payloads into the LLM context window.**
   - Use `flagsmith flag list` (compact tabular view) or `flagsmith flag list --json` piped through compact field selection first.
2. **Evaluate Specific Features instead of Full Identity Dumps:**
   - Prefer targeted single-flag evaluation:
     ```bash
     flagsmith evaluate <feature_name> --identity <user_id> --trait <key=value>
     ```
   - Only use `flagsmith eval --js` when generating a static frontend SDK hydration bundle.
3. **Cache the Local Evaluation Document:**
   - Pull `.flagr-state/flagsmith-environment-document.json` once via `flagsmith environment document` to verify segment priorities and multivariate allocation weights without repeated network round-trips.

## 2. Creative Flagsmith CLI v2 Workflows

### A. Verify Segment Overrides & Deterministic Hash Buckets Before Code Rollout
Before shipping a multivariate feature flag or segment rule, verify both default hash-bucketed identities and segment-targeted identities from the terminal:
```bash
# 1. Verify standard multivariate bucket allocation
npx tsx scripts/flagsmith-cli.ts evaluate exp_checkout_architecture \
  --identity usr_growth_na_804 \
  --trait plan_tier=growth \
  --trait geo_region=NA

# 2. Verify VIP segment override (vip_fast_track_checkout_segment)
npx tsx scripts/flagsmith-cli.ts evaluate exp_checkout_architecture \
  --identity usr_vip_fast_919 \
  --trait vip_fast_track=true

# 3. Verify Enterprise High-Seat segment override (seat_count >= 25)
npx tsx scripts/flagsmith-cli.ts evaluate exp_pricing_packaging_engine \
  --identity usr_enterprise_eu_42 \
  --trait plan_tier=enterprise \
  --trait seat_count=40
```

### B. CI/CD Pre-Deploy Guardrail Assertion (`--test`)
Gate deployments in CI by asserting critical safety circuit breakers are enabled (`exit code 0` when enabled, `exit code 1` when disabled):
```bash
npx tsx scripts/flagsmith-cli.ts evaluate guardrail_kill_switch_protection \
  --identity ci_pipeline_probe \
  --test
```

### C. Hydrate Frontend SDK State at Build Time (`--js`)
Eliminate client-side flag flicker (FOUC) by pre-evaluating flags into a static JSON hydration payload:
```bash
npx tsx scripts/flagsmith-cli.ts eval --identity ssr_bootstrap_user --trait plan_tier=growth --js
```

## 3. Production Safety & Governance Guardrails (Mandatory)
1. **Emergency Kill-Switches Are Allowed Autonomously:**
   - If a variant breaches an operational SLA guardrail (e.g., error rate > 4.5% or latency > 850ms), an agent may immediately isolate the regressing variant to `0%` weight or run `flagsmith flag disable <feature_name>`.
2. **Never Self-Approve 100% Production Winner Promotions:**
   - When an experiment reaches $\ge 95\%$ Bayesian Chance to Beat Control with clean Sample Ratio Mismatch (SRM $p > 0.005$), draft a Change Request (`CR-XXXX`) containing the exact `flagsmith api ... --method PATCH` command.
   - **Strict Rule:** AI agents (`@flagr-autopilot`, `@flagr-sentinel`, `@flagr-agent-*`) are deterministically blocked (`REJECTED_AGENT_SELF_APPROVAL`) from approving their own production rollout promotions. Always request sign-off from a human operator (`@operator-maya`).
