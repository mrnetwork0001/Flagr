export type FlagsmithMetricAggregation = 'OCCURRENCE' | 'COUNT' | 'SUM' | 'MEAN';
export type FlagsmithMetricDirection = 'INCREASE' | 'DECREASE';
export type FlagsmithMetricRole = 'PRIMARY' | 'SECONDARY' | 'GUARDRAIL';

export type SegmentConditionOperator =
  | 'EQUAL'
  | 'NOT_EQUAL'
  | 'GREATER_THAN'
  | 'GREATER_THAN_INCLUSIVE'
  | 'LESS_THAN'
  | 'LESS_THAN_INCLUSIVE'
  | 'CONTAINS'
  | 'IN'
  | 'PERCENTAGE_SPLIT';

export interface FlagsmithTrait {
  trait_key: string;
  trait_value: string | number | boolean;
}

export interface FlagsmithMultivariateOption {
  id: number;
  uuid: string;
  key: string;
  label: string;
  value: string | number | boolean;
  default_percentage_allocation: number;
  description: string;
  config_payload: Record<string, unknown>;
}

export interface FlagsmithSegmentCondition {
  operator: SegmentConditionOperator;
  property: string;
  value: string;
}

export interface FlagsmithSegment {
  id: number;
  name: string;
  description: string;
  feature_name: string;
  priority: number;
  conditions: FlagsmithSegmentCondition[];
  override_enabled: boolean;
  override_variant_key: string;
  override_value: string;
}

export interface FlagsmithFeatureState {
  id: number;
  uuid: string;
  feature: {
    id: number;
    name: string;
    type: 'MULTIVARIATE' | 'STANDARD' | 'CONFIG';
    description: string;
    created_date: string;
    tags: string[];
  };
  enabled: boolean;
  feature_state_value: string;
  multivariate_feature_state_values: FlagsmithMultivariateOption[];
  environment_key: string;
  updated_at: string;
}

export interface FlagsmithEnvironmentDocument {
  id: number;
  api_key: string;
  name: string;
  project: {
    id: number;
    name: string;
    organisation: {
      id: number;
      name: string;
    };
  };
  feature_states: FlagsmithFeatureState[];
  segments: FlagsmithSegment[];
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
  matched_segment?: string;
  hash_bucket_pct: number;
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
  status: 'RUNNING' | 'GUARDRAIL_HALTED' | 'PROMOTED_WINNER' | 'PAUSED';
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
  hash_bucket_pct: number;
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
  bayesian_snapshot: {
    chance_to_beat_control_pct: number;
    expected_lift_pct: number;
    sample_size: number;
    srm_p_value: number;
  };
  status: 'PENDING_HUMAN_APPROVAL' | 'APPROVED_AND_APPLIED' | 'REJECTED_AGENT_SELF_APPROVAL' | 'AUTO_EXECUTED_GUARDRAIL';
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
