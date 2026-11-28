import React from 'react';
import { FlagsmithChangeRequest } from '../../src/flagsmith/types';
import { Button, Lamp, Signal, Tag, clock } from '../kit';

interface ApprovalSlipProps {
  cr: FlagsmithChangeRequest;
  busy: boolean;
  /** A pending slip for an experiment that is not on screen is shown folded. */
  folded?: boolean;
  onOpen?: () => void;
  onApprove: (crId: string, handle: string, type: 'AI_AGENT' | 'HUMAN_OPERATOR', withToken?: boolean) => void;
}

const HEAD: Record<FlagsmithChangeRequest['status'], { text: string; signal: Signal }> = {
  PENDING_HUMAN_APPROVAL: { text: 'Waiting for a human', signal: 'hold' },
  APPROVED_AND_APPLIED: { text: 'Rolled out', signal: 'go' },
  AUTO_EXECUTED_GUARDRAIL: { text: 'Stopped by the sentinel', signal: 'stop' },
  EXECUTION_FAILED: { text: 'Command failed', signal: 'stop' },
};

const Command: React.FC<{ cr: FlagsmithChangeRequest }> = ({ cr }) => (
  <div className="bg-term px-3 py-2.5 font-mono text-2xs leading-relaxed text-term-ink">
    <div className="whitespace-pre-wrap break-all">
      <span className="select-none text-term-ink/40">$ </span>
      {cr.cli_command}
    </div>
    {cr.execution && (
      <div className={`mt-1.5 ${cr.execution.exit_code === 0 ? 'text-[#6fdcab]' : 'text-[#ff8f84]'}`}>
        ran at {clock(cr.execution.executed_at)}: exit {cr.execution.exit_code} in {Math.round(cr.execution.duration_ms)} ms
        {cr.execution.stderr ? ` — ${cr.execution.stderr}` : ''}
      </div>
    )}
  </div>
);

/**
 * A change request, drawn as a sign-off slip. A pending rollout lists the three keys it needs
 * and shows which are already turned.
 */
export const ApprovalSlip: React.FC<ApprovalSlipProps> = ({ cr, busy, folded, onOpen, onApprove }) => {
  const head = HEAD[cr.status];
  const pending = cr.status === 'PENDING_HUMAN_APPROVAL';
  const confirmation = cr.flagsmith_confirmation;
  const confirmed = confirmation?.status === 'CONFIRMED';

  if (pending && folded) {
    return (
      <article className="border border-rule bg-surface">
        <button type="button" onClick={onOpen} className="block w-full px-3.5 py-2.5 text-left hover:bg-paper">
          <span className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm">
              <Lamp signal="hold" />
              <span className="font-medium">{head.text}</span>
            </span>
            <span className="num text-2xs text-ink-3">{cr.id}</span>
          </span>
          <span className="mt-1.5 block truncate font-mono text-xs">{cr.target_variant_key}</span>
          <span className="mt-0.5 flex items-center justify-between gap-3 text-xs text-ink-3">
            <span className="truncate">{cr.feature_name}</span>
            <span className="shrink-0">
              Flagsmith{' '}
              {confirmed ? `agrees, ${confirmation?.chance_to_win_pct}%` : confirmation?.chance_to_win_pct != null ? `says ${confirmation.chance_to_win_pct}%` : 'has not said'}
            </span>
          </span>
        </button>
      </article>
    );
  }

  return (
    <article className={`border bg-surface ${pending ? 'border-ink' : 'border-rule'}`}>
      <header className="flex items-center justify-between gap-3 border-b border-rule px-3.5 py-2">
        <span className="flex items-center gap-2 text-sm">
          <Lamp signal={head.signal} pulse={pending} />
          <span className="font-medium">{head.text}</span>
        </span>
        <span className="num text-2xs text-ink-3">{cr.id}</span>
      </header>

      <div className="space-y-3 px-3.5 py-3">
        <div>
          <h4 className="text-sm font-medium leading-snug">{cr.title}</h4>
          <p className="mt-0.5 font-mono text-2xs text-ink-3">
            {cr.status === 'AUTO_EXECUTED_GUARDRAIL' ? 'by' : 'drafted by'} {cr.proposed_by} at {clock(cr.created_at)}
          </p>
        </div>

        <p className="text-xs leading-relaxed text-ink-2">
          {pending
            ? `Live read: ${cr.bayesian_snapshot.chance_to_beat_control_pct}% to beat control over ${cr.bayesian_snapshot.sample_size} exposures. A draft changes nothing in Flagsmith.`
            : cr.justification}
        </p>

        {pending && cr.agent && (
          <blockquote className="border-l-2 border-ink pl-3 text-xs leading-relaxed">
            <p className="text-ink-2">{cr.agent.rationale}</p>
            <footer className="mt-1 font-mono text-2xs text-ink-3">
              {cr.agent.model} on {cr.agent.provider}, decided in {(cr.agent.latency_ms / 1000).toFixed(1)} s
            </footer>
          </blockquote>
        )}

        {pending && (
          <ul className="divide-y divide-rule border-y border-rule text-xs">
            <li className="flex items-start gap-2.5 py-2">
              <Lamp signal={confirmed ? 'go' : confirmation?.status === 'NOT_CONFIRMED' ? 'stop' : 'off'} className="mt-1" />
              <span>
                <span className="font-medium">Flagsmith agrees</span>
                <span className="block text-ink-2">
                  {confirmation
                    ? `${confirmation.detail}${confirmation.as_of ? ` Results as of ${clock(confirmation.as_of)}.` : ''}`
                    : 'Not checked yet.'}
                </span>
              </span>
            </li>
            <li className="flex items-start gap-2.5 py-2">
              <Lamp signal="off" className="mt-1" />
              <span>
                <span className="font-medium">The approver is not an agent</span>
                <span className="block text-ink-2">Checked when someone approves.</span>
              </span>
            </li>
            <li className="flex items-start gap-2.5 py-2">
              <Lamp signal="off" className="mt-1" />
              <span>
                <span className="font-medium">The operator token</span>
                <span className="block text-ink-2">Asked for when someone approves.</span>
              </span>
            </li>
          </ul>
        )}

        <Command cr={cr} />

        {pending && (
          <div className="space-y-2.5">
            <Button
              variant="accent"
              block
              disabled={busy}
              onClick={() => onApprove(cr.id, '@operator', 'HUMAN_OPERATOR', true)}
            >
              Approve with the operator token
            </Button>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-3">
              <span>Or try to get past the gate:</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onApprove(cr.id, '@flagr-autopilot', 'AI_AGENT')}
                className="link disabled:opacity-50"
              >
                as the agent
              </button>
              <span>&middot;</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onApprove(cr.id, '@someone-claiming-to-be-human', 'HUMAN_OPERATOR')}
                className="link disabled:opacity-50"
              >
                as a human, no token
              </button>
            </div>
          </div>
        )}

        {!pending && cr.reviewed_by && (
          <p className="flex items-center gap-2 text-xs text-ink-2">
            <Tag tone={cr.status === 'APPROVED_AND_APPLIED' ? 'go' : 'neutral'}>
              {cr.status === 'AUTO_EXECUTED_GUARDRAIL' ? 'acted alone' : 'signed'}
            </Tag>
            <span className="font-mono">
              {cr.reviewed_by} at {clock(cr.reviewed_at)}
            </span>
          </p>
        )}
      </div>
    </article>
  );
};
