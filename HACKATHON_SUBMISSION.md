# Toggle Wars: The Flagsmith Experimentation Hackathon — Submission Packet (`Flagr`)

## Project Title
**Flagr — Autonomous Head-to-Head Product & AI Experimentation Arena, Bayesian War Room & Flagsmith CLI v2 Autopilot**

## Primary Track
**Track 01: Test Something Real (\$2,000 Cash)**  
*(With built-in cross-track capabilities for Track 02: AI Agents & Feature Flags, Track 03: Open-Source Flagsmith, and Track 04: Flagsmith CLI v2 Agent Skills)*

## Tagline (One Line)
Put 3 live multivariate product & AI agent experiences head-to-head using Flagsmith Experimentation, compute real-time Bayesian posterior curves and Sample Ratio Mismatch ($\chi^2$) diagnostics from `flagsmith.trackEvent()` telemetry, autonomously isolate regressing variants via Flagsmith Kill-Switches, and govern 100% winner rollouts through a deterministic Human Change-Request Gate and Flagsmith CLI v2 Agent Skill.

---

## How Flagsmith Is Central (Would Stop Working Without Flagsmith)
1. **Multivariate Feature Flags + Remote Config Payloads (`src/flagsmith/defaultEnvironment.ts`):** Drives 3 live application surfaces (`exp_checkout_architecture`, `exp_pricing_packaging_engine`, `exp_ai_concierge_strategy`) with 8 distinct UI/agent variants and remote configuration JSON payloads.
2. **Deterministic Identity Hash Bucketing & Segment Overrides (`src/flagsmith/flagsmithClient.ts`):** Evaluates Flagsmith Segment Rules (`enterprise_high_seat_segment`, `vip_fast_track_checkout_segment`) against identity traits (`plan_tier`, `seat_count`, `vip_fast_track`, `geo_region`, `device_type`) before falling back to deterministic SHA-256 `(feature_id, identity_id)` percentage buckets.
3. **All 4 Flagsmith Experimentation Metric Aggregations (`flagsmith.trackEvent`):** Tracks real user outcomes across `OCCURRENCE` (`checkout_completed`, `plan_upgrade_completed`, `concierge_assisted_conversion`, `checkout_error_triggered`), `MEAN` (`order_revenue_usd`, `acv_committed_usd`, `response_latency_ms`), `SUM` (`order_revenue_usd`), and `COUNT` (`checkout_steps_interacted`).
4. **Flagsmith CLI v2 & Agent Skill (`skills/flagsmith-experiment-ops/SKILL.md` & `src/flagsmith/cliRunner.ts`):** Implements `flagsmith flag list/enable/disable`, `flagsmith evaluate <feature> --identity <id> --trait <k=v> --js --test`, `flagsmith environment document`, and `flagsmith api ... --method PATCH`.

---

## 🎬 3-Minute Demo Video Script

- **0:00 – 0:30 | The Problem & Live Storefront ("Test Something Real"):**  
  Open `http://localhost:4020` and switch to **Tab 2: Live Storefront & Variant Playground**. Show how switching between Flagsmith Identity Personas (e.g., *Alex Rivera* on Growth vs *Elena Rostova* on Enterprise 40 Seats vs *Marcus Vance* VIP Repeat Buyer) triggers real Flagsmith Segment Overrides (`enterprise_high_seat_segment`, `vip_fast_track_checkout_segment`) and deterministic hash bucketing across the 3 live experiments (`exp_checkout_architecture`, `exp_pricing_packaging_engine`, `exp_ai_concierge_strategy`). Click **Complete Purchase** and **Commit Annual Plan Upgrade** to fire live `flagsmith.trackEvent()` calls.
- **0:30 – 1:25 | Head-to-Head Bayesian Posterior War Room:**  
  Switch to **Tab 1: Bayesian Experimentation War Room**. Point out the live SVG **Bayesian Posterior Probability Density** curves, 95% Credible Intervals, Sample Ratio Mismatch (SRM) Chi-Square health badge ($p > 0.05$), and Segment Cohort breakdown. Click through the metric pills (`OCCURRENCE`, `MEAN`, `SUM`, `COUNT`, `GUARDRAIL`). Click **`+180 Cohort Visitors`** to simulate a wave of visitor sessions and watch `variant_a_ai_drawer` surpass the **95% Chance to Beat Control** threshold, causing `@flagr-autopilot` to draft Change Request **`CR-2041`**.
- **1:25 – 2:10 | Chaos Guardrail Breach & Autonomous Flagsmith Kill-Switch:**  
  Click **`Inject Variant B SLA Breach (Kill-Switch)`**. Show `variant_b_aggressive_upsell` on `exp_ai_concierge_strategy` spiking past the `850ms` response latency guardrail. Watch `@flagr-sentinel` immediately execute an autonomous Flagsmith 0% Kill-Switch (`AUTO_EXECUTED_GUARDRAIL`), isolating `variant_b_aggressive_upsell` to `0%` traffic and redistributing traffic to healthy variants.
- **2:10 – 2:40 | Adversarial Rogue-Agent Block & Deterministic Human Rollout:**  
  In the Governance panel on pending Change Request `CR-2041`, click **`Test Rogue AI Self-Approval (@flagr-autopilot)`**. Show the deterministic **`REJECTED_AGENT_SELF_APPROVAL`** security block refusing to let an AI agent promote its own 100% production change. Then click **`Approve as @operator-maya (100% Production Rollout)`** and watch `variant_a_ai_drawer` promote to `100%` traffic.
- **2:40 – 3:00 | Flagsmith CLI v2 Agent Skill & Verification Suite:**  
  Open **Tab 3: Flagsmith CLI v2 Skill & Environment Document Inspector**, run `flagsmith evaluate exp_checkout_architecture --identity usr_vip_fast_919 --trait vip_fast_track=true` and `flagsmith eval --js`, and flash `npm test` passing all 8 end-to-end verification suites.
