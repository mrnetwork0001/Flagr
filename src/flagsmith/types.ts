export type FlagsmithMetricAggregation = 'OCCURRENCE' | 'COUNT' | 'SUM' | 'MEAN';
export type FlagsmithMetricDirection = 'INCREASE' | 'DECREASE';
export type FlagsmithMetricRole = 'PRIMARY' | 'SECONDARY' | 'GUARDRAIL';

export interface FlagsmithTrait {
  trait_key: string;
  trait_value: string | number | boolean;
}

/**
 * One arm of a multivariate flag as Flagr shows it. `id` is the Flagsmith multivariate option id
 * (0 for the control arm, which is the flag's own value and has no option id).
 */
export interface FlagsmithMultivariateOption {
  id: number;
  key: string;
  label: string;
  value: string | number | boolean;
  default_percentage_allocation: number;
  description: string;
  config_payload: Record<string, unknown>;
}

export interface FlagsmithFeatureState {
  feature: {
    id: number;
    name: string;
    type: 'MULTIVARIATE' | 'STANDARD';
    description: string;
  };
  enabled: boolean;
  multivariate_feature_state_values: FlagsmithMultivariateOption[];
  updated_at: string;
}

/**
 * Flagr's view of the Flagsmith environment it is connected to: the flags it cares about, with the
 * traffic split currently in force (the experiment rollout while one runs, the flag's own weights
 * once it has ended). Built from the Flagsmith API, never invented locally.
 */
export interface FlagsmithEnvironmentDocument {
  api_key: string;
  name: string;
  project: {
    id: number;
    name: string;
  };
  feature_states: FlagsmithFeatureState[];
  updated_at: string;
}

export interface FlagsmithEvaluatedFlag {
  feature_id: number;
  feature_name: string;
  enabled: boolean;
  variant_key: string;
  variant_label: string;
  value: string | number | boolean;
  config_payload: Record<string, unknown>;
  allocation_reason: 'MULTIVARIATE_HASH_BUCKET' | 'SEGMENT_OVERRIDE' | 'KILL_SWITCH_DISABLED' | 'DEFAULT_FALLBACK';
  /** The reason string Flagsmith returned for this evaluation, e.g. `SPLIT; weight=33.0`. */
  flagsmith_reason: string;
  /** True when Flagsmith reports this identity as enrolled in a running experiment on the flag. */
  in_experiment: boolean;
  flagsmith_experiment_id?: number;
}

export interface FlagsmithMetricDefinition {
  id: string;
  event_name: string;
  label: string;
  unit: string;
  aggregation: FlagsmithMetricAggregation;
  direction: FlagsmithMetricDirection;
  role: FlagsmithMetricRole;
  guardrail_threshold?: number;
  description: string;
}

export interface FlagsmithExperimentDefinition {
  id: string;
  feature_name: string;
  title: string;
  hypothesis: string;
  surface: 'CHECKOUT_FLOW' | 'PRICING_ENGINE' | 'AI_CONCIERGE';
  /**
   * Derived from the Flagsmith experiment: `running` -> RUNNING, `created` -> NOT_STARTED,
   * `paused` -> PAUSED, `completed` with a variant -> PROMOTED_WINNER, `completed` on control or
   * disabled -> GUARDRAIL_HALTED.
   */
  status: 'RUNNING' | 'GUARDRAIL_HALTED' | 'PROMOTED_WINNER' | 'PAUSED' | 'NOT_STARTED';
  /** The Flagsmith experiment this definition is currently bound to, once provisioned. */
  flagsmith_experiment_id?: number;
  flagsmith_dashboard_url?: string;
  control_variant_key: string;
  metrics: FlagsmithMetricDefinition[];
  min_sample_size_per_arm: number;
  win_probability_threshold: number;
  created_at: string;
  updated_at: string;
}

export interface FlagsmithExposureEvent {
  id: string;
  experiment_id: string;
  feature_name: string;
  variant_key: string;
  identity_id: string;
  traits: Record<string, string | number | boolean>;
  allocation_reason: string;
  timestamp: string;
}

