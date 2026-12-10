import { z } from "zod";

export const ENGINE_VERSION = "1.0.0";

export const SystemCategorySchema = z.enum([
  "application",
  "api",
  "database",
  "auth",
  "infrastructure",
  "workflow",
  "external",
]);
export type SystemCategory = z.infer<typeof SystemCategorySchema>;

export const OperationalStateSchema = z.enum([
  "healthy",
  "warning",
  "degraded",
  "unavailable",
  "recovering",
  "restored",
]);
export type OperationalState = z.infer<typeof OperationalStateSchema>;

export const CriticalityLevelSchema = z.enum(["low", "medium", "high", "critical"]);
export type CriticalityLevel = z.infer<typeof CriticalityLevelSchema>;

export const DataProvenanceSchema = z.enum([
  "user_provided",
  "imported",
  "synthetic_demo",
  "ai_inferred",
]);
export type DataProvenance = z.infer<typeof DataProvenanceSchema>;

export const DependencyTypeSchema = z.enum([
  "synchronous_api",
  "asynchronous_event",
  "data_replication",
  "auth_gate",
  "traffic_routing",
  "batch_sync",
  "payment_rail",
  "infrastructure_host",
]);
export type DependencyType = z.infer<typeof DependencyTypeSchema>;

export const SimulationActionTypeSchema = z.enum([
  "disable_service",
  "remove_service",
  "increase_workload",
  "reduce_capacity",
  "change_dependency",
  "replace_service",
  "introduce_fallback",
  "phased_migration",
  "queue_recovery",
]);
export type SimulationActionType = z.infer<typeof SimulationActionTypeSchema>;

export const DepartmentSchema = z.object({
  id: z.string(),
  organization_id: z.string(),
  name: z.string().min(1).max(120),
  description: z.string().default(""),
  color_hex: z.string().default("#06B6D4"),
  provenance: DataProvenanceSchema.default("user_provided"),
});
export type Department = z.infer<typeof DepartmentSchema>;

export const SystemEntitySchema = z.object({
  id: z.string(),
  organization_id: z.string(),
  department_id: z.string(),
  name: z.string().min(1).max(120),
  description: z.string().default(""),
  category: SystemCategorySchema,
  criticality: CriticalityLevelSchema.default("medium"),
  operational_status: OperationalStateSchema.default("healthy"),
  max_capacity: z.number().positive(),
  current_workload: z.number().nonnegative(),
  monthly_cost: z.number().nonnegative().default(0),
  recovery_time_sec: z.number().nonnegative().default(120),
  metadata: z.record(z.unknown()).default({}),
  provenance: DataProvenanceSchema.default("user_provided"),
  confirmed: z.boolean().default(true),
});
export type SystemEntity = z.infer<typeof SystemEntitySchema>;

export const DependencyEdgeSchema = z.object({
  id: z.string(),
  organization_id: z.string(),
  source_system_id: z.string(),
  target_system_id: z.string(),
  dependency_type: DependencyTypeSchema.default("synchronous_api"),
  required: z.boolean().default(true),
  strength: z.number().min(0.1).max(1.0).default(0.8),
  propagation_delay_sec: z.number().nonnegative().default(15),
  fallback_system_id: z.string().nullable().default(null),
  capacity_limit: z.number().positive().nullable().default(null),
  provenance: DataProvenanceSchema.default("user_provided"),
  confirmed: z.boolean().default(true),
});
export type DependencyEdge = z.infer<typeof DependencyEdgeSchema>;

export const WorkflowSchema = z.object({
  id: z.string(),
  organization_id: z.string(),
  name: z.string().min(1).max(160),
  description: z.string().default(""),
  criticality: CriticalityLevelSchema.default("high"),
  step_system_ids: z.array(z.string()).min(1),
  revenue_impact_per_hour: z.number().nonnegative().default(0),
  provenance: DataProvenanceSchema.default("user_provided"),
});
export type Workflow = z.infer<typeof WorkflowSchema>;

export const QueueInputSpecSchema = z.object({
  system_id: z.string(),
  downstream_system_id: z.string().nullable().optional(),
  initial_backlog: z.number().nonnegative(),
  arrival_rate_per_min: z.number().nonnegative(),
  input_provenance: z.string().default("illustrative_assumption"),
});
export type QueueInputSpec = z.infer<typeof QueueInputSpecSchema>;

export const QueuePolicyConfigSchema = z.object({
  policy_id: z.string().default("shared_budget"),
  policy_label: z.string().default("Shared Equal Budget"),
  horizon_min: z.number().positive().max(1440).default(180),
  pause_duration_min: z.number().nonnegative().max(720).default(30),
  total_capacity_per_min: z.number().positive().default(1200),
  priority_system_id: z.string().nullable().optional(),
  priority_share: z.number().min(0.5).max(0.98).default(0.95),
  priority_duration_min: z.number().nonnegative().max(720).default(60),
  queues: z.array(QueueInputSpecSchema).default([]),
});
export type QueuePolicyConfig = z.infer<typeof QueuePolicyConfigSchema>;

export const QueueTimePointSchema = z.object({
  t_min: z.number(),
  depth: z.number(),
  allocated_cap_per_min: z.number(),
  state: OperationalStateSchema,
});
export type QueueTimePoint = z.infer<typeof QueueTimePointSchema>;

