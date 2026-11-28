# 🚩 Flagr — Autonomous Head-to-Head Product & AI Experimentation Arena, Bayesian War Room & Flagsmith CLI v2 Autopilot

> Built for **Toggle Wars: The Flagsmith Experimentation Hackathon** (WeMakeDevs × Flagsmith)  
> **Primary Track:** Track 01 — *Test Something Real* (\$2,000 Cash)  
> **Embedded Cross-Track Capabilities:** Track 02 (*AI Agents & Feature Flags*), Track 03 (*Open-Source Self-Hosted Flagsmith*), and Track 04 (*Flagsmith CLI v2 Agent Skills*)

---

## 🎯 The Problem & Why Flagr Exists

Engineering teams ship feature flags every day, yet **90% of A/B tests either stall in manual spreadsheet analysis or quietly degrade production SLAs** before a human notices. Worse, giving autonomous AI coding agents raw production write access to feature flags without statistical verification or human change-request guardrails risks catastrophic 100% traffic outages.

**Flagr** solves both problems by pairing a **Live Feature-Flagged SaaS & AI Commerce Storefront** (*"Test Something Real"*) with a **Bayesian Experimentation War Room**, an **Autonomous Guardrail Circuit-Breaker Sentinel (`@flagr-sentinel`)**, a **Bayesian Traffic Autopilot (`@flagr-autopilot`)**, and a **Token-Efficient Flagsmith CLI v2 Agent Skill** governed by a **Deterministic Human Change-Request Gate**.

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    subgraph Storefront["1. Live Feature-Flagged Storefront ('Test Something Real')"]
        Visitor["Visitor Identity + Traits\n(plan_tier, geo_region, seat_count, vip_fast_track)"]
        Exp1["exp_checkout_architecture\n(34% Control | 33% AI Drawer | 33% 1-Click Trust)"]
        Exp2["exp_pricing_packaging_engine\n(50% Static 3-Tier | 50% Usage ROI Slider + Enterprise Segment)"]
        Exp3["exp_ai_concierge_strategy\n(34% Generic RAG | 33% Spec Matrix | 33% Upsell Reasoner)"]
    end

    subgraph FlagsmithCore["2. Flagsmith SDK, Edge v1 & Local Evaluation Engine"]
        EnvDoc["flagsmith-environment-document.json\n(/api/v1/environment-document/)"]
        SegmentEval["Flagsmith Segment Override Evaluator\n(enterprise_high_seat_segment, vip_fast_track_checkout_segment)"]
        HashBucket["Deterministic SHA-256 Identity Bucketing\n(0.00% .. 99.99% Reproducible Split)"]
        TrackEvent["Native SDK Event Ingestion\nflagsmith.trackEvent(metric, { value })"]
    end

    subgraph BayesianEngine["3. Bayesian Statistical Engine & SRM Diagnostics"]
        Metrics["4 Flagsmith Metric Aggregations\nOCCURRENCE | COUNT | SUM | MEAN"]
        MonteCarlo["Conjugate Beta-Binomial & Normal Posteriors\n(4,500 Deterministic Monte Carlo Draws/Arm)"]
        SRM["Sample Ratio Mismatch (SRM)\nPearson Chi-Square Goodness-of-Fit Test"]
    end

    subgraph Governance["4. AI Autopilot, CLI v2 Skill & Human Governance Gate"]
        Sentinel["@flagr-sentinel (Autonomous Kill-Switch)\nZeroes out variant on Guardrail SLA Breach (>850ms / >4.5% err)"]
        Autopilot["@flagr-autopilot (Bayesian Winner Detector)\nDrafts CR-XXXX when Chance-to-Beat-Control >= 95%"]
        HumanGate["Deterministic Human Change-Request Gate\nBlocks AI Self-Approval (REJECTED_AGENT_SELF_APPROVAL)\nRequires @operator-maya Sign-Off for 100% Rollout"]
        CLISkill["Flagsmith CLI v2 Agent Skill\n(flagsmith evaluate --identity --trait --js --test)"]
    end

    Visitor --> SegmentEval
    SegmentEval --> HashBucket
    EnvDoc --> SegmentEval
    HashBucket --> Exp1 & Exp2 & Exp3
    Exp1 & Exp2 & Exp3 --> TrackEvent
    TrackEvent --> Metrics
    Metrics --> MonteCarlo & SRM
    MonteCarlo & SRM --> Sentinel & Autopilot
    Sentinel -->|Immediate 0% Isolation| EnvDoc
    Autopilot -->|Drafts CR-XXXX| HumanGate
    HumanGate -->|Approved PATCH 100%| CLISkill
    CLISkill --> EnvDoc
