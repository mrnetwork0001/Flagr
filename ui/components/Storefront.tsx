import React, { useEffect, useState } from 'react';
import { FlagsmithEvaluatedFlag } from '../../src/flagsmith/types';
import { Button, Lamp, Solid, Tag } from '../kit';

type Traits = Record<string, string | number | boolean>;

interface StorefrontProps {
  onTrackEvent: (eventName: string, identityId: string, traits: Traits, value: number, featureName: string) => Promise<void>;
  onEvaluateIdentity: (identityId: string, traits: Traits) => Promise<FlagsmithEvaluatedFlag[]>;
}

interface Visitor {
  id: string;
  name: string;
  about: string;
  traits: Traits;
}

const VISITORS: Visitor[] = [
  {
    id: 'usr_growth_na_804',
    name: 'Alex Rivera',
    about: 'Growth plan, North America, desktop',
    traits: { plan_tier: 'growth', geo_region: 'NA', device_type: 'desktop', seat_count: 12 },
  },
  {
    id: 'usr_enterprise_eu_42',
    name: 'Elena Rostova',
    about: 'Enterprise, 40 seats, Europe',
    traits: { plan_tier: 'enterprise', geo_region: 'EU', device_type: 'desktop', seat_count: 40 },
  },
  {
    id: 'usr_vip_fast_919',
    name: 'Marcus Vance',
    about: 'Repeat buyer, on mobile',
    traits: { plan_tier: 'growth', geo_region: 'NA', device_type: 'mobile', seat_count: 15 },
  },
  {
    id: 'usr_starter_apac_107',
    name: 'Kenji Sato',
    about: 'Starter plan, Asia-Pacific',
    traits: { plan_tier: 'starter', geo_region: 'APAC', device_type: 'desktop', seat_count: 3 },
  },
  {
    id: 'usr_growth_eu_512',
    name: 'Sophie Laurent',
    about: 'Growth plan, Europe, mobile',
    traits: { plan_tier: 'growth', geo_region: 'EU', device_type: 'mobile', seat_count: 9 },
  },
];

interface ArmOption {
  key: string;
  name: string;
}

const CHECKOUT = 'exp_checkout_architecture';
const PRICING = 'exp_pricing_packaging_engine';
const CONCIERGE = 'exp_ai_concierge_strategy';

const ARMS: Record<string, ArmOption[]> = {
  [CHECKOUT]: [
    { key: 'control_three_step', name: 'Three-step form' },
    { key: 'variant_a_ai_drawer', name: 'Express drawer' },
    { key: 'variant_b_one_click_trust', name: 'One-click pay' },
  ],
  [PRICING]: [
    { key: 'control_tier_cards', name: 'Tier cards' },
    { key: 'variant_usage_slider', name: 'Usage slider' },
  ],
  [CONCIERGE]: [
    { key: 'control_generic_rag', name: 'Standard assistant' },
    { key: 'variant_a_spec_matrix', name: 'Spec-matrix agent' },
    { key: 'variant_b_aggressive_upsell', name: 'Upsell agent' },
  ],
};

