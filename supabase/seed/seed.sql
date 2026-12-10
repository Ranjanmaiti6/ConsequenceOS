-- Synthetic Demo Seed Data for Supabase (NovaCommerce & AeroGrid Logistics)
-- Matches packages/demo-data/demo_data.json

INSERT INTO organizations (id, name, slug, industry, description, is_demo, provenance, model_version)
VALUES
  ('org_novacommerce', 'NovaCommerce', 'novacommerce', 'Digital Retail & E-Commerce', 'Synthetic demonstration enterprise with 16 interconnected systems across 5 organizational districts.', TRUE, 'synthetic_demo', 1),
  ('org_aerogrid', 'AeroGrid Logistics', 'aerogrid-logistics', 'Autonomous Freight & Fleet Telemetry', 'Secondary synthetic demonstration organization proving multi-tenant ecosystem independence.', TRUE, 'synthetic_demo', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO departments (id, organization_id, name, description, color_hex, provenance)
VALUES
  ('dept_nc_cx', 'org_novacommerce', 'Customer Experience', 'Web storefront, CRM, and customer care touchpoints.', '#06B6D4', 'synthetic_demo'),
  ('dept_nc_commerce', 'org_novacommerce', 'Core Commerce', 'Order processing, payments, and live inventory.', '#8B5CF6', 'synthetic_demo'),
  ('dept_nc_ops', 'org_novacommerce', 'Operations', 'Warehouse fulfillment and last-mile delivery.', '#10B981', 'synthetic_demo'),
  ('dept_nc_bi', 'org_novacommerce', 'Business Intelligence', 'Campaign automation and telemetry analytics.', '#F59E0B', 'synthetic_demo'),
  ('dept_nc_infra', 'org_novacommerce', 'Infrastructure', 'API routing, identity, databases, and messaging.', '#3B82F6', 'synthetic_demo'),
  ('dept_ag_telemetry', 'org_aerogrid', 'Fleet Telemetry', 'Live vehicle GPS and sensor ingestion.', '#06B6D4', 'synthetic_demo'),
  ('dept_ag_dispatch', 'org_aerogrid', 'Dispatch Core', 'Route optimization and dock scheduling.', '#10B981', 'synthetic_demo'),
  ('dept_ag_cloud', 'org_aerogrid', 'Cloud Backbone', 'Message broker, identity, and spatial store.', '#8B5CF6', 'synthetic_demo')
ON CONFLICT (id) DO NOTHING;