```

---

## 🧪 Three Real Multivariate Experiments Running Head-to-Head

### 1. `exp_checkout_architecture` (3-Way Multivariate Split: `34% / 33% / 33%` + VIP Segment Override)
- **Hypothesis:** Replacing the 3-Step Form Checkout (`control_three_step`) with an AI-Guided Express Slide-Over Drawer (`variant_a_ai_drawer`) or 1-Click Social-Proof Pay (`variant_b_one_click_trust`) increases `checkout_completed` conversion rate by $\ge 18\%$ and mean `order_revenue_usd` (AOV) by $\ge 12\%$ while keeping `checkout_error_triggered` below the $4.5\%$ guardrail.
- **Flagsmith Segment Override:** `vip_fast_track_checkout_segment` routes identities with `trait.vip_fast_track == true` directly to `variant_a_ai_drawer`.
- **Tracked Flagsmith Metrics (`flagsmith.trackEvent`):**
  - `checkout_completed` (**OCCURRENCE** — Primary conversion rate %)
  - `order_revenue_usd` (**MEAN** & **SUM** — Average Order Value \$ and Total Gross Revenue \$)
  - `checkout_steps_interacted` (**COUNT** — Micro-step engagement count per identity)
  - `checkout_error_triggered` (**OCCURRENCE** — Guardrail metric, threshold $\le 4.5\%$)

### 2. `exp_pricing_packaging_engine` (2-Way Multivariate Split: `50% / 50%` + Enterprise High-Seat Segment)
- **Hypothesis:** Presenting an interactive Usage-Anchored ROI Calculator (`variant_usage_slider`) instead of Static 3-Tier Cards (`control_tier_cards`) increases self-serve `plan_upgrade_completed` conversion rate and lifts mean committed Annual Contract Value (`acv_committed_usd`).
- **Flagsmith Segment Override:** `enterprise_high_seat_segment` routes identities matching `plan_tier == "enterprise"` AND `seat_count >= 25` directly to `variant_usage_slider`.
- **Tracked Flagsmith Metrics:**
  - `plan_upgrade_completed` (**OCCURRENCE** — Primary conversion rate %)
  - `acv_committed_usd` (**MEAN** — Committed Annual Contract Value \$)

### 3. `exp_ai_concierge_strategy` (3-Way AI Agent Routing & Latency Guardrail Experiment: `34% / 33% / 33%`)
- **Hypothesis:** Routing buyer architecture queries through a deterministic Spec-Matrix Architect Agent (`variant_a_spec_matrix`) vs Baseline Generic RAG (`control_generic_rag`) vs Heavy Multi-Step Upsell Agent (`variant_b_aggressive_upsell`) maximizes `concierge_assisted_conversion` while respecting the hard `response_latency_ms <= 850ms` (**MEAN**) and `concierge_timeout_or_error <= 4.5%` (**OCCURRENCE**) guardrails.
- **Autonomous Kill-Switch Proof:** When `variant_b_aggressive_upsell` suffers a latency spike ($> 1,100\text{ms}$), `@flagr-sentinel` automatically detects the guardrail violation and shifts `variant_b_aggressive_upsell` to `0%` traffic allocation via Flagsmith CLI v2.

---

## 📊 Mathematical & Statistical Rigor (No Hardcoded Win Bars)

1. **Binary Occurrence Metrics (`OCCURRENCE`):**
   - Uses an exact **Beta-Binomial Conjugate Posterior** $\theta_i \sim \text{Beta}(1 + k_i, 1 + n_i - k_i)$ with a seeded deterministic Marsaglia-Tsang Monte Carlo sampler ($4,500$ draws per variant arm) to compute:
     - **Chance to Beat Control (%)**: $P(\theta_{\text{variant}} > \theta_{\text{control}})$
     - **Chance to Beat All (%)**: $P(\theta_i = \max_j \theta_j)$
     - **Expected Relative Lift (%)**: $\mathbb{E}\left[\frac{\theta_v - \theta_c}{\theta_c}\right]$
     - **95% Bayesian Credible Interval**: $[Q_{2.5\%}, Q_{97.5\%}]$
     - **Expected Loss (Risk)** & **33-point Gaussian KDE Posterior Density Curve** for live SVG chart rendering.
2. **Continuous Revenue & Latency Metrics (`MEAN`, `SUM`, `COUNT`):**
   - Uses online sample variance and standard error $SE_i = s_i / \sqrt{n_i}$ to sample posterior mean distributions while respecting directional polarity (`INCREASE` for revenue/AOV vs `DECREASE` for latency/error rates).
3. **Sample Ratio Mismatch (SRM) Chi-Square Diagnostic ($\chi^2$):**
   - Runs a continuous Pearson $\chi^2 = \sum \frac{(O_i - E_i)^2}{E_i}$ goodness-of-fit test comparing observed hash-bucketed exposures against Flagsmith's configured multivariate weights ($p < 0.005$ blocks promotion and flags an SRM alert).

---

## 🚀 Quick Start (Zero-Config One-Command Launch)

### Prerequisites
- Node.js `v20+` and `npm`

### 1. Install, Verify & Launch
```bash
git clone https://github.com/NetLayerLabs/Flagr.git
cd Flagr
npm install
npm test
npm run build
npm run dev
```
Open **[http://localhost:4020](http://localhost:4020)** in your browser:
- **Tab 1 — Bayesian Experimentation War Room:** Inspect live posterior density curves, click **`+180 Cohort Visitors`** to reach $\ge 95\%$ Bayesian significance, click **`Inject Variant B SLA Breach (Kill-Switch)`** to watch `@flagr-sentinel` zero out a regressing variant, click **`Test Rogue AI Self-Approval`** to verify the `REJECTED_AGENT_SELF_APPROVAL` safety gate, and click **`Approve as @operator-maya`** to promote the winning variant to 100% production traffic.
- **Tab 2 — Live Storefront & Variant Playground:** Switch between 5 Flagsmith Identity Personas (including Enterprise & VIP Segment Overrides), preview all 8 multivariate UI variants head-to-head, and click purchase/upgrade buttons to fire real `flagsmith.trackEvent()` calls.
- **Tab 3 — Flagsmith CLI v2 Skill & Environment Document Inspector:** Run `flagsmith flag list`, `flagsmith evaluate ... --identity --trait --js --test`, and `flagsmith environment document` live in the browser or from your terminal.

---

## 🛠️ Using the Packaged Flagsmith CLI v2 Agent Skill (Track 04)

Run Flagsmith CLI v2 commands directly from your terminal or inside Claude Code / Antigravity using [`skills/flagsmith-experiment-ops/SKILL.md`](file:///Users/mrnetwork/Flagr/skills/flagsmith-experiment-ops/SKILL.md):

```bash
# List all environment flags and multivariate percentage splits
npm run flagsmith:cli -- flag list

