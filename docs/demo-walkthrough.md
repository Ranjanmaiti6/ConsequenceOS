# ConsequenceOS Hackathon Demonstration Walkthrough

## 1. Landing & Live Twin Preview (`/`)
- Open `http://localhost:3000`.
- Orbit the live 3D NovaCommerce Digital Twin directly in the hero and click **Preview CRM Removal** to see real-time status propagation.

## 2. Demo A — CRM Removal (`/workspace/org_novacommerce/city`)
- Type `"What happens if we discontinue our CRM service?"` in the Natural Language bar and click **Interpret Decision**.
- Review the validated command confirmation card (`remove_service` targeting `CRM`) and click **Confirm & Execute**.
- Watch the SSE stream transition `CRM`, `Customer Support`, and `Marketing Automation` to crimson `Unavailable` while `Storefront` enters `Warning` (optional dependency).
- Scrub the **Consequence Time Machine** at the bottom or click **Customer Support** in 3D to inspect its dependency propagation path.

## 3. Dynamic Model Modification Proof (`/workspace/org_novacommerce/ecosystem`)
- Open **Ecosystem**, add a new system (e.g., `Loyalty Engine`), connect `CRM -> Loyalty Engine` (Required), return to **3D City**, and re-run CRM Removal.
- Observe `Loyalty Engine` appear procedurally in 3D and automatically become impacted in the newly computed simulation!

## 4. Demo B — 300% Demand Surge
- Click **▶ Demo B — 300% Demand Surge** in the 3D City command bar.
- Inspect how synchronous commerce edges overload `Storefront`, `Order Management`, and `Warehouse Management` while async/batch `Analytics` buffers the surge.

## 5. Demo C — Parallel Futures (`/workspace/org_novacommerce/compare?preset=demo_c`)
- Compare **Immediate CRM Removal** (left 3D city) against **Phased Migration to CRM Cloud Replacement** (right 3D city) with synchronized cameras and shared timeline scrubbing.

## 6. Interactive 3D Snapshot Report & Exports (`/workspace/org_novacommerce/reports/[reportId]`)
- Click **Report** after any simulation to generate an immutable snapshot report featuring an embedded interactive 3D city, department breakdown chart, and **PDF / CSV / JSON** downloads.
