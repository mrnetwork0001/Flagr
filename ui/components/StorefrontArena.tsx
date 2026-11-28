import React, { useState, useEffect } from 'react';
import {
  FlagsmithEvaluatedFlag,
  ExperimentBayesianReport,
} from '../../src/flagsmith/types';
import {
  Sparkles,
  ShoppingCart,
  ShieldCheck,
  Zap,
  Sliders,
  Bot,
  AlertTriangle,
  CheckCircle2,
  UserCheck,
  Hash,
  Layers,
  ArrowRight,
} from 'lucide-react';

interface StorefrontArenaProps {
  reports: ExperimentBayesianReport[];
  onTrackEvent: (
    eventName: string,
    identityId: string,
    traits: Record<string, string | number | boolean>,
    value: number,
    featureName: string
  ) => Promise<void>;
  onEvaluateIdentity: (
    identityId: string,
    traits: Record<string, string | number | boolean>
  ) => Promise<FlagsmithEvaluatedFlag[]>;
}

interface PersonaPreset {
  id: string;
  label: string;
  badge: string;
  traits: Record<string, string | number | boolean>;
  note: string;
}

const PERSONA_PRESETS: PersonaPreset[] = [
  {
    id: 'usr_growth_na_804',
    label: 'Alex Rivera (Growth Tier)',
    badge: 'Multivariate Bucket 1',
    traits: {
      plan_tier: 'growth',
      geo_region: 'NA',
      device_type: 'desktop',
      seat_count: 12,
      vip_fast_track: false,
    },
    note: 'Standard hash-bucketed visitor evaluated via Flagsmith multivariate percentage split.',
  },
  {
    id: 'usr_enterprise_eu_42',
    label: 'Elena Rostova (Enterprise 40 Seats)',
    badge: 'Segment Override: Enterprise >= 25',
    traits: {
      plan_tier: 'enterprise',
      geo_region: 'EU',
      device_type: 'desktop',
      seat_count: 40,
      vip_fast_track: false,
    },
    note: 'Triggers Flagsmith Segment Override "enterprise_high_seat_segment" on Pricing Engine.',
  },
  {
    id: 'usr_vip_fast_919',
    label: 'Marcus Vance (VIP Repeat Buyer)',
    badge: 'Segment Override: VIP Fast-Track',
    traits: {
      plan_tier: 'growth',
      geo_region: 'NA',
      device_type: 'mobile',
      seat_count: 15,
      vip_fast_track: true,
    },
    note: 'Triggers Flagsmith Segment Override "vip_fast_track_checkout_segment" -> AI Express Drawer.',
  },
  {
    id: 'usr_starter_apac_107',
    label: 'Kenji Sato (Starter Dev)',
    badge: 'Multivariate Bucket 2',
    traits: {
      plan_tier: 'starter',
      geo_region: 'APAC',
      device_type: 'desktop',
      seat_count: 3,
      vip_fast_track: false,
    },
    note: 'Deterministic SHA-256 identity bucket allocation across all 3 experiments.',
  },
  {
    id: 'usr_growth_eu_512',
    label: 'Sophie Laurent (Mobile Buyer)',
    badge: 'Multivariate Bucket 3',
    traits: {
      plan_tier: 'growth',
      geo_region: 'EU',
      device_type: 'mobile',
      seat_count: 9,
      vip_fast_track: false,
    },
    note: 'Evaluates mobile cohort conversion across Checkout, Pricing, and AI Concierge.',
  },
];