# Evaluate a multivariate flag for a specific identity and traits
npm run flagsmith:cli -- evaluate exp_checkout_architecture \
  --identity usr_vip_fast_919 \
  --trait vip_fast_track=true \
  --trait plan_tier=growth

# Hydrate frontend SDK state (--js)
npm run flagsmith:cli -- eval --identity usr_growth_na_804 --trait plan_tier=growth --js

# Run a CI/CD pre-deploy flag assertion (--test returns non-zero exit code if disabled)
npm run flagsmith:cli -- evaluate guardrail_kill_switch_protection --identity ci_runner --test

# Export the Flagsmith local evaluation environment document
npm run flagsmith:cli -- environment document
```

---

## 🐳 Optional: Run with Self-Hosted Open-Source Flagsmith (Track 03)

To spin up an open-source self-hosted Flagsmith instance (`flagsmith/flagsmith:latest` + Postgres) on `http://localhost:8000`:

```bash
docker compose -f docker-compose.flagsmith.yml up -d
```

---

## 📁 Repository Structure

```text
Flagr/
├── flagsmith.json                             # Flagsmith CLI v2 project & environment config
├── .mcp.json                                  # Official Flagsmith MCP Server + Flagr bridge config
├── docker-compose.flagsmith.yml               # Open-Source Self-Hosted Flagsmith Docker stack
├── skills/
│   └── flagsmith-experiment-ops/
│       └── SKILL.md                           # Token-efficient Flagsmith CLI v2 Agent Skill (Track 04)
├── src/
│   ├── index.ts                               # HTTP + WebSocket + Flagsmith Edge v1 Protocol Server
│   ├── flagsmith/
│   │   ├── types.ts                           # Flagsmith Environment Document, Metric & CR schemas
│   │   ├── defaultEnvironment.ts              # 3 multivariate experiments, segments & metrics
│   │   ├── flagsmithClient.ts                 # Deterministic SHA-256 bucketing, segments & trackEvent()
│   │   └── cliRunner.ts                       # Flagsmith CLI v2 command parser & executor
│   ├── bayesian/
│   │   └── bayesianEngine.ts                  # Conjugate Beta/Normal Monte Carlo & SRM Chi-Square engine
│   ├── governance/
│   │   └── changeRequestGate.ts               # @flagr-autopilot, @flagr-sentinel & Human CR Gate
│   └── simulator/
│       └── cohortSimulator.ts                 # Realistic persona traffic generator & SLA chaos injector
├── ui/
│   ├── App.tsx                                # Bayesian War Room, Governance Panel & CLI v2 Terminal
│   └── components/
│       ├── PosteriorChart.tsx                 # Live SVG Bayesian Posterior Density distribution chart
│       └── StorefrontArena.tsx                # Interactive 3-experiment SaaS/Commerce Storefront
├── scripts/
│   ├── flagsmith-cli.ts                       # CLI v2 terminal entrypoint
│   └── simulate-cohort.ts                     # Headless cohort simulation & Bayesian report printer
└── tests/
    └── flagr.test.ts                          # End-to-end Vitest verification suite
```
