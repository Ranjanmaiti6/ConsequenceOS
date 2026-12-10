import demoJson from "../demo_data.json";
import type {
  Department,
  DependencyEdge,
  SimulationCommand,
  SystemEntity,
  Workflow,
} from "@consequenceos/shared-contracts";

export interface DemoScenarioPreset {
  id: string;
  title: string;
  description: string;
  command: SimulationCommand;
}

export interface DemoOrganizationSeed {
  id: string;
  name: string;
  slug: string;
  industry: string;
  description: string;
  is_demo: boolean;
  provenance: string;
  departments: Department[];
  systems: SystemEntity[];
  dependencies: DependencyEdge[];
  workflows: Workflow[];
  demo_scenarios: DemoScenarioPreset[];
}

export interface CaseStudyObservation {
  id: string;
  timestamp_utc: string;
  interval: string;
  observation: string;
  provenance: "observed" | "inferred" | "illustrative_assumption";
  source_url: string;
}

export interface GitHubCaseStudyEvidence {
  organization_id: string;
  title: string;
  classification: string;
  disclaimer: string;
  historical_source_url: string;
  status_source_url: string;
  historical_observations: CaseStudyObservation[];
  current_status_components: {
    source_url: string;
    note: string;
    components: string[];
  };
  input_ledger: Array<{
    field: string;
    value: string;
    provenance: "observed" | "inferred" | "illustrative_assumption" | "unavailable";
    source: string;
  }>;
}

export const DEMO_ORGANIZATIONS: DemoOrganizationSeed[] =
  demoJson.organizations as unknown as DemoOrganizationSeed[];

export const GITHUB_CASE_STUDY: GitHubCaseStudyEvidence = (
  demoJson as unknown as { case_studies: { github_2018: GitHubCaseStudyEvidence } }
).case_studies.github_2018;

export function getDemoOrgById(id: string): DemoOrganizationSeed | undefined {
  return DEMO_ORGANIZATIONS.find((o) => o.id === id);
}
