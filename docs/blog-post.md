# Building an Autonomous Bayesian Experimentation Arena & Human-Gated Kill-Switch Autopilot with Flagsmith

*How we paired Flagsmith Multivariate Feature Flags, `flagsmith.trackEvent()`, Conjugate Bayesian Monte Carlo Posteriors, and a Token-Efficient Flagsmith CLI v2 Agent Skill to build **Flagr** for Toggle Wars.*

---

## 1. Why Feature Flags Need Autonomous Defense + Human-Gated Rollouts

Most engineering teams treat feature flags and A/B tests as two separate worlds:
1. Developers wrap new code in a boolean flag (`if (flagsmith.hasFeature('new_checkout'))`).
2. Product managers wait two weeks for a BI dashboard refresh to see whether conversion went up or down.
3. Meanwhile, if a new variant silently degrades p95 latency or spikes payment validation errors at 2:00 AM, no one notices until customer support tickets flood in.

With the arrival of **Flagsmith Native Experimentation**, **Flagsmith CLI v2**, and **AI Coding Agents**, we wanted to answer a fundamental architectural question:

> *How do you let AI agents autonomously monitor multivariate experiments, isolate regressing variants in milliseconds, and prepare 100% winner rollouts—without ever giving an AI agent unchecked permission to mutate 100% of production traffic on its own?*

That question led us to build **Flagr**.

---

## 2. Three Real Multivariate Experiments Running Head-to-Head

Rather than building a toy demo that toggles a button color, Flagr runs **three live multivariate feature-flagged product surfaces** backed by real backend execution pipelines (`/api/commerce/checkout`, `/api/commerce/pricing-quote`, `/api/commerce/ai-concierge`):

1. **`exp_checkout_architecture` (34% / 33% / 33% + VIP Segment Override):**
   - **Control (`control_three_step`):** Classic 3-step sequential shipping $\rightarrow$ billing $\rightarrow$ review form.
   - **Variant A (`variant_a_ai_drawer`):** Single-pass Express Slide-Over Drawer with 1-tap identity autofill and a 12% AI Smart-Bundle discount (`dynamic_bundle_discount_pct: 12`).
   - **Variant B (`variant_b_one_click_trust`):** 1-Click cryptographic wallet checkout with live peer cohort social proof and a 99.99% SLA warranty badge.
   - **Flagsmith Segment Rule:** Identities matching `vip_fast_track == true` bypass the default percentage split via `vip_fast_track_checkout_segment`.

2. **`exp_pricing_packaging_engine` (50% / 50% + Enterprise Seat Segment Override):**
   - **Control (`control_tier_cards`):** Static Starter (\$49), Growth (\$149), and Enterprise (\$499) cards.
   - **Variant A (`variant_usage_slider`):** Interactive Usage-Anchored ROI Calculator that computes estimated engineering hours saved and annual contract value (`acv_committed_usd`).
   - **Flagsmith Segment Rule:** `enterprise_high_seat_segment` routes identities with `plan_tier == "enterprise"` AND `seat_count >= 25` directly to the Usage-Anchored ROI Calculator.

3. **`exp_ai_concierge_strategy` (34% / 33% / 33% + Hard Latency Guardrail):**
   - Puts Baseline Generic RAG (`control_generic_rag`) against a deterministic Spec-Matrix Architect Agent (`variant_a_spec_matrix`) and a Heavy Multi-Step Upsell Reasoner (`variant_b_aggressive_upsell`), monitored against a hard `response_latency_ms <= 850ms` guardrail.

---

## 3. Inside the Bayesian Posterior & Sample Ratio Mismatch ($\chi^2$) Engine

Every exposure and `flagsmith.trackEvent(metricName, { value })` call streams into Flagr's statistical engine (`src/bayesian/bayesianEngine.ts`), supporting all four Flagsmith Metric aggregations:
- **`OCCURRENCE`:** Binary conversion per unique exposed identity, modeled with an exact **Beta-Binomial Conjugate Posterior** $\theta_i \sim \text{Beta}(1 + k_i, 1 + n_i - k_i)$.
- **`MEAN` & `SUM`:** Continuous revenue and latency metrics (`order_revenue_usd`, `acv_committed_usd`, `response_latency_ms`), modeled via online variance accumulation and normal posterior sampling.
- **`COUNT`:** Micro-step interaction count per exposed identity (`checkout_steps_interacted`).

Using a seeded deterministic Marsaglia-Tsang Gamma/Beta Monte Carlo sampler ($4,500$ draws per variant arm), Flagr computes:
- **Chance to Beat Control (%)** & **Chance to Beat All (%)**
- **Expected Relative Lift (%)** & **Expected Loss**
- **95% Bayesian Credible Intervals** & **33-point Gaussian KDE Posterior Density Curves**
- **Sample Ratio Mismatch (SRM) Pearson $\chi^2$ Test:** Continuously verifies that observed hash-bucketed traffic matches Flagsmith's configured multivariate weights ($p < 0.005$ blocks promotion).

---

## 4. Asymmetric AI Governance: Autonomous Defense, Human-Gated Promotion

Flagr introduces an asymmetric governance model (`src/governance/changeRequestGate.ts`):
- **Autonomous Defensive Kill-Switch (`@flagr-sentinel`):** When `variant_b_aggressive_upsell` spikes above the `850ms` latency SLA guardrail, `@flagr-sentinel` immediately zeroes out `variant_b_aggressive_upsell` (`0%` allocation) and redistributes traffic across healthy variants.
- **Human-Gated Offensive Rollout (`@flagr-autopilot`):** When `variant_a_ai_drawer` reaches $\ge 95\%$ Bayesian Chance to Beat Control with clean SRM, `@flagr-autopilot` drafts Change Request `CR-2041` containing the exact Flagsmith CLI v2 promotion command.
- **Deterministic Rogue-Agent Block:** Any attempt by an AI agent (`@flagr-autopilot`, `claude-code`, `codex`) to approve `CR-2041` is deterministically rejected with `HTTP 403 REJECTED_AGENT_SELF_APPROVAL`. Only a verified human operator (`@operator-maya`) can sign off on 100% production promotion.
