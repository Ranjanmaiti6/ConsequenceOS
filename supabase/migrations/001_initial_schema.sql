-- ConsequenceOS Initial PostgreSQL / Supabase Schema
-- Enforces strict multi-tenant organization isolation via Row Level Security (RLS).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Profiles
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Organizations
CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  industry TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  provenance TEXT NOT NULL DEFAULT 'user_provided',
  model_version INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Organization Members
CREATE TABLE IF NOT EXISTS organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'editor', 'viewer')) DEFAULT 'owner',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_org_members_user ON organization_members(user_id);

-- 4. Departments (City Districts)
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color_hex TEXT NOT NULL DEFAULT '#06B6D4',
  provenance TEXT NOT NULL DEFAULT 'user_provided',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, name)
);
CREATE INDEX IF NOT EXISTS idx_departments_org ON departments(organization_id);

-- 5. Systems (City Buildings)
CREATE TABLE IF NOT EXISTS systems (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('application', 'api', 'database', 'auth', 'infrastructure', 'workflow', 'external')),
  criticality TEXT NOT NULL CHECK (criticality IN ('low', 'medium', 'high', 'critical')) DEFAULT 'medium',
  operational_status TEXT NOT NULL CHECK (operational_status IN ('healthy', 'warning', 'degraded', 'unavailable', 'recovering', 'restored')) DEFAULT 'healthy',
  max_capacity DOUBLE PRECISION NOT NULL CHECK (max_capacity > 0),
  current_workload DOUBLE PRECISION NOT NULL CHECK (current_workload >= 0),
  monthly_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  recovery_time_sec DOUBLE PRECISION NOT NULL DEFAULT 120,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  provenance TEXT NOT NULL DEFAULT 'user_provided',
  confirmed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_systems_org ON systems(organization_id);
CREATE INDEX IF NOT EXISTS idx_systems_dept ON systems(department_id);

-- 6. Dependencies (Directed Graph Edges: source -> target means target depends on source)
CREATE TABLE IF NOT EXISTS dependencies (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  source_system_id TEXT NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  target_system_id TEXT NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  dependency_type TEXT NOT NULL DEFAULT 'synchronous_api',
  required BOOLEAN NOT NULL DEFAULT TRUE,
  strength DOUBLE PRECISION NOT NULL CHECK (strength >= 0.1 AND strength <= 1.0) DEFAULT 0.8,
  propagation_delay_sec DOUBLE PRECISION NOT NULL DEFAULT 15,
  fallback_system_id TEXT REFERENCES systems(id) ON DELETE SET NULL,
  capacity_limit DOUBLE PRECISION,
  provenance TEXT NOT NULL DEFAULT 'user_provided',
  confirmed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (source_system_id <> target_system_id)
);
CREATE INDEX IF NOT EXISTS idx_dependencies_org ON dependencies(organization_id);
CREATE INDEX IF NOT EXISTS idx_dependencies_src ON dependencies(source_system_id);
CREATE INDEX IF NOT EXISTS idx_dependencies_tgt ON dependencies(target_system_id);

-- 7. Workflows
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  criticality TEXT NOT NULL CHECK (criticality IN ('low', 'medium', 'high', 'critical')) DEFAULT 'high',
  revenue_impact_per_hour DOUBLE PRECISION NOT NULL DEFAULT 0,
  provenance TEXT NOT NULL DEFAULT 'user_provided',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_workflows_org ON workflows(organization_id);

-- 8. Workflow Steps
CREATE TABLE IF NOT EXISTS workflow_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  system_id TEXT NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL,
  UNIQUE (workflow_id, step_order)
);

-- 9. Ecosystem Versions (Immutable snapshots for reproducibility)
CREATE TABLE IF NOT EXISTS ecosystem_versions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  snapshot_json JSONB NOT NULL,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_eco_versions_org ON ecosystem_versions(organization_id);

-- 10. City Layouts
CREATE TABLE IF NOT EXISTS city_layouts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  model_version INTEGER NOT NULL,
  layout_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, model_version)
);

-- 11. Simulations
CREATE TABLE IF NOT EXISTS simulations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  ecosystem_version_id TEXT NOT NULL REFERENCES ecosystem_versions(id) ON DELETE RESTRICT,
  model_version INTEGER NOT NULL,
  engine_version TEXT NOT NULL,
  title TEXT NOT NULL,
  natural_language_prompt TEXT,
  command_json JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed')) DEFAULT 'completed',
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_simulations_org ON simulations(organization_id);

