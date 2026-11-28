# CLAUDE.md — Flagr Agent & Flagsmith CLI v2 Guide

Welcome to **Flagr** — the Autonomous Head-to-Head Product & AI Experimentation Arena, Bayesian War Room, and Flagsmith CLI v2 Autopilot built for **Toggle Wars: The Flagsmith Experimentation Hackathon**.

## Quick Commands
- `npm install` — Install dependencies
- `npm test` — Run the full Vitest verification suite (Flagsmith SDK evaluation, deterministic SHA-256 identity bucketing, segment overrides, Bayesian conjugate posteriors, SRM chi-square test, Flagsmith CLI v2 commands, and deterministic human governance gate)
- `npm run build` — Compile server TypeScript and bundle the React War Room & Storefront UI
- `npm run dev` — Start the Flagr Edge/Warehouse API + WebSocket server + UI on `http://localhost:4020`
- `npm run flagsmith:cli -- <args>` — Run Flagsmith CLI v2 commands against the active environment document
- `npm run simulate:cohort` — Simulate 240 realistic visitor sessions across all 3 multivariate experiments

## Agent Skill Integration
Always follow the token-efficiency and production-safety rules defined in:
- `skills/flagsmith-experiment-ops/SKILL.md`
- `flagsmith.json`
