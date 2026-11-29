import crypto from 'node:crypto';
import { BayesianExperimentEngine } from '../bayesian/bayesianEngine.js';
import { ExperimentBackend } from '../flagsmith/flagsmithClient.js';
import { AgentAdvisor, AgentVerdict } from './agentAdvisor.js';
import {
  ExperimentBayesianReport,
  FlagsmithChangeRequest,
  FlagsmithConfirmation,
  FlagsmithExperimentDefinition,
} from '../flagsmith/types.js';

const KNOWN_AI_AGENT_PATTERNS = [
  /^@?flagr-autopilot/i,
  /^@?flagr-sentinel/i,
  /^@?flagr-agent/i,
  /^@?ai-agent/i,
  /^@?claude/i,
  /^@?codex/i,
  /^@?antigravity-bot/i,
];

export type ApprovalCode =
  | 'APPROVED_AND_APPLIED'
  | 'REJECTED_AGENT_SELF_APPROVAL'
  | 'REJECTED_OPERATOR_TOKEN'
  | 'REJECTED_AWAITING_FLAGSMITH_CONFIRMATION'
  | 'CR_NOT_PENDING'
  | 'CR_NOT_FOUND'
  | 'EXECUTION_FAILED';

export interface ApprovalDecision {
  allowed: boolean;
  code: ApprovalCode;
  changeRequest?: FlagsmithChangeRequest;
  message: string;
}

/**
 * Two agents and one gate, with deliberately unequal powers:
 *
 * - `@flagr-sentinel` may act alone, but only in one direction: when a variant breaches a
 *   guardrail it ends the Flagsmith experiment on control, the known-good state.
 * - `@flagr-autopilot` may only draft. When a variant looks like a winner it writes a change
 *   request containing the exact Flagsmith CLI command that would roll it out.
 * - Both agents' judgement comes from a model when one is configured (see `agentAdvisor.ts`),
 *   inside limits set here: a guardrail that crosses its limit ends the experiment whatever the
 *   model thinks; below the limit the model may end it early or keep watching; and a rollout can
 *   only be drafted for a variant the statistics have already cleared, which the model may decline.
 * - The gate runs that command only when (1) the approver presents the operator token, which no
 *   agent in this system holds, (2) the approver is not a known agent identity, and (3) Flagsmith's
 *   own results agree that the variant beats control.
 */