-- 12. Simulation Events
CREATE TABLE IF NOT EXISTS simulation_events (
  id TEXT PRIMARY KEY,
  simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sim_time_sec DOUBLE PRECISION NOT NULL,
  system_id TEXT NOT NULL,
  previous_state TEXT NOT NULL,
  new_state TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sim_events_sim ON simulation_events(simulation_id);

-- 13. Simulation Results
CREATE TABLE IF NOT EXISTS simulation_results (
  simulation_id TEXT PRIMARY KEY REFERENCES simulations(id) ON DELETE CASCADE,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  result_json JSONB NOT NULL,
  estimated_downtime_cost DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Scenario Comparisons (Parallel Futures)
CREATE TABLE IF NOT EXISTS scenario_comparisons (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  simulation_a_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
  simulation_b_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
  comparison_json JSONB NOT NULL,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Reports
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  executive_summary TEXT NOT NULL DEFAULT '',
  report_json JSONB NOT NULL,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reports_org ON reports(organization_id);

-- 16. Import Jobs
CREATE TABLE IF NOT EXISTS import_jobs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN ('csv', 'json')),
  status TEXT NOT NULL CHECK (status IN ('previewed', 'committed', 'failed')),
  summary_json JSONB NOT NULL,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_logs(organization_id);

-- 18. User Preferences
CREATE TABLE IF NOT EXISTS user_preferences (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  graphics_quality TEXT NOT NULL DEFAULT 'medium' CHECK (graphics_quality IN ('low', 'medium', 'high')),
  reduced_motion BOOLEAN NOT NULL DEFAULT FALSE,
  default_camera_mode TEXT NOT NULL DEFAULT 'isometric' CHECK (default_camera_mode IN ('isometric', 'free')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ==========================================

CREATE OR REPLACE FUNCTION is_org_member(org_id TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM organization_members
    WHERE organization_id = org_id AND user_id = auth.uid()
  )
  OR EXISTS (
    SELECT 1 FROM organizations
    WHERE id = org_id AND is_demo = TRUE
  );
$$;

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE systems ENABLE ROW LEVEL SECURITY;
ALTER TABLE dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecosystem_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE city_layouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE simulations ENABLE ROW LEVEL SECURITY;
ALTER TABLE simulation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE simulation_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE scenario_comparisons ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_self ON profiles FOR ALL USING (id = auth.uid());
CREATE POLICY prefs_self ON user_preferences FOR ALL USING (user_id = auth.uid());

CREATE POLICY org_select ON organizations FOR SELECT USING (is_org_member(id));
CREATE POLICY org_insert ON organizations FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY org_update ON organizations FOR UPDATE USING (
  EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin'))
);

CREATE POLICY org_members_select ON organization_members FOR SELECT USING (is_org_member(organization_id));
CREATE POLICY departments_tenant ON departments FOR ALL USING (is_org_member(organization_id));
CREATE POLICY systems_tenant ON systems FOR ALL USING (is_org_member(organization_id));
CREATE POLICY dependencies_tenant ON dependencies FOR ALL USING (is_org_member(organization_id));
CREATE POLICY workflows_tenant ON workflows FOR ALL USING (is_org_member(organization_id));
CREATE POLICY workflow_steps_tenant ON workflow_steps FOR ALL USING (is_org_member(organization_id));
CREATE POLICY eco_versions_tenant ON ecosystem_versions FOR ALL USING (is_org_member(organization_id));
CREATE POLICY city_layouts_tenant ON city_layouts FOR ALL USING (is_org_member(organization_id));
CREATE POLICY simulations_tenant ON simulations FOR ALL USING (is_org_member(organization_id));
CREATE POLICY sim_events_tenant ON simulation_events FOR ALL USING (is_org_member(organization_id));
CREATE POLICY sim_results_tenant ON simulation_results FOR ALL USING (is_org_member(organization_id));
CREATE POLICY comparisons_tenant ON scenario_comparisons FOR ALL USING (is_org_member(organization_id));
CREATE POLICY reports_tenant ON reports FOR ALL USING (is_org_member(organization_id));
CREATE POLICY import_jobs_tenant ON import_jobs FOR ALL USING (is_org_member(organization_id));
CREATE POLICY audit_logs_tenant ON audit_logs FOR SELECT USING (is_org_member(organization_id));