export const QueueMetricSummarySchema = z.object({
  system_id: z.string(),
  system_name: z.string(),
  downstream_system_id: z.string().nullable().optional(),
  downstream_system_name: z.string().nullable().optional(),
  initial_backlog: z.number(),
  arrival_rate_per_min: z.number(),
  peak_backlog: z.number(),
  final_backlog: z.number(),
  drained: z.boolean(),
  time_to_drain_sec: z.number().nullable().optional(),
  time_to_drain_min: z.number().nullable().optional(),
  avg_wait_min: z.number(),
  max_wait_min: z.number(),
  paused_until_min: z.number(),
  input_provenance: z.string(),
  time_series: z.array(QueueTimePointSchema).default([]),
});
export type QueueMetricSummary = z.infer<typeof QueueMetricSummarySchema>;

export const SimulationCommandSchema = z.object({
  action_type: SimulationActionTypeSchema,
  target_system_ids: z.array(z.string()).min(1),
  replacement_system_id: z.string().nullable().optional(),
  fallback_system_id: z.string().nullable().optional(),
  dependency_id: z.string().nullable().optional(),
  workload_multiplier: z.number().positive().max(50).optional(),
  capacity_factor: z.number().min(0.05).max(1.0).optional(),
  migration_phase_sec: z.number().nonnegative().optional(),
  recovery_window_sec: z.number().nonnegative().optional(),
  custom_dependency_patch: z
    .object({
      required: z.boolean().optional(),
      strength: z.number().min(0.1).max(1.0).optional(),
      propagation_delay_sec: z.number().nonnegative().optional(),
      fallback_system_id: z.string().nullable().optional(),
    })
    .optional(),
  queue_policy: QueuePolicyConfigSchema.optional(),
  assumptions: z.array(z.string()).default([]),
  missing_information: z.array(z.string()).default([]),
});
export type SimulationCommand = z.infer<typeof SimulationCommandSchema>;

export const SimulationEventSchema = z.object({
  event_id: z.string(),
  sim_time_sec: z.number().nonnegative(),
  system_id: z.string(),
  system_name: z.string(),
  previous_state: OperationalStateSchema,
  new_state: OperationalStateSchema,
  workload_before: z.number().nonnegative(),
  workload_after: z.number().nonnegative(),
  cause_system_id: z.string().nullable(),
  cause_dependency_id: z.string().nullable(),
  used_fallback_id: z.string().nullable().default(null),
  dependency_path: z.array(z.string()).default([]),
  reason: z.string(),
  severity: z.enum(["info", "warning", "degraded", "critical", "recovery"]),
});
export type SimulationEvent = z.infer<typeof SimulationEventSchema>;

export const SystemImpactSummarySchema = z.object({
  system_id: z.string(),
  system_name: z.string(),
  department_id: z.string(),
  impact_scope: z.enum(["target", "direct", "indirect", "unaffected"]),
  initial_state: OperationalStateSchema,
  worst_state: OperationalStateSchema,
  final_state: OperationalStateSchema,
  first_impact_sec: z.number().nullable(),
  peak_workload_ratio: z.number(),
  dependency_paths: z.array(z.array(z.string())),
  explanation: z.string(),
});
export type SystemImpactSummary = z.infer<typeof SystemImpactSummarySchema>;

export const WorkflowImpactSummarySchema = z.object({
  workflow_id: z.string(),
  workflow_name: z.string(),
  criticality: CriticalityLevelSchema,
  status: z.enum(["operational", "degraded", "disrupted"]),
  peak_status: z.enum(["operational", "degraded", "disrupted"]).default("operational"),
  final_status: z.enum(["operational", "degraded", "disrupted"]).default("operational"),
  first_impact_sec: z.number().nullable().optional(),
  recovered_at_sec: z.number().nullable().optional(),
  disruption_duration_sec: z.number().nonnegative().default(0),
  degraded_duration_sec: z.number().nonnegative().default(0),
  blocked_by_system_ids: z.array(z.string()),
  degraded_by_system_ids: z.array(z.string()),
  estimated_hourly_exposure: z.number().nonnegative(),
  modeled_exposure: z.number().nullable().optional(),
  exposure_formula: z.string().default(""),
});
export type WorkflowImpactSummary = z.infer<typeof WorkflowImpactSummarySchema>;

export const SimulationResultSchema = z.object({
  simulation_id: z.string(),
  organization_id: z.string(),
  engine_version: z.string(),
  model_version: z.number().int().positive(),
  command: SimulationCommandSchema,
  total_duration_sec: z.number().nonnegative(),
  evaluation_horizon_sec: z.number().nonnegative().default(3600),
  directly_affected_ids: z.array(z.string()),
  indirectly_affected_ids: z.array(z.string()),
  unavailable_system_ids: z.array(z.string()),
  degraded_system_ids: z.array(z.string()),
  warning_system_ids: z.array(z.string()),
  fallback_activated_ids: z.array(z.string()),
  affected_workflows: z.array(WorkflowImpactSummarySchema),
  system_impacts: z.array(SystemImpactSummarySchema),
  queue_metrics: z.array(QueueMetricSummarySchema).default([]),
  events: z.array(SimulationEventSchema),
  estimated_downtime_cost: z.number().nonnegative().nullable(),
  cost_estimation_basis: z.string(),
  assumptions: z.array(z.string()),
  missing_information: z.array(z.string()),
  model_limitations: z.array(z.string()),
  created_at: z.string(),
});
export type SimulationResult = z.infer<typeof SimulationResultSchema>;

export const STATE_COLORS: Record<OperationalState, string> = {
  healthy: "#10B981",
  warning: "#F59E0B",
  degraded: "#F97316",
  unavailable: "#EF4444",
  recovering: "#06B6D4",
  restored: "#34D399",
};

export const CATEGORY_LABELS: Record<SystemCategory, string> = {
  application: "Application",
  api: "API / Gateway",
  database: "Database",
  auth: "Authentication",
  infrastructure: "Infrastructure",
  workflow: "Automated Workflow",
  external: "External Provider",
};