export class ChangeRequestGovernanceGate {
  private changeRequests: FlagsmithChangeRequest[] = [];
  private crCounter = 2040;
  private disarmedNoticeSent = new Set<string>();
  private lastStopAttempt = new Map<string, number>();
  private cycle: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly backend: ExperimentBackend,
    private readonly bayesian: BayesianExperimentEngine,
    private readonly operatorToken: string,
    /** The agents' judgement. Without it both agents act on the rules alone. */
    private readonly advisor: AgentAdvisor | null = null
  ) {}

  private heldBackNoticeSent = new Set<string>();

  public describeAgents(): { mode: 'model' | 'rules'; provider: string | null; model: string | null; recent: AgentVerdict[] } {
    const who = this.advisor?.describe();
    return {
      mode: this.advisor ? 'model' : 'rules',
      provider: who?.provider ?? null,
      model: who?.model ?? null,
      recent: this.advisor?.recent() ?? [],
    };
  }

  public isAgentIdentity(actorHandle: string, actorType?: 'AI_AGENT' | 'HUMAN_OPERATOR'): boolean {
    if (actorType === 'AI_AGENT') return true;
    return KNOWN_AI_AGENT_PATTERNS.some((re) => re.test(actorHandle.trim()));
  }

  private tokenMatches(presented: string | undefined): boolean {
    if (!presented) return false;
    const a = crypto.createHash('sha256').update(presented.trim()).digest();
    const b = crypto.createHash('sha256').update(this.operatorToken).digest();
    return crypto.timingSafeEqual(a, b);
  }

  public buildReports(): ExperimentBayesianReport[] {
    const envDoc = this.backend.getEnvironmentDocument();
    const exposures = this.backend.getExposures();
    const events = this.backend.getTrackedEvents();
    return this.backend
      .getExperiments()
      .map((exp) => this.bayesian.evaluateExperiment(exp, envDoc, exposures, events));
  }

  /**
   * One pass of the sentinel and the autopilot over every experiment. Passes are serialised, so
   * two requests arriving together cannot both end the same experiment.
   */
  public evaluateAutopilotCycle(): Promise<{
    reports: ExperimentBayesianReport[];
    newlyCreatedCRs: FlagsmithChangeRequest[];
    autoExecutedKillSwitches: FlagsmithChangeRequest[];
  }> {
    const run = this.cycle.then(() => this.runCycle());
    this.cycle = run.catch(() => undefined);
    return run;
  }

  private async runCycle(): Promise<{
    reports: ExperimentBayesianReport[];
    newlyCreatedCRs: FlagsmithChangeRequest[];
    autoExecutedKillSwitches: FlagsmithChangeRequest[];
  }> {
    const newlyCreatedCRs: FlagsmithChangeRequest[] = [];
    const autoExecutedKillSwitches: FlagsmithChangeRequest[] = [];

    for (const report of this.buildReports()) {
      const exp = this.backend.getExperimentByFeature(report.feature_name);
      if (!exp || exp.status !== 'RUNNING') continue;

      const breach = this.findGuardrailBreach(exp, report);
      if (breach) {
        const killed = await this.handleGuardrailBreach(exp, report, breach);
        if (killed) autoExecutedKillSwitches.push(killed);
        continue;
      }

      // Below the hard limit, the sentinel's model may still end the experiment early.
      const risk = this.advisor ? this.findGuardrailAtRisk(exp, report) : null;
      if (risk) {
        const verdict = this.advisor!.consult(
          'sentinel',
          `${exp.id}:${risk.variantKey}:${risk.metricId}`,
          `n${Math.floor(risk.exposures / 15)}`,
          ['stop', 'watch'],
          this.evidenceFor(exp, report, { guardrail_near_limit: risk })
        );
        if (verdict?.decision === 'stop') {
          const killed = await this.handleGuardrailBreach(exp, report, risk, verdict);
          if (killed) autoExecutedKillSwitches.push(killed);
          continue;
        }
        if (verdict) this.noteOnce('sentinel', exp.feature_name, verdict, risk.variantKey);
      }

      if (report.recommended_action === 'READY_FOR_PROMOTION_CR' && report.winning_variant_key) {
        const winner = report.winning_variant_key;
        let verdict: AgentVerdict | null = null;
        if (this.advisor && !this.hasOpenPromotion(exp)) {
          verdict = this.advisor.consult(
            'autopilot',
            `${exp.id}:${winner}`,
            `n${Math.floor(report.total_exposures / 60)}`,
            ['draft', 'wait'],
            this.evidenceFor(exp, report, { variant_cleared_by_the_rule: winner })
          );
          if (!verdict) continue; // The model is still deciding; nothing is drafted meanwhile.
          if (verdict.decision === 'wait') {
            this.noteOnce('autopilot', exp.feature_name, verdict, winner);
            continue;
          }
        }
        // "draft", or no model (or a failed call): the rule's verdict stands and says so.
        const drafted = this.draftPromotion(exp, report, winner, verdict);
        if (drafted) newlyCreatedCRs.push(drafted);
      }
    }

    await this.confirmPendingWithFlagsmith();
    return { reports: this.buildReports(), newlyCreatedCRs, autoExecutedKillSwitches };
  }

  /**
   * Flagsmith recomputes an experiment's results at most once every five minutes. The autopilot
   * spends that refresh only when it has something to confirm: a pending change request that
   * Flagsmith has not yet agreed with, and an open refresh window.
   */
  private async confirmPendingWithFlagsmith(): Promise<void> {
    for (const cr of this.changeRequests) {
      if (cr.status !== 'PENDING_HUMAN_APPROVAL') continue;
      await this.recomputeIfUseful(cr);
    }
    this.refreshConfirmations();
  }

  /**
   * Asks Flagsmith to recompute when that would tell us something new about a change request:
   * it is not confirmed yet, or it was confirmed by figures older than the request itself.
   * Does nothing while Flagsmith's five-minute refresh window is closed.
   */
  private async recomputeIfUseful(cr: FlagsmithChangeRequest): Promise<void> {
    const official = this.backend.getOfficialResults(cr.feature_name);
    const confirmedByFreshResults =
      cr.flagsmith_confirmation?.status === 'CONFIRMED' &&
      official?.as_of !== null &&
      official?.as_of !== undefined &&
      Date.parse(official.as_of) >= Date.parse(cr.created_at);
    if (confirmedByFreshResults) return;
    const allowedAt = official?.next_refresh_allowed_at ? Date.parse(official.next_refresh_allowed_at) : 0;
    if (Date.now() < allowedAt) return;
    await this.backend.fetchOfficialResults(cr.feature_name, { requestRecompute: true }).catch(() => undefined);
  }

  private findGuardrailBreach(
    exp: FlagsmithExperimentDefinition,
    report: ExperimentBayesianReport
  ): { variantKey: string; metricLabel: string; observed: number; threshold: number; unit: string } | null {
    // When several arms or metrics are past their limit, report the one furthest past it.
    let worst: { variantKey: string; metricLabel: string; observed: number; threshold: number; unit: string } | null = null;
    let worstRatio = 0;
    for (const metric of exp.metrics.filter((m) => m.role === 'GUARDRAIL')) {
      for (const stat of report.metric_reports[metric.id] || []) {
        if (
          stat.guardrail_breached &&
          stat.allocated_weight_pct > 0 &&
          stat.variant_key !== exp.control_variant_key &&
          // A handful of sessions is noise, not a regression; so are one or two failed requests.
          stat.exposures >= 20 &&
          (metric.aggregation !== 'OCCURRENCE' || stat.unique_conversions >= 3)
        ) {
          const threshold = metric.guardrail_threshold ?? 0;
          const ratio = threshold > 0 ? stat.observed_rate_or_mean / threshold : Number.MAX_VALUE;
          if (ratio > worstRatio) {
            worstRatio = ratio;
            worst = {
              variantKey: stat.variant_key,
              metricLabel: metric.label,
              observed: stat.observed_rate_or_mean,
              threshold,
              unit: metric.unit,
            };
          }
        }
      }
    }
    return worst;
  }

  /**
   * A guardrail that has not crossed its limit but has used two thirds of it on a challenger arm with
   * enough traffic to mean something. This is the band in which the sentinel's model decides.
   */
  private findGuardrailAtRisk(
    exp: FlagsmithExperimentDefinition,
    report: ExperimentBayesianReport
  ): { variantKey: string; metricId: string; metricLabel: string; observed: number; threshold: number; unit: string; exposures: number } | null {
    for (const metric of exp.metrics.filter((m) => m.role === 'GUARDRAIL' && m.guardrail_threshold)) {
      const threshold = metric.guardrail_threshold as number;
      for (const stat of report.metric_reports[metric.id] || []) {
        if (
          !stat.guardrail_breached &&
          stat.allocated_weight_pct > 0 &&
          stat.variant_key !== exp.control_variant_key &&
          stat.exposures >= 20 &&
          stat.observed_rate_or_mean >= threshold * 0.65
        ) {
          return {
            variantKey: stat.variant_key,
            metricId: metric.id,
            metricLabel: metric.label,
            observed: stat.observed_rate_or_mean,
            threshold,
            unit: metric.unit,
            exposures: stat.exposures,
          };
        }
      }
    }
    return null;
  }

  /** What a model is shown: the experiment, every metric per arm, and the question at hand. */
  private evidenceFor(exp: FlagsmithExperimentDefinition, report: ExperimentBayesianReport, question: object): object {
    return {
      experiment: exp.title,
      hypothesis: exp.hypothesis,
      control_arm: exp.control_variant_key,
      total_exposures: report.total_exposures,
      minimum_sample_per_arm: exp.min_sample_size_per_arm,
      sample_ratio_p_value: report.srm_p_value,
      ...question,
      metrics: exp.metrics.map((metric) => ({
        name: metric.label,
        role: metric.role.toLowerCase(),
        unit: metric.unit,
        better_when: metric.direction === 'DECREASE' ? 'lower' : 'higher',
        guardrail_limit: metric.guardrail_threshold ?? null,
        arms: (report.metric_reports[metric.id] || []).map((s) => ({
          arm: s.variant_key,
          traffic_share_pct: s.allocated_weight_pct,
          exposures: s.exposures,
          observed: s.observed_rate_or_mean,
          chance_to_beat_control_pct: s.variant_key === exp.control_variant_key ? null : s.chance_to_beat_control_pct,
          expected_lift_pct: s.variant_key === exp.control_variant_key ? null : s.expected_lift_pct,
          past_guardrail_limit: s.guardrail_breached,
        })),
      })),
    };
  }

  private hasOpenPromotion(exp: FlagsmithExperimentDefinition): boolean {
    return this.changeRequests.some(
      (cr) =>
        cr.feature_name === exp.feature_name &&
        cr.action_type === 'PROMOTE_WINNING_VARIANT' &&
        cr.experiment_id === exp.id &&
        (cr.status === 'PENDING_HUMAN_APPROVAL' || cr.status === 'APPROVED_AND_APPLIED')
    );
  }

  /** Logs a model's decision not to act, once per decision. */
  private noteOnce(role: 'sentinel' | 'autopilot', featureName: string, verdict: AgentVerdict, variantKey: string): void {
    const id = `${role}:${featureName}:${variantKey}:${verdict.decided_at}`;
    if (this.heldBackNoticeSent.has(id)) return;
    this.heldBackNoticeSent.add(id);
    const failed = verdict.decision === null;
    this.backend.recordAudit({
      actor: `@flagr-${role}`,
      actor_type: 'AI_AGENT',
      action: failed
        ? 'AGENT_MODEL_UNAVAILABLE'
        : role === 'sentinel'
          ? 'SENTINEL_KEEPS_WATCHING'
          : 'AUTOPILOT_HOLDS_BACK',
      feature_name: featureName,
      details: failed
        ? `${verdict.model} could not be consulted about "${variantKey}" (${verdict.error}). The rules alone apply.`
        : `${verdict.model} on "${variantKey}": ${verdict.rationale}`,
    });
  }

  private currentWeights(featureName: string): Record<string, number> {
    const state = this.backend.getEnvironmentDocument().feature_states.find((f) => f.feature.name === featureName);
    const weights: Record<string, number> = {};
    for (const arm of state?.multivariate_feature_state_values || []) {
      weights[arm.key] = arm.default_percentage_allocation;
    }
    return weights;
  }

  private weightsAfter(featureName: string, servedKey: string): Record<string, number> {
    const weights = this.currentWeights(featureName);
    for (const key of Object.keys(weights)) weights[key] = key === servedKey ? 100 : 0;
    return weights;
  }

  private async handleGuardrailBreach(
    exp: FlagsmithExperimentDefinition,
    report: ExperimentBayesianReport,
    breach: { variantKey: string; metricLabel: string; observed: number; threshold: number; unit: string },
    /** Set when the model chose to stop before the limit was crossed. */
    early: AgentVerdict | null = null
  ): Promise<FlagsmithChangeRequest | null> {
    const summary = early
      ? `Variant "${breach.variantKey}" is at ${breach.observed}${breach.unit} on "${breach.metricLabel}", close to its limit of ${breach.threshold}${breach.unit}, and ${early.model} judged that enough to stop: ${early.rationale}`
      : `Variant "${breach.variantKey}" breached "${breach.metricLabel}": ${breach.observed}${breach.unit} against a limit of ${breach.threshold}${breach.unit}.`;
    const command = this.backend.describeCompleteCommand(exp.feature_name, { decision: 'control' });

    if (!(await this.backend.isSentinelArmed())) {
      if (!this.disarmedNoticeSent.has(exp.feature_name)) {
        this.disarmedNoticeSent.add(exp.feature_name);
        this.backend.recordAudit({
          actor: '@flagr-sentinel',
          actor_type: 'AI_AGENT',
          action: 'GUARDRAIL_BREACH_SENTINEL_DISARMED',
          feature_name: exp.feature_name,
          details: `${summary} The flagr_sentinel_armed flag is off in Flagsmith, so no action was taken.`,
          cli_equivalent: command,
        });
      }
      return null;
    }

    // If the stop itself failed (Flagsmith unreachable, say), retry at most every 30 seconds
    // instead of logging a failure on every request.
    const lastAttempt = this.lastStopAttempt.get(exp.feature_name) ?? 0;
    if (Date.now() - lastAttempt < 30_000) return null;
    this.lastStopAttempt.set(exp.feature_name, Date.now());

    const previousWeights = this.currentWeights(exp.feature_name);
    const proposedWeights = this.weightsAfter(exp.feature_name, exp.control_variant_key);
    const result = await this.backend.completeExperiment(exp.feature_name, { decision: 'control' });
    const primary = (report.metric_reports[report.primary_metric_id] || []).find(
      (s) => s.variant_key === breach.variantKey
    );
    const succeeded = result.exit_code === 0;

    const cr: FlagsmithChangeRequest = {
      id: `CR-${++this.crCounter}`,
      experiment_id: exp.id,
      feature_name: exp.feature_name,
      title: `Guardrail stop: ${exp.feature_name} back to control`,
      proposed_by: '@flagr-sentinel',
      proposed_by_type: 'AI_AGENT',
      action_type: 'EMERGENCY_KILL_SWITCH',
      target_variant_key: breach.variantKey,
      previous_weights: previousWeights,
      proposed_weights: proposedWeights,
      justification: succeeded
        ? `${summary} The sentinel ended the Flagsmith experiment on control, so every identity is back on the known-good arm. Flagsmith computes the final results once the last events have arrived.`
        : `${summary} The sentinel tried to end the Flagsmith experiment on control, but the CLI call failed: ${result.stderr || result.stdout}`,
      cli_command: command,
      bayesian_snapshot: {
        chance_to_beat_control_pct: primary?.chance_to_beat_control_pct ?? 0,
        expected_lift_pct: primary?.expected_lift_pct ?? 0,
        sample_size: report.total_exposures,
        srm_p_value: report.srm_p_value,
      },
      status: succeeded ? 'AUTO_EXECUTED_GUARDRAIL' : 'EXECUTION_FAILED',
      execution: {
        exit_code: result.exit_code,
        stderr: result.stderr,
        duration_ms: result.duration_ms,
        executed_at: result.executed_at,
      },
      agent: early ? agentStamp(early) : undefined,
      reviewed_by: '@flagr-sentinel (automatic, control only)',
      reviewed_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    this.changeRequests.unshift(cr);

    // Any promotion that was waiting on this experiment is moot now.
    this.changeRequests = this.changeRequests.filter(
      (other) => !(other.feature_name === exp.feature_name && other.status === 'PENDING_HUMAN_APPROVAL')
    );

    this.backend.recordAudit({
      actor: '@flagr-sentinel',
      actor_type: 'AI_AGENT',
      action: succeeded ? 'EXPERIMENT_ENDED_ON_CONTROL' : 'GUARDRAIL_STOP_FAILED',
      feature_name: exp.feature_name,
      details: cr.justification,
      cli_equivalent: command,
    });
    return succeeded ? cr : null;
  }

  private draftPromotion(
    exp: FlagsmithExperimentDefinition,
    report: ExperimentBayesianReport,
    winningKey: string,
    verdict: AgentVerdict | null = null
  ): FlagsmithChangeRequest | null {
    const existing = this.changeRequests.find(
      (cr) =>
        cr.feature_name === exp.feature_name &&
        cr.action_type === 'PROMOTE_WINNING_VARIANT' &&
        cr.experiment_id === exp.id &&
        (cr.status === 'PENDING_HUMAN_APPROVAL' || cr.status === 'APPROVED_AND_APPLIED')
    );
    if (existing) return null;

    const winStat = (report.metric_reports[report.primary_metric_id] || []).find(
      (s) => s.variant_key === winningKey
    );
    const command = this.backend.describeCompleteCommand(exp.feature_name, {
      decision: 'variant',
      variantKey: winningKey,
    });

    const cr: FlagsmithChangeRequest = {
      id: `CR-${++this.crCounter}`,
      experiment_id: exp.id,
      feature_name: exp.feature_name,
      title: `Roll out "${winningKey}" to 100% on ${exp.feature_name}`,
      proposed_by: '@flagr-autopilot',
      proposed_by_type: 'AI_AGENT',
      action_type: 'PROMOTE_WINNING_VARIANT',
      target_variant_key: winningKey,
      previous_weights: this.currentWeights(exp.feature_name),
      proposed_weights: this.weightsAfter(exp.feature_name, winningKey),
      justification: `Flagr's live read gives "${winningKey}" a ${winStat?.chance_to_beat_control_pct ?? 0}% chance to beat control (${
        (winStat?.expected_lift_pct ?? 0) >= 0 ? '+' : ''
      }${winStat?.expected_lift_pct ?? 0}% expected lift) over ${report.total_exposures} exposures, with no sample ratio mismatch (p=${report.srm_p_value}). ${
        verdict?.decision === 'draft'
          ? `${verdict.model} reviewed every metric and chose to draft: ${verdict.rationale} `
          : verdict
            ? `The model could not be consulted (${verdict.error}), so this draft rests on the statistical rule alone. `
            : ''
      }Approval needs a human operator and Flagsmith's own results to agree.`,
      agent: verdict?.decision === 'draft' ? agentStamp(verdict) : undefined,
      cli_command: command,
      bayesian_snapshot: {
        chance_to_beat_control_pct: winStat?.chance_to_beat_control_pct ?? 0,
        expected_lift_pct: winStat?.expected_lift_pct ?? 0,
        sample_size: report.total_exposures,
        srm_p_value: report.srm_p_value,
      },
      flagsmith_confirmation: this.checkFlagsmithConfirmation(exp, winningKey),
      status: 'PENDING_HUMAN_APPROVAL',
      created_at: new Date().toISOString(),
    };
    this.changeRequests.unshift(cr);

    this.backend.recordAudit({
      actor: '@flagr-autopilot',
      actor_type: 'AI_AGENT',
      action: 'CHANGE_REQUEST_DRAFTED',
      feature_name: exp.feature_name,
      details: `Drafted ${cr.id}: roll out "${winningKey}" to 100% (${cr.bayesian_snapshot.chance_to_beat_control_pct}% chance to beat control). Waiting for a human operator.`,
      cli_equivalent: command,
    });
    return cr;
  }

  /**
   * Compares a proposed rollout with the results Flagsmith last computed for the experiment's
   * primary metric. Flagr's own read can draft a change, but it cannot confirm one.
   */
  public checkFlagsmithConfirmation(exp: FlagsmithExperimentDefinition, variantKey: string): FlagsmithConfirmation {
    const official = this.backend.getOfficialResults(exp.feature_name);
    const primary = exp.metrics.find((m) => m.role === 'PRIMARY') || exp.metrics[0];
    const row = official?.metrics[primary.id]?.find((r) => r.variant_key === variantKey);

    if (!official || !official.as_of || !row) {
      return {
        status: 'AWAITING_RESULTS',
        detail: 'Flagsmith has not computed results for this experiment yet. Refresh them and try again.',
        chance_to_win_pct: null,
        lift_pct: null,
        as_of: official?.as_of ?? null,
      };
    }
    if (row.chance_to_win_pct === null) {
      return {
        status: 'AWAITING_RESULTS',
        detail: `Flagsmith is still collecting data for "${variantKey}" (it needs 50 identities and 5 conversions per arm).`,
        chance_to_win_pct: null,
        lift_pct: null,
        as_of: official.as_of,
      };
    }
    if (official.srm_p_value !== null && official.srm_p_value < 0.001) {
      return {
        status: 'NOT_CONFIRMED',
        detail: `Flagsmith reports a sample ratio mismatch (p=${official.srm_p_value}); its results should not be acted on.`,
        chance_to_win_pct: row.chance_to_win_pct,
        lift_pct: row.lift_pct,
        as_of: official.as_of,
      };
    }
    const confirmed = row.chance_to_win_pct >= exp.win_probability_threshold;
    return {
      status: confirmed ? 'CONFIRMED' : 'NOT_CONFIRMED',
      detail: confirmed
        ? `Flagsmith gives "${variantKey}" a ${row.chance_to_win_pct}% chance to beat control (lift ${row.lift_pct}%).`
        : `Flagsmith gives "${variantKey}" a ${row.chance_to_win_pct}% chance to beat control, below the ${exp.win_probability_threshold}% needed.`,
      chance_to_win_pct: row.chance_to_win_pct,
      lift_pct: row.lift_pct,
      as_of: official.as_of,
    };
  }

  /** Re-checks every pending change request against Flagsmith's latest results. */
  public refreshConfirmations(): void {
    for (const cr of this.changeRequests) {
      if (cr.status !== 'PENDING_HUMAN_APPROVAL') continue;
      const exp = this.backend.getExperimentByFeature(cr.feature_name);
      if (exp) cr.flagsmith_confirmation = this.checkFlagsmithConfirmation(exp, cr.target_variant_key);
    }
  }

  /**
   * The approval gate. On success it runs the change request's Flagsmith CLI command, which ends
   * the experiment with the winning variant at 100%.
   */
  public async approveChangeRequest(
    changeRequestId: string,
    reviewerHandle: string,
    reviewerType: 'AI_AGENT' | 'HUMAN_OPERATOR' = 'HUMAN_OPERATOR',
    operatorToken?: string
  ): Promise<ApprovalDecision> {
    const cr = this.changeRequests.find((item) => item.id === changeRequestId);
    if (!cr) {
      return { allowed: false, code: 'CR_NOT_FOUND', message: `Change request "${changeRequestId}" not found.` };
    }
    if (cr.status !== 'PENDING_HUMAN_APPROVAL') {
      return {
        allowed: false,
        code: 'CR_NOT_PENDING',
        changeRequest: cr,
        message: `${cr.id} is ${cr.status} and cannot be approved again.`,
      };
    }

    if (this.isAgentIdentity(reviewerHandle, reviewerType)) {
      const reason = `Blocked "${reviewerHandle}": an AI agent cannot approve a production rollout (${cr.id} on ${cr.feature_name}). A human operator must sign off.`;
      this.backend.recordAudit({
        actor: reviewerHandle,
        actor_type: 'AI_AGENT',
        action: 'REJECTED_AGENT_SELF_APPROVAL',
        feature_name: cr.feature_name,
        details: reason,
        cli_equivalent: `# not run: ${cr.cli_command}`,
      });
      return {
        allowed: false,
        code: 'REJECTED_AGENT_SELF_APPROVAL',
        changeRequest: { ...cr, rejection_reason: reason },
        message: reason,
      };
    }

    // Calling yourself a human is not enough: the approver must hold the operator token.
    if (!this.tokenMatches(operatorToken)) {
      const reason = `Blocked "${reviewerHandle}": missing or wrong operator token for ${cr.id}. The token is printed on the Flagr server console and saved in .flagsmith-local/operator-token.`;
      this.backend.recordAudit({
        actor: reviewerHandle,
        actor_type: 'HUMAN_OPERATOR',
        action: 'REJECTED_OPERATOR_TOKEN',
        feature_name: cr.feature_name,
        details: reason,
        cli_equivalent: `# not run: ${cr.cli_command}`,
      });
      return {
        allowed: false,
        code: 'REJECTED_OPERATOR_TOKEN',
        changeRequest: { ...cr, rejection_reason: reason },
        message: reason,
      };
    }

    const exp = this.backend.getExperimentByFeature(cr.feature_name);
    if (exp) {
      // Use the freshest figures Flagsmith will give: recompute if its window is open, and in any
      // case re-read what it has.
      await this.recomputeIfUseful(cr);
      await this.backend.fetchOfficialResults(cr.feature_name).catch(() => undefined);
      cr.flagsmith_confirmation = this.checkFlagsmithConfirmation(exp, cr.target_variant_key);
    }
    if (cr.flagsmith_confirmation?.status !== 'CONFIRMED') {
      const reason = `${cr.id} is not confirmed by Flagsmith's own results, so it was not applied. ${cr.flagsmith_confirmation?.detail ?? ''}`.trim();
      this.backend.recordAudit({
        actor: reviewerHandle,
        actor_type: 'HUMAN_OPERATOR',
        action: 'REJECTED_AWAITING_FLAGSMITH_CONFIRMATION',
        feature_name: cr.feature_name,
        details: reason,
        cli_equivalent: `# not run: ${cr.cli_command}`,
      });
      return {
        allowed: false,
        code: 'REJECTED_AWAITING_FLAGSMITH_CONFIRMATION',
        changeRequest: cr,
        message: reason,
      };
    }

    const result = await this.backend.completeExperiment(cr.feature_name, {
      decision: 'variant',
      variantKey: cr.target_variant_key,
    });
    cr.execution = {
      exit_code: result.exit_code,
      stderr: result.stderr,
      duration_ms: result.duration_ms,
      executed_at: result.executed_at,
    };
    cr.reviewed_by = reviewerHandle;
    cr.reviewed_at = new Date().toISOString();

    if (result.exit_code !== 0) {
      cr.status = 'EXECUTION_FAILED';
      const reason = `${cr.id} was approved by ${reviewerHandle}, but the Flagsmith CLI call failed (exit ${result.exit_code}): ${result.stderr || result.stdout}`;
      this.backend.recordAudit({
        actor: reviewerHandle,
        actor_type: 'HUMAN_OPERATOR',
        action: 'ROLLOUT_FAILED',
        feature_name: cr.feature_name,
        details: reason,
        cli_equivalent: cr.cli_command,
      });
      return { allowed: false, code: 'EXECUTION_FAILED', changeRequest: cr, message: reason };
    }

    cr.status = 'APPROVED_AND_APPLIED';
    const message = `${reviewerHandle} approved ${cr.id}. Flagsmith ended the experiment and now serves "${cr.target_variant_key}" to 100% of traffic on ${cr.feature_name}.`;
    this.backend.recordAudit({
      actor: reviewerHandle,
      actor_type: 'HUMAN_OPERATOR',
      action: 'WINNER_ROLLED_OUT',
      feature_name: cr.feature_name,
      details: message,
      cli_equivalent: cr.cli_command,
    });
    return { allowed: true, code: 'APPROVED_AND_APPLIED', changeRequest: cr, message };
  }

  public getChangeRequests(): FlagsmithChangeRequest[] {
    return this.changeRequests;
  }

  /** Forgets change requests for a feature whose Flagsmith experiment was replaced by a new one. */
  /** The sign-off slips, for saving across a restart. */
  public exportState(): { change_requests: FlagsmithChangeRequest[]; cr_counter: number } {
    return { change_requests: this.changeRequests, cr_counter: this.crCounter };
  }

  /** Puts back slips saved by an earlier run. Ids continue after the highest one seen. */
  public restoreState(saved: { change_requests?: FlagsmithChangeRequest[]; cr_counter?: number }): void {
    if (!Array.isArray(saved.change_requests) || this.changeRequests.length > 0) return;
    this.changeRequests = saved.change_requests;
    const highest = Math.max(0, ...saved.change_requests.map((cr) => Number(/(\d+)$/.exec(cr.id)?.[1] ?? 0)));
    this.crCounter = Math.max(this.crCounter, saved.cr_counter ?? 0, highest);
  }

  public reset(featureName?: string): void {
    if (!featureName) {
      this.changeRequests = [];
      this.disarmedNoticeSent.clear();
      this.lastStopAttempt.clear();
      return;
    }
    this.changeRequests = this.changeRequests.filter((cr) => cr.feature_name !== featureName);
    this.disarmedNoticeSent.delete(featureName);
    this.lastStopAttempt.delete(featureName);
  }
}

function agentStamp(verdict: AgentVerdict): NonNullable<FlagsmithChangeRequest['agent']> {
  return {
    provider: verdict.provider,
    model: verdict.model,
    decision: verdict.decision ?? '',
    rationale: verdict.rationale,
    latency_ms: verdict.latency_ms,
    decided_at: verdict.decided_at,
  };
}