const money = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** One flagged part of the shop: what Flagsmith served, a way to preview the other arms, the UI. */
const Surface: React.FC<{
  title: string;
  feature: string;
  flag?: FlagsmithEvaluatedFlag;
  shown: string;
  onPreview: (armKey: string | null) => void;
  children: React.ReactNode;
  actions: React.ReactNode;
  sends: string;
}> = ({ title, feature, flag, shown, onPreview, children, actions, sends }) => {
  const assigned = flag?.variant_key;
  const previewing = assigned !== undefined && shown !== assigned;
  return (
    <section className="flex min-w-0 flex-col border border-rule bg-surface">
      <header className="border-b border-rule px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="display-tight text-lg">{title}</h2>
          <span className="truncate font-mono text-2xs text-ink-3">{feature}</span>
        </div>
        <div className="mt-2 flex items-center gap-2 text-xs">
          <Lamp signal={flag?.in_experiment ? 'go' : 'off'} />
          <span className="text-ink-2">
            {flag
              ? flag.in_experiment
                ? 'In the experiment. Flagsmith served'
                : flag.enabled
                ? 'Experiment over. Flagsmith serves everyone'
                : 'Flag is off. Serving'
              : 'Asking Flagsmith…'}
          </span>
        </div>
        {flag && (
          <div className="mt-1 flex items-baseline justify-between gap-3">
            <span className="truncate font-mono text-sm font-medium">{flag.variant_key}</span>
            <span className="shrink-0 truncate font-mono text-2xs text-ink-3" title={flag.flagsmith_reason}>
              {flag.flagsmith_reason.replace(/; segment=.*/, '')}
            </span>
          </div>
        )}
      </header>

      <div className="flex border-b border-rule text-xs" role="group" aria-label={`Arms of ${title}`}>
        {ARMS[feature].map((arm) => {
          const isShown = arm.key === shown;
          const isAssigned = arm.key === assigned;
          return (
            <button
              key={arm.key}
              type="button"
              aria-pressed={isShown}
              onClick={() => onPreview(isAssigned ? null : arm.key)}
              className={`relative flex flex-1 items-center justify-center gap-1.5 border-r border-rule px-2 py-2 last:border-r-0 ${
                isShown ? 'bg-paper text-ink' : 'text-ink-3 hover:text-ink'
              }`}
            >
              {isAssigned && <Solid className="!h-1.5 !w-1.5 text-go" />}
              <span className="truncate">{arm.name}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 px-4 py-4">
        {previewing && (
          <p className="mb-3 flex items-center gap-2 text-xs text-hold">
            <Tag tone="hold">preview</Tag> Not this visitor&rsquo;s arm. Nothing is recorded from a preview.
          </p>
        )}
        {children}
      </div>

      <footer className="space-y-2 border-t border-rule px-4 py-3">
        {actions}
        <p className="font-mono text-2xs leading-relaxed text-ink-3">{sends}</p>
      </footer>
    </section>
  );
};

interface ConciergeReply {
  identity_id: string;
  evaluated_flag: FlagsmithEvaluatedFlag;
  answer: string | null;
  status: 'ANSWERED' | 'TIMEOUT' | 'ERROR';
  error: string | null;
  model: string;
  provider: string;
  measured_latency_ms: number;
  fault_delay_ms: number;
  output_tokens: number | null;
  converted: boolean;
  tracked_events: string[];
}

/** What each arm asks the model to do. The prompt itself lives in the storefront service. */
const STRATEGY_NOTE: Record<string, string> = {
  control_generic_rag: 'This arm asks for a two-sentence answer.',
  variant_a_spec_matrix: 'This arm asks for a plan-by-plan comparison and a best fit.',
  variant_b_aggressive_upsell: 'This arm asks for step-by-step reasoning and the largest justifiable plan with add-ons.',
};

/**
 * The flagged application: a small SaaS shop whose checkout, pricing page and AI concierge each
 * sit behind a Flagsmith experiment flag. Loading it for a visitor is a real exposure, and every
 * action sends real conversion events.
 */
export const Storefront: React.FC<StorefrontProps> = ({ onTrackEvent, onEvaluateIdentity }) => {
  const [visitor, setVisitor] = useState<Visitor>(VISITORS[0]);
  const [identityId, setIdentityId] = useState<string>(VISITORS[0].id);
  const [flags, setFlags] = useState<FlagsmithEvaluatedFlag[]>([]);
  const [preview, setPreview] = useState<Record<string, string>>({});
  const [seats, setSeats] = useState(25);
  const [bundle, setBundle] = useState(true);
  const [question, setQuestion] = useState('Which plan fits a team of 12 that needs an uptime guarantee?');
  const [reply, setReply] = useState<ConciergeReply | null>(null);
  const [asking, setAsking] = useState(false);
  const [receipt, setReceipt] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    setFlags([]);
    onEvaluateIdentity(identityId, visitor.traits).then((result) => {
      if (mounted) setFlags(result);
    });
    return () => {
      mounted = false;
    };
    // Re-evaluate only when the visitor changes; the callback identity is not a reason to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identityId, visitor]);

  const pick = (v: Visitor) => {
    setVisitor(v);
    setIdentityId(v.id);
    setPreview({});
    setReceipt(null);
    setReply(null);
  };

  const flagFor = (feature: string) => flags.find((f) => f.feature_name === feature);
  const shownArm = (feature: string) => preview[feature] ?? flagFor(feature)?.variant_key ?? ARMS[feature][0].key;
  const setPreviewFor = (feature: string) => (armKey: string | null) =>
    setPreview((prev) => {
      const next = { ...prev };
      if (armKey === null) delete next[feature];
      else next[feature] = armKey;
      return next;
    });

  /** Remote config for the arm on screen. Only the visitor's own arm has config from Flagsmith. */
  const configFor = (feature: string): Record<string, unknown> =>
    preview[feature] ? {} : flagFor(feature)?.config_payload ?? {};

  const send = async (feature: string, events: Array<{ name: string; value: number }>, done: string) => {
    // A conversion from a previewed arm would be credited to the visitor's real arm in Flagsmith.
    if (preview[feature]) {
      setReceipt({
        ok: false,
        text: 'Nothing sent. You are previewing an arm this visitor was not assigned. Select the arm with the green dot to act as them.',
      });
      return;
    }
    setBusy(true);
    try {
      for (const ev of events) {
        await onTrackEvent(ev.name, identityId, visitor.traits, ev.value, feature);
      }
      setReceipt({
        ok: true,
        text: `${done} Sent to Flagsmith for ${identityId}: ${events.map((e) => `${e.name}${e.value !== 1 ? ` = ${e.value}` : ''}`).join(', ')}.`,
      });
    } finally {
      setBusy(false);
    }
  };

  const checkoutArm = shownArm(CHECKOUT);
  const pricingArm = shownArm(PRICING);
  const conciergeArm = shownArm(CONCIERGE);
  const checkoutCfg = configFor(CHECKOUT);

  const discount = Number(checkoutCfg.dynamic_bundle_discount_pct ?? 12);
  const orderTotal = checkoutArm === 'variant_a_ai_drawer' ? (bundle ? 172 : 124) : checkoutArm === 'variant_b_one_click_trust' ? 138 : 124;
  const acv = pricingArm === 'variant_usage_slider' ? seats * 98 : 1788;

  /** Asks the real concierge as this visitor. The server calls the model and reports to Flagsmith. */
  const ask = async () => {
    if (preview[CONCIERGE]) {
      setReceipt({
        ok: false,
        text: 'Nothing sent. You are previewing an arm this visitor was not assigned. Select the arm with the green dot to ask as them.',
      });
      return;
    }
    setAsking(true);
    setReply(null);
    try {
      const res = await fetch('/api/commerce/ai-concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity_id: identityId, traits: visitor.traits, query: question }),
      });
      const json = await res.json();
      if (!res.ok) {
        setReceipt({ ok: false, text: json.error || 'The concierge could not be reached.' });
        return;
      }
      const execution = json.execution as ConciergeReply;
      setReply(execution);
      setReceipt({
        ok: execution.status === 'ANSWERED',
        text: `Sent to Flagsmith for ${identityId}: ${execution.tracked_events.join(', ')}.`,
      });
    } catch {
      setReceipt({ ok: false, text: 'The concierge could not be reached.' });
    } finally {
      setAsking(false);
    }
  };

  const acceptAnswer = async () => {
    if (!reply) return;
    setBusy(true);
    try {
      await fetch('/api/commerce/ai-concierge/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity_id: identityId, traits: visitor.traits }),
      });
      setReply({ ...reply, converted: true });
      setReceipt({ ok: true, text: `Recommendation accepted. Sent to Flagsmith for ${identityId}: concierge_assisted_conversion.` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b border-ink pb-2">
        <h1 className="display-tight text-2xl">Storefront</h1>
        <span className="label">the application under test</span>
      </div>
      <p className="mt-3 max-w-prose text-sm text-ink-2">
        A small SaaS shop. Its checkout, pricing page and AI concierge each sit behind a Flagsmith experiment flag.
        Loading the shop for a visitor is a real exposure, and every button below sends real conversion events.
      </p>

      {/* Visitor */}
      <div className="mt-6 grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <fieldset>
          <legend className="label">Visiting as</legend>
          <div className="mt-2 grid border border-rule sm:grid-cols-5">
            {VISITORS.map((v, i) => {
              const active = v.id === visitor.id && identityId === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pick(v)}
                  className={`relative px-3 py-2.5 text-left ${i > 0 ? 'border-t border-rule sm:border-l sm:border-t-0' : ''} ${
                    active ? 'bg-surface' : 'hover:bg-surface/60'
                  }`}
                >
                  {active && <span className="absolute inset-x-0 top-0 h-0.5 bg-ink" />}
                  <span className="block truncate text-sm font-medium">{v.name}</span>
                  <span className="block text-xs leading-snug text-ink-3">{v.about}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
        <div>
          <label htmlFor="identity-id" className="label">
            Flagsmith identity
          </label>
          <input
            id="identity-id"
            type="text"
            value={identityId}
            onChange={(e) => setIdentityId(e.target.value)}
            spellCheck={false}
            className="mt-2 h-[2.625rem] w-full border border-rule bg-surface px-3 font-mono text-sm outline-none focus:border-ink"
          />
          <p className="mt-1.5 text-xs text-ink-3">The same identity always gets the same arm.</p>
        </div>
      </div>

      {receipt && (
        <p
          role="status"
          className={`mt-5 flex items-start gap-2.5 border px-3.5 py-2.5 text-sm ${
            receipt.ok ? 'border-go/30 bg-go/[0.06]' : 'border-hold/30 bg-hold/[0.07]'
          }`}
        >
          <Lamp signal={receipt.ok ? 'go' : 'hold'} className="mt-1.5" />
          <span className="flex-1">{receipt.text}</span>
        </p>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-3">
        {/* ------------------------------ Checkout ------------------------------ */}
        <Surface
          title="Checkout"
          feature={CHECKOUT}
          flag={flagFor(CHECKOUT)}
          shown={checkoutArm}
          onPreview={setPreviewFor(CHECKOUT)}
          sends="sends checkout_steps_interacted, checkout_completed, order_revenue_usd"
          actions={
            <>
              <Button
                variant="primary"
                block
                disabled={busy}
                onClick={() =>
                  send(
                    CHECKOUT,
                    [
                      { name: 'checkout_steps_interacted', value: 1 },
                      { name: 'checkout_completed', value: 1 },
                      { name: 'order_revenue_usd', value: orderTotal },
                    ],
                    `Order placed for ${money(orderTotal)}.`
                  )
                }
              >
                Pay {money(orderTotal)}
              </Button>
              <Button
                variant="stop"
                size="sm"
                block
                disabled={busy}
                onClick={() => send(CHECKOUT, [{ name: 'checkout_error_triggered', value: 1 }], 'Payment failed.')}
              >
                Make the payment fail
              </Button>
            </>
          }
        >
          {checkoutArm === 'control_three_step' && (
            <ol className="divide-y divide-rule border-y border-rule text-sm">
              {['Billing organisation and VAT number', 'Card holder address', 'Order summary'].map((step, i) => (
                <li key={step} className="flex items-center gap-3 py-2.5">
                  <span className={`num flex h-6 w-6 items-center justify-center rounded-full border text-xs ${i === 0 ? 'border-ink' : 'border-rule text-ink-3'}`}>
                    {i + 1}
                  </span>
                  <span className={i === 0 ? '' : 'text-ink-3'}>{step}</span>
                  {i === 2 && <span className="num ml-auto text-ink-3">{money(124)}</span>}
                </li>
              ))}
            </ol>
          )}

          {checkoutArm === 'variant_a_ai_drawer' && (
            <div className="text-sm">
              <div className="flex items-center justify-between border-b border-rule py-2.5">
                <span>Cloud Inference Engine Pro</span>
                <span className="num">{money(124)}</span>
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-3 border-b border-rule py-2.5">
                <span className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={bundle}
                    onChange={(e) => setBundle(e.target.checked)}
                    className="h-4 w-4 accent-[rgb(var(--accent))]"
                  />
                  <span>
                    Edge Cache Pack
                    <span className="block text-xs text-ink-3">Suggested for your workload, {discount}% off as a bundle</span>
                  </span>
                </span>
                <span className="num">+{money(48)}</span>
              </label>
              <p className="mt-3 text-xs text-ink-3">Your details are filled in from your account. One step.</p>
            </div>
          )}

          {checkoutArm === 'variant_b_one_click_trust' && (
            <div className="text-sm">
              <p className="border-l-2 border-ink pl-3 text-ink-2">Pay in one step from a saved wallet.</p>
              <div className="mt-3 flex items-center justify-between border-y border-rule py-2.5">
                <span>
                  Wallet payment
                  <span className="block text-xs text-ink-3">Includes the 99.99% uptime add-on</span>
                </span>
                <span className="num">{money(138)}</span>
              </div>
              <p className="mt-3 text-xs text-ink-3">One click. No form.</p>
            </div>
          )}
        </Surface>

        {/* ------------------------------ Pricing ------------------------------ */}
        <Surface
          title="Pricing"
          feature={PRICING}
          flag={flagFor(PRICING)}
          shown={pricingArm}
          onPreview={setPreviewFor(PRICING)}
          sends="sends plan_upgrade_completed, acv_committed_usd"
          actions={
            <Button
              variant="primary"
              block
              disabled={busy}
              onClick={() =>
                send(
                  PRICING,
                  [
                    { name: 'plan_upgrade_completed', value: 1 },
                    { name: 'acv_committed_usd', value: acv },
                  ],
                  `Annual plan committed at ${money(acv)}.`
                )
              }
            >
              Commit to the annual plan
            </Button>
          }
        >
          {pricingArm === 'control_tier_cards' ? (
            <div>
              <div className="grid grid-cols-3 border border-rule text-center text-sm">
                {[
                  ['Starter', 49],
                  ['Growth', 149],
                  ['Enterprise', 499],
                ].map(([tier, price], i) => (
                  <div key={tier} className={`px-2 py-3 ${i > 0 ? 'border-l border-rule' : ''} ${tier === 'Growth' ? 'bg-paper' : ''}`}>
                    <div className="text-xs text-ink-3">{tier}</div>
                    <div className="num mt-1 font-medium">${price}</div>
                    <div className="text-2xs text-ink-3">a month</div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-ink-3">Three fixed tiers. Growth is highlighted as the most popular.</p>
            </div>
          ) : (
            <div className="text-sm">
              <div className="flex items-baseline justify-between">
                <label htmlFor="seats">Team seats</label>
                <span className="num text-lg">{seats}</span>
              </div>
              <input
                id="seats"
                type="range"
                min={5}
                max={60}
                value={seats}
                onChange={(e) => setSeats(Number(e.target.value))}
                className="mt-2 w-full accent-[rgb(var(--accent))]"
              />
              <dl className="mt-3 divide-y divide-rule border-y border-rule">
                <div className="flex justify-between py-2">
                  <dt className="text-ink-2">Annual price</dt>
                  <dd className="num">{money(seats * 98)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-ink-2">Engineering hours saved a year</dt>
                  <dd className="num">{(seats * 18).toLocaleString()}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-ink-3">Price follows usage, with an estimate of what it returns.</p>
            </div>
          )}
        </Surface>

        {/* ------------------------------ Concierge ------------------------------ */}
        <Surface
          title="AI concierge"
          feature={CONCIERGE}
          flag={flagFor(CONCIERGE)}
          shown={conciergeArm}
          onPreview={setPreviewFor(CONCIERGE)}
          sends="sends the measured response_latency_ms, then concierge_assisted_conversion or concierge_timeout_or_error"
          actions={
            <>
              <Button variant="primary" block disabled={busy || asking || !question.trim()} onClick={ask}>
                {asking ? 'The model is answering…' : 'Ask the concierge'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                block
                disabled={busy || asking || reply?.status !== 'ANSWERED' || reply.converted || reply.identity_id !== identityId}
                onClick={acceptAnswer}
              >
                {reply?.converted ? 'Recommendation accepted' : 'Accept the recommendation'}
              </Button>
            </>
          }
        >
          <label htmlFor="question" className="sr-only">
            Your question
          </label>
          <input
            id="question"
            type="text"
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !asking && question.trim() && ask()}
            className="h-9 w-full border border-rule bg-paper px-3 text-sm outline-none focus:border-ink"
          />
          <div className="mt-3 min-h-[5rem] border-l-2 border-ink pl-3 text-sm">
            {asking && <p className="text-ink-3">Waiting for the model. This is the time Flagsmith will be sent.</p>}
            {!asking && !reply && (
              <p className="text-ink-3">
                {STRATEGY_NOTE[conciergeArm] ?? ''} Ask a question: a model answers it, and the time it takes is the
                latency this experiment measures.
              </p>
            )}
            {!asking && reply && reply.status === 'ANSWERED' && <p className="whitespace-pre-wrap">{reply.answer}</p>}
            {!asking && reply && reply.status !== 'ANSWERED' && (
              <p className="text-stop">
                {reply.status === 'TIMEOUT' ? 'No answer in time.' : 'The model call failed.'} {reply.error}
              </p>
            )}
          </div>
          {reply && !asking && (
            <p className="mt-3 font-mono text-2xs text-ink-3">
              {reply.model} via {reply.provider} &middot; {reply.measured_latency_ms.toLocaleString()} ms measured
              {reply.fault_delay_ms > 0 ? ` (${reply.fault_delay_ms.toLocaleString()} ms from the fault flag)` : ''}
              {reply.output_tokens ? ` \u00b7 ${reply.output_tokens} tokens` : ''} &middot; arm {reply.evaluated_flag.variant_key}
            </p>
          )}
        </Surface>
      </div>
    </div>
  );
};
