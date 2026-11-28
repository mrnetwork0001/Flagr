import { BayesianExperimentEngine } from '../bayesian/bayesianEngine.js';
import { FlagsmithEngineClient } from '../flagsmith/flagsmithClient.js';
import {
  ExperimentBayesianReport,
  FlagsmithChangeRequest,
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

export class ChangeRequestGovernanceGate {
  private changeRequests: FlagsmithChangeRequest[] = [];
  private crCounter = 2040;

  constructor(
    private readonly client: FlagsmithEngineClient,
    private readonly bayesian: BayesianExperimentEngine
  ) {}

  public isAgentIdentity(actorHandle: string, actorType?: 'AI_AGENT' | 'HUMAN_OPERATOR'): boolean {
    if (actorType === 'AI_AGENT') return true;
    return KNOWN_AI_AGENT_PATTERNS.some((re) => re.test(actorHandle.trim()));
  }

  /**
   * Runs the Autonomous Experimentation Autopilot & Guardrail Sentinel loop across all experiments:
   * 1. `@flagr-sentinel` checks for guardrail breaches and immediately triggers a 0% kill-switch on offending variants.
   * 2. `@flagr-autopilot` checks for >= 95% Bayesian winners and drafts a Human-Gated Change Request (`CR-XXXX`).
   */
  public evaluateAutopilotCycle(): {
    reports: ExperimentBayesianReport[];
    newlyCreatedCRs: FlagsmithChangeRequest[];
    autoExecutedKillSwitches: FlagsmithChangeRequest[];
  } {
    const envDoc = this.client.getEnvironmentDocument();
    const experiments = this.client.getExperiments();
    const exposures = this.client.getExposures();
    const events = this.client.getTrackedEvents();

    const reports: ExperimentBayesianReport[] = [];
    const newlyCreatedCRs: FlagsmithChangeRequest[] = [];
    const autoExecutedKillSwitches: FlagsmithChangeRequest[] = [];

    for (const exp of experiments) {
      const report = this.bayesian.evaluateExperiment(exp, envDoc, exposures, events);
      reports.push(report);

      const featureState = envDoc.feature_states.find(
        (f) => f.feature.name === exp.feature_name
      );
      if (!featureState) continue;

      // 1. Check Guardrail Breach -> Autonomous Kill-Switch by @flagr-sentinel
      for (const metric of exp.metrics.filter((m) => m.role === 'GUARDRAIL')) {
        const mStats = report.metric_reports[metric.id] || [];
        for (const vStat of mStats) {
          if (
            vStat.guardrail_breached &&
            vStat.allocated_weight_pct > 0 &&
            vStat.variant_key !== exp.control_variant_key
          ) {
            const prevWeights: Record<string, number> = {};
            for (const opt of featureState.multivariate_feature_state_values) {
              prevWeights[opt.key] = opt.default_percentage_allocation;
            }

            // Shift offending variant to 0% and redistribute equally to healthy active variants
            const healthyOptions = featureState.multivariate_feature_state_values.filter(
              (o) => o.key !== vStat.variant_key && o.default_percentage_allocation > 0
            );
            if (healthyOptions.length > 0) {
              const newWeights: Record<string, number> = {};
              for (const opt of featureState.multivariate_feature_state_values) {
                newWeights[opt.key] = 0;
              }
              const baseShare = Math.floor(100 / healthyOptions.length);
              let remainder = 100 - baseShare * healthyOptions.length;
              for (const hOpt of healthyOptions) {
                newWeights[hOpt.key] = baseShare + (remainder > 0 ? 1 : 0);
                if (remainder > 0) remainder--;
              }

              const crId = `CR-${++this.crCounter}`;
              const cliCommand = `flagsmith api /environments/${envDoc.api_key}/features/${exp.feature_name}/ --method PATCH --data '${JSON.stringify({ weights: newWeights })}'`;

              this.client.updateMultivariateWeights(
                exp.feature_name,
                newWeights,
                '@flagr-sentinel',
                'AI_AGENT',
                `Emergency Guardrail Kill-Switch (${crId}): Variant "${vStat.variant_key}" breached "${metric.label}" (${vStat.observed_rate_or_mean}${metric.unit} > ${metric.guardrail_threshold}${metric.unit})`
              );

              const cr: FlagsmithChangeRequest = {
                id: crId,
                experiment_id: exp.id,
                feature_name: exp.feature_name,
                title: `Emergency Kill-Switch: Isolate ${vStat.variant_key} on ${exp.feature_name}`,
                proposed_by: '@flagr-sentinel',
                proposed_by_type: 'AI_AGENT',
                action_type: 'EMERGENCY_KILL_SWITCH',
                target_variant_key: vStat.variant_key,
                previous_weights: prevWeights,
                proposed_weights: newWeights,
                justification: `Hard guardrail breach on "${metric.label}": observed ${vStat.observed_rate_or_mean}${metric.unit} exceeded threshold ${metric.guardrail_threshold}${metric.unit}. Zeroed out ${vStat.variant_key} to protect production traffic.`,
                cli_command: cliCommand,
                bayesian_snapshot: {
                  chance_to_beat_control_pct: vStat.chance_to_beat_control_pct,
                  expected_lift_pct: vStat.expected_lift_pct,
                  sample_size: report.total_exposures,
                  srm_p_value: report.srm_p_value,
                },
                status: 'AUTO_EXECUTED_GUARDRAIL',
                reviewed_by: '@flagr-sentinel (Automated Circuit Breaker)',
                reviewed_at: new Date().toISOString(),
                created_at: new Date().toISOString(),
              };

              this.changeRequests.unshift(cr);
              autoExecutedKillSwitches.push(cr);
            }
          }
        }
      }

      // 2. Check Bayesian Winner -> Draft Human-Gated Change Request by @flagr-autopilot
      if (
        report.recommended_action === 'READY_FOR_PROMOTION_CR' &&
        report.winning_variant_key
      ) {
        const existingPending = this.changeRequests.find(
          (cr) =>
            cr.feature_name === exp.feature_name &&
            cr.action_type === 'PROMOTE_WINNING_VARIANT' &&
            (cr.status === 'PENDING_HUMAN_APPROVAL' || cr.status === 'APPROVED_AND_APPLIED')
        );

        if (!existingPending) {
          const prevWeights: Record<string, number> = {};
          const proposedWeights: Record<string, number> = {};
          for (const opt of featureState.multivariate_feature_state_values) {
            prevWeights[opt.key] = opt.default_percentage_allocation;
            proposedWeights[opt.key] = opt.key === report.winning_variant_key ? 100 : 0;
          }

          const primaryStats = report.metric_reports[report.primary_metric_id] || [];
          const winStat = primaryStats.find(
            (s) => s.variant_key === report.winning_variant_key
          );

          const crId = `CR-${++this.crCounter}`;
          const cliCommand = `flagsmith api /environments/${envDoc.api_key}/features/${exp.feature_name}/ --method PATCH --data '${JSON.stringify({ weights: proposedWeights })}'`;

          const cr: FlagsmithChangeRequest = {
            id: crId,
            experiment_id: exp.id,
            feature_name: exp.feature_name,
            title: `Promote Winner "${report.winning_variant_key}" to 100% on ${exp.feature_name}`,
            proposed_by: '@flagr-autopilot',
            proposed_by_type: 'AI_AGENT',
            action_type: 'PROMOTE_WINNING_VARIANT',
            target_variant_key: report.winning_variant_key,
            previous_weights: prevWeights,
            proposed_weights: proposedWeights,
            justification: `Variant "${report.winning_variant_key}" achieved ${winStat?.chance_to_beat_control_pct ?? 95}% Bayesian Chance to Beat Control (+${winStat?.expected_lift_pct ?? 0}% expected relative lift) across ${report.total_exposures} exposures with clean SRM (p=${report.srm_p_value}). Awaiting deterministic human sign-off.`,
            cli_command: cliCommand,
            bayesian_snapshot: {
              chance_to_beat_control_pct: winStat?.chance_to_beat_control_pct ?? 95,
              expected_lift_pct: winStat?.expected_lift_pct ?? 0,
              sample_size: report.total_exposures,
              srm_p_value: report.srm_p_value,
            },
            status: 'PENDING_HUMAN_APPROVAL',
            created_at: new Date().toISOString(),
          };

          this.changeRequests.unshift(cr);
          newlyCreatedCRs.push(cr);

          this.client.recordAudit({
            actor: '@flagr-autopilot',
            actor_type: 'AI_AGENT',
            action: 'CHANGE_REQUEST_DRAFTED',
            feature_name: exp.feature_name,
            details: `Drafted ${crId} to promote "${report.winning_variant_key}" to 100% traffic (${cr.bayesian_snapshot.chance_to_beat_control_pct}% win prob, +${cr.bayesian_snapshot.expected_lift_pct}% lift). Requires human approval.`,
            cli_equivalent: cliCommand,
          });
        }
      }
    }

    return {
      reports,
      newlyCreatedCRs,
      autoExecutedKillSwitches,
    };
  }

  /**
   * Deterministic Human Change-Request Approval Gate.
   * Rejects any AI agent attempting to approve a production rollout promotion.
   */
  public approveChangeRequest(
    changeRequestId: string,
    reviewerHandle: string,
    reviewerType: 'AI_AGENT' | 'HUMAN_OPERATOR' = 'HUMAN_OPERATOR'
  ): {
    allowed: boolean;
    code: 'APPROVED_AND_APPLIED' | 'REJECTED_AGENT_SELF_APPROVAL' | 'CR_NOT_FOUND';
    changeRequest?: FlagsmithChangeRequest;
    message: string;
  } {
    const cr = this.changeRequests.find((item) => item.id === changeRequestId);
    if (!cr) {
      return {
        allowed: false,
        code: 'CR_NOT_FOUND',
        message: `Change Request "${changeRequestId}" not found.`,
      };
    }

    // DETERMINISTIC HUMAN SAFETY GATE: Never allow an AI agent to approve production rollout promotions
    if (this.isAgentIdentity(reviewerHandle, reviewerType)) {
      const rejectionReason = `Deterministic Governance Gate Blocked "${reviewerHandle}": AI Agents are strictly prohibited from self-approving 100% production traffic rollouts (${cr.id} on ${cr.feature_name}). Human operator sign-off required.`;

      this.client.recordAudit({
        actor: reviewerHandle,
        actor_type: 'AI_AGENT',
        action: 'REJECTED_AGENT_SELF_APPROVAL',
        feature_name: cr.feature_name,
        details: rejectionReason,
        cli_equivalent: `# BLOCKED BY GOVERNANCE GATE: ${cr.cli_command}`,
      });

      return {
        allowed: false,
        code: 'REJECTED_AGENT_SELF_APPROVAL',
        changeRequest: {
          ...cr,
          rejection_reason: rejectionReason,
        },
        message: rejectionReason,
      };
    }

    // Verified human operator approval -> apply weights in Flagsmith
    this.client.updateMultivariateWeights(
      cr.feature_name,
      cr.proposed_weights,
      reviewerHandle,
      'HUMAN_OPERATOR',
      `Approved Change Request ${cr.id}: Promoted winning variant "${cr.target_variant_key}" to 100% traffic`
    );
    this.client.setExperimentStatus(cr.feature_name, 'PROMOTED_WINNER');

    cr.status = 'APPROVED_AND_APPLIED';
    cr.reviewed_by = reviewerHandle;
    cr.reviewed_at = new Date().toISOString();

    return {
      allowed: true,
      code: 'APPROVED_AND_APPLIED',
      changeRequest: cr,
      message: `Human operator "${reviewerHandle}" approved ${cr.id}. Variant "${cr.target_variant_key}" promoted to 100% traffic on ${cr.feature_name}.`,
    };
  }

  public getChangeRequests(): FlagsmithChangeRequest[] {
    return this.changeRequests;
  }

  public reset(): void {
    this.changeRequests = [];
    this.crCounter = 2040;
  }
}