export interface FlagsmithTrackedEvent {
  id: string;
  event_name: string;
  experiment_id: string;
  feature_name: string;
  variant_key: string;
  identity_id: string;
  traits: Record<string, string | number | boolean>;
  value: number;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

export interface PosteriorDensityPoint {
  x: number;
  y: number;
}

export interface VariantMetricStats {
  variant_key: string;
  variant_label: string;
  allocated_weight_pct: number;
  exposures: number;
  unique_conversions: number;
  total_event_count: number;
  sum_value: number;
  mean_value: number;
  std_dev: number;
  observed_rate_or_mean: number;
  credible_interval_95: [number, number];
  chance_to_beat_control_pct: number;
  chance_to_beat_all_pct: number;
  expected_lift_pct: number;
  expected_loss: number;
  guardrail_breached: boolean;
  posterior_curve: PosteriorDensityPoint[];
}

export interface SegmentCohortLift {
  trait_key: string;
  trait_value: string;
  total_exposures: number;
  leading_variant_key: string;
  leading_variant_rate: number;
  control_rate: number;
  relative_lift_pct: number;
}

export interface ExperimentBayesianReport {
  experiment_id: string;
  feature_name: string;
  title: string;
  hypothesis: string;
  status: FlagsmithExperimentDefinition['status'];
  total_exposures: number;
  total_tracked_events: number;
  srm_chi_square: number;
  srm_p_value: number;
  srm_detected: boolean;
  primary_metric_id: string;
  recommended_action: 'CONTINUE_TESTING' | 'READY_FOR_PROMOTION_CR' | 'KILL_SWITCH_TRIGGERED' | 'WINNER_PROMOTED';
  winning_variant_key: string | null;
  guardrail_breach_details: string | null;
  metric_reports: Record<string, VariantMetricStats[]>;
  segment_cohorts: SegmentCohortLift[];
  computed_at: string;
}

export interface FlagsmithChangeRequest {
  id: string;
  experiment_id: string;
  feature_name: string;
  title: string;
  proposed_by: string;
  proposed_by_type: 'AI_AGENT' | 'HUMAN_OPERATOR';
  action_type: 'PROMOTE_WINNING_VARIANT' | 'EMERGENCY_KILL_SWITCH' | 'UPDATE_TRAFFIC_SPLIT';
  target_variant_key: string;
  previous_weights: Record<string, number>;
  proposed_weights: Record<string, number>;
  justification: string;
  cli_command: string;
  /** Flagr's own live read at the moment the change was drafted. */
  bayesian_snapshot: {
    chance_to_beat_control_pct: number;
    expected_lift_pct: number;
    sample_size: number;
    srm_p_value: number;
  };
  status:
    | 'PENDING_HUMAN_APPROVAL'
    | 'APPROVED_AND_APPLIED'
    | 'AUTO_EXECUTED_GUARDRAIL'
    | 'EXECUTION_FAILED';
  /** The model decision behind this change, when a model made one. */
  agent?: { provider: string; model: string; decision: string; rationale: string; latency_ms: number; decided_at: string };
  /** What Flagsmith's own results said about this change when it was last checked. */
  flagsmith_confirmation?: FlagsmithConfirmation;
  /** The real CLI invocation that applied this change, once it has run. */
  execution?: { exit_code: number; stderr: string; duration_ms: number; executed_at: string };
  reviewed_by?: string;
  reviewed_at?: string;
  rejection_reason?: string;
  created_at: string;
}

export interface FlagsmithAuditEntry {
  id: string;
  actor: string;
  actor_type: 'AI_AGENT' | 'HUMAN_OPERATOR' | 'FLAGSMITH_CLI' | 'FLAGSMITH_SDK';
  action: string;
  feature_name: string;
  details: string;
  cli_equivalent?: string;
  timestamp: string;
}

export interface CLIExecutionResult {
  command: string;
  exit_code: number;
  stdout: string;
  stderr: string;
  duration_ms: number;
  executed_at: string;
}

/** Whether Flagsmith's own scorecard agrees that a variant should be rolled out. */
export interface FlagsmithConfirmation {
  status: 'CONFIRMED' | 'AWAITING_RESULTS' | 'NOT_CONFIRMED';
  detail: string;
  chance_to_win_pct: number | null;
  lift_pct: number | null;
  as_of: string | null;
}

/** One arm of one metric, exactly as Flagsmith's results endpoint reports it. */
export interface OfficialVariantResult {
  variant_key: string;
  n: number;
  sum: number;
  mean: number;
  /** Null for control, and while Flagsmith is still "collecting data" for the arm. */
  lift_pct: number | null;
  ci_low_pct: number | null;
  ci_high_pct: number | null;
  chance_to_win_pct: number | null;
}

/** Flagsmith's own results for an experiment, re-keyed by Flagr's metric and variant ids. */
export interface OfficialExperimentResults {
  flagsmith_experiment_id: number;
  flagsmith_status: string;
  as_of: string | null;
  is_final: boolean;
  refresh_requested_at: string | null;
  /** Flagsmith allows one results refresh per five minutes; this is when the next one is allowed. */
  next_refresh_allowed_at: string | null;
  srm_p_value: number | null;
  last_error_at: string | null;
  metrics: Record<string, OfficialVariantResult[]>;
}

export interface FlagsmithConnectionStatus {
  connected: boolean;
  api_url: string;
  dashboard_url: string;
  /** Where the SDK evaluates flags and where it posts exposures and events. */
  sdk_api_url: string;
  events_api_url: string;
  /** True on Flagsmith Cloud (the instance reports is_saas). */
  is_cloud: boolean;
  /** Events the Flagsmith events API refused since Flagr started, and the SDK's last complaint. */
  events_rejected: number;
  events_fault: string | null;
  environment_key: string;
  environment_name: string;
  project: { id: number; name: string };
  flagsmith_version: string | null;
  cli_version: string | null;
  sdk_version: string | null;
  warehouse: {
    type: string | null;
    status: string;
    status_detail: string | null;
    total_events_received: number | null;
    last_event_received_at: string | null;
  } | null;
  sentinel_armed: boolean;
  last_error: string | null;
}