export const StorefrontArena: React.FC<StorefrontArenaProps> = ({
  reports,
  onTrackEvent,
  onEvaluateIdentity,
}) => {
  const [selectedPersona, setSelectedPersona] = useState<PersonaPreset>(PERSONA_PRESETS[0]);
  const [customIdentityId, setCustomIdentityId] = useState<string>(PERSONA_PRESETS[0].id);
  const [evaluatedFlags, setEvaluatedFlags] = useState<FlagsmithEvaluatedFlag[]>([]);
  const [manualOverride, setManualOverride] = useState<Record<string, string>>({});
  const [seatSliderValue, setSeatSliderValue] = useState<number>(25);
  const [bundleChecked, setBundleChecked] = useState<boolean>(true);
  const [conciergePrompt, setConciergePrompt] = useState<string>(
    'Compare Edge GPU Cluster latency and recommend the optimal tier for 40k req/s.'
  );
  const [lastToast, setLastToast] = useState<string | null>(null);
  const [busyEvent, setBusyEvent] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    onEvaluateIdentity(customIdentityId, selectedPersona.traits).then((flags) => {
      if (mounted) setEvaluatedFlags(flags);
    });
    return () => {
      mounted = false;
    };
  }, [customIdentityId, selectedPersona]);

  const handleSelectPersona = (p: PersonaPreset) => {
    setSelectedPersona(p);
    setCustomIdentityId(p.id);
    setManualOverride({});
  };

  const getActiveVariant = (featureName: string, defaultKey: string): {
    variantKey: string;
    flag?: FlagsmithEvaluatedFlag;
    isPreviewOverride: boolean;
  } => {
    const flag = evaluatedFlags.find((f) => f.feature_name === featureName);
    if (manualOverride[featureName]) {
      return {
        variantKey: manualOverride[featureName],
        flag,
        isPreviewOverride: true,
      };
    }
    return {
      variantKey: flag?.variant_key || defaultKey,
      flag,
      isPreviewOverride: false,
    };
  };

  const triggerConversion = async (
    label: string,
    events: Array<{ name: string; value: number; featureName: string }>
  ) => {
    setBusyEvent(label);
    try {
      for (const ev of events) {
        await onTrackEvent(
          ev.name,
          customIdentityId,
          selectedPersona.traits,
          ev.value,
          ev.featureName
        );
      }
      const summary = events
        .map((e) => `flagsmith.trackEvent("${e.name}", { value: ${e.value} })`)
        .join(' + ');
      setLastToast(`Recorded for ${customIdentityId}: ${summary}`);
    } finally {
      setBusyEvent(null);
    }
  };

  const checkoutState = getActiveVariant('exp_checkout_architecture', 'control_three_step');
  const pricingState = getActiveVariant('exp_pricing_packaging_engine', 'control_tier_cards');
  const conciergeState = getActiveVariant('exp_ai_concierge_strategy', 'control_generic_rag');

  const checkoutReport = reports.find((r) => r.feature_name === 'exp_checkout_architecture');
  const pricingReport = reports.find((r) => r.feature_name === 'exp_pricing_packaging_engine');
  const conciergeReport = reports.find((r) => r.feature_name === 'exp_ai_concierge_strategy');

  return (
    <div className="space-y-6">
      {/* Identity & Flagsmith SDK Context Bar */}
      <div className="bg-[#0C111D] border border-indigo-500/30 rounded-2xl p-5 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                TRACK 01: TEST SOMETHING REAL
              </span>
              <span className="text-xs font-mono text-slate-400">
                Live SaaS & AI Cloud Storefront Powered by Flagsmith Multivariate Flags
              </span>
            </div>
            <h2 className="text-lg font-bold text-white mt-1 flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-indigo-400" />
              Active Flagsmith Identity & Trait Context
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
              <Hash className="w-3.5 h-3.5 text-indigo-400 mr-1.5" />
              <input
                type="text"
                value={customIdentityId}
                onChange={(e) => setCustomIdentityId(e.target.value)}
                className="bg-transparent text-xs font-mono text-white focus:outline-none w-48"
                placeholder="identity_id"
              />
            </div>
          </div>
        </div>

        {/* Persona Switcher Pills */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 mb-4">
          {PERSONA_PRESETS.map((p) => {
            const active = selectedPersona.id === p.id && customIdentityId === p.id;
            return (
              <button
                key={p.id}
                onClick={() => handleSelectPersona(p)}
                className={`text-left p-3 rounded-xl border transition-all ${
                  active
                    ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-md'
                    : 'bg-slate-900/70 border-slate-800/90 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-bold truncate">{p.label}</div>
                <div className="text-[10px] font-mono text-indigo-300 mt-0.5 truncate">
                  {p.badge}
                </div>
                <div className="text-[10px] text-slate-400 mt-1 flex flex-wrap gap-1">
                  <span className="px-1.5 py-0.5 rounded bg-slate-950/90 font-mono">
                    tier={String(p.traits.plan_tier)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-950/90 font-mono">
                    seats={String(p.traits.seat_count)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Evaluated Flagsmith SDK Badges */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-950/80 border border-slate-800/80 rounded-xl p-3">
          {evaluatedFlags
            .filter((f) => f.feature_name.startsWith('exp_'))
            .map((f) => (
              <div
                key={f.feature_name}
                className="flex items-center justify-between bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-slate-400 truncate">
                    {f.feature_name}
                  </div>
                  <div className="text-xs font-semibold text-indigo-300 truncate">
                    {f.variant_key}
                  </div>
                </div>
                <div className="text-right shrink-0 ml-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                      f.allocation_reason === 'SEGMENT_OVERRIDE'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    }`}
                  >
                    {f.allocation_reason === 'SEGMENT_OVERRIDE'
                      ? `SEGMENT (${f.matched_segment})`
                      : `BUCKET ${f.hash_bucket_pct}%`}
                  </span>
                </div>
              </div>
            ))}
        </div>

        {lastToast && (
          <div className="mt-3 flex items-center justify-between bg-emerald-950/70 border border-emerald-500/40 text-emerald-200 px-3.5 py-2 rounded-lg text-xs font-mono">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              {lastToast}
            </span>
            <button
              onClick={() => setLastToast(null)}
              className="text-[11px] text-emerald-400 hover:underline ml-4"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* 3 Head-to-Head Feature-Flagged Product Surfaces */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ================================================================= */}
        {/* SURFACE 1: EXP_CHECKOUT_ARCHITECTURE */}
        {/* ================================================================= */}
        <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="flex items-center gap-1.5 text-xs font-mono font-semibold text-indigo-400">
                <ShoppingCart className="w-4 h-4" />
                exp_checkout_architecture
              </span>
              {checkoutReport?.winning_variant_key && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Leader: {checkoutReport.winning_variant_key}
                </span>
              )}
            </div>

            {/* Variant Preview Switcher */}
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 mb-4 text-[11px]">
              {[
                { key: 'control_three_step', label: 'Control (3-Step)' },
                { key: 'variant_a_ai_drawer', label: 'Var A (AI Drawer)' },
                { key: 'variant_b_one_click_trust', label: 'Var B (1-Click)' },
              ].map((opt) => {
                const isSelected = checkoutState.variantKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    onClick={() =>
                      setManualOverride((prev) => ({
                        ...prev,
                        exp_checkout_architecture: opt.key,
                      }))
                    }
                    className={`flex-1 py-1 px-2 rounded-md font-medium transition ${
                      isSelected
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Distinct Rendered UI per Variant */}
            {checkoutState.variantKey === 'control_three_step' && (
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400 border-b border-slate-800 pb-2">
                  <span className="font-semibold text-slate-200">
                    Control: Traditional 3-Step Checkout
                  </span>
                  <span className="font-mono text-[11px]">Step 1 of 3</span>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-400">
                    1. Billing Organization & Tax VAT Number
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-400">
                    2. Card Holder Address & Region Verification
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-400">
                    3. Final Order Summary ($124.00)
                  </div>
                </div>
                <div className="text-[11px] text-slate-400">
                  High form friction baseline (~21% conversion, $124 AOV).
                </div>
              </div>
            )}

            {checkoutState.variantKey === 'variant_a_ai_drawer' && (
              <div className="bg-indigo-950/30 border border-indigo-500/40 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-200 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-400" />
                    Variant A: AI-Guided Express Drawer
                  </span>
                  <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px] font-mono">
                    -12% Bundle Discount
                  </span>
                </div>
                <div className="bg-slate-950/90 border border-indigo-500/30 rounded-lg p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">Cloud Inference Engine Pro</span>
                    <span className="font-mono font-semibold text-white">$124.00</span>
                  </div>
                  <label className="flex items-center justify-between pt-2 border-t border-slate-800 cursor-pointer">
                    <span className="flex items-center gap-2 text-indigo-300 font-medium">
                      <input
                        type="checkbox"
                        checked={bundleChecked}
                        onChange={(e) => setBundleChecked(e.target.checked)}
                        className="rounded accent-indigo-500"
                      />
                      + AI Dedicated Edge Cache Pack
                    </span>
                    <span className="font-mono text-emerald-400">+$48.00</span>
                  </label>
                </div>
                <div className="text-[11px] text-indigo-200/80">
                  1-Tap identity autofill + AI bundle attach lifts conversion (~38.5%) and AOV ($172).
                </div>
              </div>
            )}

            {checkoutState.variantKey === 'variant_b_one_click_trust' && (
              <div className="bg-emerald-950/25 border border-emerald-500/40 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    Variant B: 1-Click Social-Proof Pay
                  </span>
                  <span className="text-[10px] font-mono text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded">
                    99.99% SLA Protected
                  </span>
                </div>
                <div className="bg-slate-950/90 border border-emerald-500/20 rounded-lg p-3 text-xs">
                  <div className="text-emerald-300 font-medium mb-1">
                    418 engineering teams upgraded in the last 24h
                  </div>
                  <div className="flex justify-between text-slate-300 font-mono">
                    <span>Express Wallet Settlement</span>
                    <span className="text-white font-bold">$138.00</span>
                  </div>
                </div>
                <div className="text-[11px] text-emerald-200/80">
                  Single-click payment authorization with live social proof badge.
                </div>
              </div>
            )}
          </div>

          {/* Live Conversion Trigger Buttons */}
          <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-2">
            <button
              disabled={busyEvent !== null}
              onClick={() => {
                const orderAmount =
                  checkoutState.variantKey === 'variant_a_ai_drawer'
                    ? bundleChecked
                      ? 172
                      : 124
                    : checkoutState.variantKey === 'variant_b_one_click_trust'
                    ? 138
                    : 124;
                triggerConversion('checkout_complete', [
                  {
                    name: 'checkout_steps_interacted',
                    value: 1,
                    featureName: 'exp_checkout_architecture',
                  },
                  {
                    name: 'checkout_completed',
                    value: 1,
                    featureName: 'exp_checkout_architecture',
                  },
                  {
                    name: 'order_revenue_usd',
                    value: orderAmount,
                    featureName: 'exp_checkout_architecture',
                  },
                ]);
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow transition"
            >
              <Zap className="w-3.5 h-3.5" />
              Complete Purchase & Fire flagsmith.trackEvent()
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              disabled={busyEvent !== null}
              onClick={() =>
                triggerConversion('checkout_err', [
                  {
                    name: 'checkout_error_triggered',
                    value: 1,
                    featureName: 'exp_checkout_architecture',
                  },
                ])
              }
              className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-800 text-[11px] font-mono transition"
            >
              Simulate Guardrail Event: checkout_error_triggered
            </button>
          </div>
        </div>

        {/* ================================================================= */}
        {/* SURFACE 2: EXP_PRICING_PACKAGING_ENGINE */}
        {/* ================================================================= */}
        <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="flex items-center gap-1.5 text-xs font-mono font-semibold text-indigo-400">
                <Sliders className="w-4 h-4" />
                exp_pricing_packaging_engine
              </span>
              {pricingReport?.winning_variant_key && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Leader: {pricingReport.winning_variant_key}
                </span>
              )}
            </div>

            {/* Variant Preview Switcher */}
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 mb-4 text-[11px]">
              {[
                { key: 'control_tier_cards', label: 'Control (Static 3-Tier)' },
                { key: 'variant_usage_slider', label: 'Var A (Usage ROI Slider)' },
              ].map((opt) => {
                const isSelected = pricingState.variantKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    onClick={() =>
                      setManualOverride((prev) => ({
                        ...prev,
                        exp_pricing_packaging_engine: opt.key,
                      }))
                    }
                    className={`flex-1 py-1 px-2 rounded-md font-medium transition ${
                      isSelected
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {pricingState.variantKey === 'control_tier_cards' ? (
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-200">
                  Control: Static 3-Tier Pricing Matrix
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="bg-slate-950 border border-slate-800 p-2.5 rounded-lg">
                    <div className="text-slate-400 text-[10px]">Starter</div>
                    <div className="font-mono font-bold text-white mt-0.5">$49/mo</div>
                  </div>
                  <div className="bg-slate-950 border border-indigo-500/50 p-2.5 rounded-lg">
                    <div className="text-indigo-300 text-[10px]">Growth</div>
                    <div className="font-mono font-bold text-white mt-0.5">$149/mo</div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 p-2.5 rounded-lg">
                    <div className="text-slate-400 text-[10px]">Enterprise</div>
                    <div className="font-mono font-bold text-white mt-0.5">$499/mo</div>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">
                  Static pricing cards without interactive ROI calculation ($1,788 mean ACV).
                </p>
              </div>
            ) : (
              <div className="bg-indigo-950/30 border border-indigo-500/40 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-200">
                    Variant A: Usage-Anchored ROI Calculator
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-mono">
                    4.2x Guaranteed ROI
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Active Team Seats: {seatSliderValue}</span>
                    <span className="font-mono text-indigo-300 font-bold">
                      ${(seatSliderValue * 98).toLocaleString()}/yr ACV
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={60}
                    value={seatSliderValue}
                    onChange={(e) => setSeatSliderValue(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                  <div className="flex justify-between text-[11px] text-emerald-300 font-mono bg-slate-950/90 px-2.5 py-1.5 rounded border border-slate-800">
                    <span>Est. Eng Hours Saved:</span>
                    <span>{seatSliderValue * 18} hrs/yr (${(seatSliderValue * 410).toLocaleString()})</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-2">
            <button
              disabled={busyEvent !== null}
              onClick={() => {
                const acv =
                  pricingState.variantKey === 'variant_usage_slider'
                    ? seatSliderValue * 98
                    : 1788;
                triggerConversion('pricing_upgrade', [
                  {
                    name: 'plan_upgrade_completed',
                    value: 1,
                    featureName: 'exp_pricing_packaging_engine',
                  },
                  {
                    name: 'acv_committed_usd',
                    value: acv,
                    featureName: 'exp_pricing_packaging_engine',
                  },
                ]);
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow transition"
            >
              <Layers className="w-3.5 h-3.5" />
              Commit Annual Plan Upgrade & Track ACV
            </button>
          </div>
        </div>

        {/* ================================================================= */}
        {/* SURFACE 3: EXP_AI_CONCIERGE_STRATEGY */}
        {/* ================================================================= */}
        <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="flex items-center gap-1.5 text-xs font-mono font-semibold text-indigo-400">
                <Bot className="w-4 h-4" />
                exp_ai_concierge_strategy
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/30">
                SLA Guardrail &le; 850ms
              </span>
            </div>

            {/* Variant Preview Switcher */}
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 mb-4 text-[11px]">
              {[
                { key: 'control_generic_rag', label: 'Control (RAG)' },
                { key: 'variant_a_spec_matrix', label: 'Var A (Spec Matrix)' },
                { key: 'variant_b_aggressive_upsell', label: 'Var B (Upsell)' },
              ].map((opt) => {
                const isSelected = conciergeState.variantKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    onClick={() =>
                      setManualOverride((prev) => ({
                        ...prev,
                        exp_ai_concierge_strategy: opt.key,
                      }))
                    }
                    className={`flex-1 py-1 px-2 rounded-md font-medium transition ${
                      isSelected
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="mb-2.5">
              <input
                type="text"
                value={conciergePrompt}
                onChange={(e) => setConciergePrompt(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono"
              />
            </div>

            {conciergeState.variantKey === 'control_generic_rag' && (
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 text-xs space-y-2">
                <div className="flex justify-between text-[11px] font-mono text-slate-400">
                  <span>Model: flagr-standard-rag-v1</span>
                  <span className="text-emerald-400">310ms</span>
                </div>
                <p className="text-slate-300">
                  &ldquo;Our Growth and Enterprise plans both support high throughput workloads. Check our documentation page to compare node limits.&rdquo;
                </p>
              </div>
            )}

            {conciergeState.variantKey === 'variant_a_spec_matrix' && (
              <div className="bg-indigo-950/30 border border-indigo-500/40 rounded-xl p-3.5 text-xs space-y-2">
                <div className="flex justify-between text-[11px] font-mono text-indigo-300">
                  <span>Model: flagr-spec-architect-v2</span>
                  <span className="text-emerald-400 font-bold">278ms (Fastest)</span>
                </div>
                <div className="bg-slate-950/90 border border-slate-800 rounded p-2 font-mono text-[11px] space-y-1">
                  <div className="flex justify-between text-indigo-300">
                    <span>40k req/s Target</span>
                    <span>Recommended: Growth Cluster</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>p99 Edge Eval Latency</span>
                    <span className="text-emerald-400">1.8ms Local Eval</span>
                  </div>
                </div>
              </div>
            )}

            {conciergeState.variantKey === 'variant_b_aggressive_upsell' && (
              <div className="bg-amber-950/25 border border-amber-500/40 rounded-xl p-3.5 text-xs space-y-2">
                <div className="flex justify-between text-[11px] font-mono text-amber-300">
                  <span>Model: flagr-deep-upsell-reasoner</span>
                  <span className="text-rose-400 font-bold">1,190ms (Guardrail Risk!)</span>
                </div>
                <p className="text-amber-200/90">
                  &ldquo;[Multi-Chain Upsell]: Upgrade immediately to Dedicated Global Multi-Region Enterprise ($1,499/mo) + Custom Support Add-On!&rdquo;
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-2">
            <button
              disabled={busyEvent !== null}
              onClick={() => {
                const latency =
                  conciergeState.variantKey === 'variant_a_spec_matrix'
                    ? 278
                    : conciergeState.variantKey === 'variant_b_aggressive_upsell'
                    ? 980
                    : 312;
                triggerConversion('concierge_convert', [
                  {
                    name: 'response_latency_ms',
                    value: latency,
                    featureName: 'exp_ai_concierge_strategy',
                  },
                  {
                    name: 'concierge_assisted_conversion',
                    value: 1,
                    featureName: 'exp_ai_concierge_strategy',
                  },
                ]);
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow transition"
            >
              <Bot className="w-3.5 h-3.5" />
              Accept AI Recommendation & Convert
            </button>
            <button
              disabled={busyEvent !== null}
              onClick={() =>
                triggerConversion('concierge_latency_spike', [
                  {
                    name: 'response_latency_ms',
                    value: 1420,
                    featureName: 'exp_ai_concierge_strategy',
                  },
                  {
                    name: 'concierge_timeout_or_error',
                    value: 1,
                    featureName: 'exp_ai_concierge_strategy',
                  },
                ])
              }
              className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-800 text-[11px] font-mono flex items-center justify-center gap-1.5 transition"
            >
              <AlertTriangle className="w-3 h-3 text-amber-400" />
              Track 1,420ms SLA Breach Event
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
