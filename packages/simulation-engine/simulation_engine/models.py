"""Domain contracts for the ConsequenceOS simulation engine."""

from __future__ import annotations

from enum import Enum
from typing import Any, Optional
from pydantic import BaseModel, Field

ENGINE_VERSION = "1.0.0"


class SystemCategory(str, Enum):
    APPLICATION = "application"
    API = "api"
    DATABASE = "database"
    AUTH = "auth"
    INFRASTRUCTURE = "infrastructure"
    WORKFLOW = "workflow"
    EXTERNAL = "external"


class OperationalState(str, Enum):
    HEALTHY = "healthy"
    WARNING = "warning"
    DEGRADED = "degraded"
    UNAVAILABLE = "unavailable"
    RECOVERING = "recovering"
    RESTORED = "restored"


STATE_SEVERITY: dict[OperationalState, int] = {
    OperationalState.HEALTHY: 0,
    OperationalState.RESTORED: 0,
    OperationalState.RECOVERING: 1,
    OperationalState.WARNING: 2,
    OperationalState.DEGRADED: 3,
    OperationalState.UNAVAILABLE: 4,
}


class CriticalityLevel(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class DataProvenance(str, Enum):
    USER_PROVIDED = "user_provided"
    IMPORTED = "imported"
    SYNTHETIC_DEMO = "synthetic_demo"
    AI_INFERRED = "ai_inferred"


class DependencyType(str, Enum):
    SYNCHRONOUS_API = "synchronous_api"
    ASYNCHRONOUS_EVENT = "asynchronous_event"
    DATA_REPLICATION = "data_replication"
    AUTH_GATE = "auth_gate"
    TRAFFIC_ROUTING = "traffic_routing"
    BATCH_SYNC = "batch_sync"
    PAYMENT_RAIL = "payment_rail"
    INFRASTRUCTURE_HOST = "infrastructure_host"


class SimulationActionType(str, Enum):
    DISABLE_SERVICE = "disable_service"
    REMOVE_SERVICE = "remove_service"
    INCREASE_WORKLOAD = "increase_workload"
    REDUCE_CAPACITY = "reduce_capacity"
    CHANGE_DEPENDENCY = "change_dependency"
    REPLACE_SERVICE = "replace_service"
    INTRODUCE_FALLBACK = "introduce_fallback"
    PHASED_MIGRATION = "phased_migration"
    QUEUE_RECOVERY = "queue_recovery"


class Department(BaseModel):
    id: str
    organization_id: str
    name: str
    description: str = ""
    color_hex: str = "#06B6D4"
    provenance: DataProvenance = DataProvenance.USER_PROVIDED


class SystemEntity(BaseModel):
    id: str
    organization_id: str
    department_id: str
    name: str
    description: str = ""
    category: SystemCategory
    criticality: CriticalityLevel = CriticalityLevel.MEDIUM
    operational_status: OperationalState = OperationalState.HEALTHY
    max_capacity: float = Field(gt=0)
    current_workload: float = Field(ge=0)
    monthly_cost: float = Field(ge=0, default=0.0)
    recovery_time_sec: float = Field(ge=0, default=120.0)
    metadata: dict[str, Any] = Field(default_factory=dict)
    provenance: DataProvenance = DataProvenance.USER_PROVIDED
    confirmed: bool = True


class DependencyEdge(BaseModel):
    """Directed edge: source_system_id -> target_system_id means target depends on source."""

    id: str
    organization_id: str
    source_system_id: str
    target_system_id: str
    dependency_type: DependencyType = DependencyType.SYNCHRONOUS_API
    required: bool = True
    strength: float = Field(ge=0.1, le=1.0, default=0.8)
    propagation_delay_sec: float = Field(ge=0.0, default=15.0)
    fallback_system_id: Optional[str] = None
    capacity_limit: Optional[float] = Field(gt=0, default=None)
    provenance: DataProvenance = DataProvenance.USER_PROVIDED
    confirmed: bool = True


class Workflow(BaseModel):
    id: str
    organization_id: str
    name: str
    description: str = ""
    criticality: CriticalityLevel = CriticalityLevel.HIGH
    step_system_ids: list[str]
    revenue_impact_per_hour: float = Field(ge=0, default=0.0)
    provenance: DataProvenance = DataProvenance.USER_PROVIDED


class EcosystemSnapshot(BaseModel):
    organization_id: str
    model_version: int = 1
    departments: list[Department] = Field(default_factory=list)
    systems: list[SystemEntity]
    dependencies: list[DependencyEdge]
    workflows: list[Workflow] = Field(default_factory=list)


class CustomDependencyPatch(BaseModel):
    required: Optional[bool] = None
    strength: Optional[float] = Field(ge=0.1, le=1.0, default=None)
    propagation_delay_sec: Optional[float] = Field(ge=0.0, default=None)
    fallback_system_id: Optional[str] = None


class QueueInputSpec(BaseModel):
    system_id: str
    downstream_system_id: Optional[str] = None
    initial_backlog: float = Field(ge=0)
    arrival_rate_per_min: float = Field(ge=0)
    input_provenance: str = "illustrative_assumption"


class QueuePolicyConfig(BaseModel):
    policy_id: str = "shared_budget"  # "shared_budget" | "priority_queue"
    policy_label: str = "Shared Equal Budget"
    horizon_min: float = Field(gt=0, le=1440, default=180.0)
    pause_duration_min: float = Field(ge=0, le=720, default=30.0)
    total_capacity_per_min: float = Field(gt=0, default=1200.0)
    priority_system_id: Optional[str] = None
    priority_share: float = Field(ge=0.5, le=0.98, default=0.95)
    priority_duration_min: float = Field(ge=0, le=720, default=60.0)
    queues: list[QueueInputSpec] = Field(default_factory=list)


class QueueTimePoint(BaseModel):
    t_min: float
    depth: float
    allocated_cap_per_min: float
    state: OperationalState


class QueueMetricSummary(BaseModel):
    system_id: str
    system_name: str
    downstream_system_id: Optional[str] = None
    downstream_system_name: Optional[str] = None
    initial_backlog: float
    arrival_rate_per_min: float
    peak_backlog: float
    final_backlog: float
    drained: bool
    time_to_drain_sec: Optional[float] = None
    time_to_drain_min: Optional[float] = None
    avg_wait_min: float
    max_wait_min: float
    paused_until_min: float
    input_provenance: str = "illustrative_assumption"
    time_series: list[QueueTimePoint] = Field(default_factory=list)


class SimulationCommand(BaseModel):
    action_type: SimulationActionType
    target_system_ids: list[str] = Field(min_length=1)
    replacement_system_id: Optional[str] = None
    fallback_system_id: Optional[str] = None
    dependency_id: Optional[str] = None
    workload_multiplier: Optional[float] = Field(gt=0, le=50, default=None)
    capacity_factor: Optional[float] = Field(ge=0.05, le=1.0, default=None)
    migration_phase_sec: Optional[float] = Field(ge=0, default=None)
    recovery_window_sec: Optional[float] = Field(ge=0, default=None)
    custom_dependency_patch: Optional[CustomDependencyPatch] = None
    queue_policy: Optional[QueuePolicyConfig] = None
    assumptions: list[str] = Field(default_factory=list)
    missing_information: list[str] = Field(default_factory=list)


class SimulationEvent(BaseModel):
    event_id: str
    sim_time_sec: float = Field(ge=0)
    system_id: str
    system_name: str
    previous_state: OperationalState
    new_state: OperationalState
    workload_before: float = Field(ge=0)
    workload_after: float = Field(ge=0)
    cause_system_id: Optional[str] = None
    cause_dependency_id: Optional[str] = None
    used_fallback_id: Optional[str] = None
    dependency_path: list[str] = Field(default_factory=list)
    reason: str
    severity: str


class SystemImpactSummary(BaseModel):
    system_id: str
    system_name: str
    department_id: str
    impact_scope: str
    initial_state: OperationalState
    worst_state: OperationalState
    final_state: OperationalState
    first_impact_sec: Optional[float] = None
    peak_workload_ratio: float
    dependency_paths: list[list[str]] = Field(default_factory=list)
    explanation: str


class WorkflowImpactSummary(BaseModel):
    workflow_id: str
    workflow_name: str
    criticality: CriticalityLevel
    status: str
    peak_status: str = "operational"
    final_status: str = "operational"
    first_impact_sec: Optional[float] = None
    recovered_at_sec: Optional[float] = None
    disruption_duration_sec: float = Field(ge=0, default=0.0)
    degraded_duration_sec: float = Field(ge=0, default=0.0)
    blocked_by_system_ids: list[str] = Field(default_factory=list)
    degraded_by_system_ids: list[str] = Field(default_factory=list)
    estimated_hourly_exposure: float = Field(ge=0)
    modeled_exposure: Optional[float] = None
    exposure_formula: str = ""


class SimulationResult(BaseModel):
    simulation_id: str
    organization_id: str
    engine_version: str = ENGINE_VERSION
    model_version: int = 1
    command: SimulationCommand
    total_duration_sec: float = Field(ge=0)
    evaluation_horizon_sec: float = Field(ge=0, default=3600.0)
    directly_affected_ids: list[str] = Field(default_factory=list)
    indirectly_affected_ids: list[str] = Field(default_factory=list)
    unavailable_system_ids: list[str] = Field(default_factory=list)
    degraded_system_ids: list[str] = Field(default_factory=list)
    warning_system_ids: list[str] = Field(default_factory=list)
    fallback_activated_ids: list[str] = Field(default_factory=list)
    affected_workflows: list[WorkflowImpactSummary] = Field(default_factory=list)
    system_impacts: list[SystemImpactSummary] = Field(default_factory=list)
    queue_metrics: list[QueueMetricSummary] = Field(default_factory=list)
    events: list[SimulationEvent] = Field(default_factory=list)
    estimated_downtime_cost: Optional[float] = None
    cost_estimation_basis: str
    assumptions: list[str] = Field(default_factory=list)
    missing_information: list[str] = Field(default_factory=list)
    model_limitations: list[str] = Field(default_factory=list)
    created_at: str
