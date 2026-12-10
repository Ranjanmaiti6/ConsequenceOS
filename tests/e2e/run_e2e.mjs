import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const WEB_URL = process.env.E2E_WEB_URL || "http://localhost:3000";
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const ctx1 = await browser.newContext({
      viewport: { width: 1366, height: 860 },
      acceptDownloads: true,
    });
    const page = await ctx1.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Homepage: engine-generated featured run + workflow inspection + Explore this run
    console.log("1. Testing homepage featured engine run...");
    await page.goto(WEB_URL, { waitUntil: "networkidle" });
    await page.getByText("GitHub Service Recovery").first().waitFor();
    await page.getByText("October 2018 case study").first().waitFor();
    await page.getByRole("button", { name: /GitHub Pages Build & Publish/i }).click();
    await page.getByRole("button", { name: /T\+30m \(Resume\)/i }).click();
    await page.getByRole("link", { name: /Explore this run/i }).click();

    await page.waitForURL(/\/workspace\/org_github_recovery\/simulations\/sim_featured_org_github_recovery\?t=1800/);
    await page.getByText("Workflow Impact Over Time").waitFor();
    await page.getByText("Modeled Exposure: Unavailable").first().waitFor();
    await page.getByText("Peak Impact: disrupted").first().waitFor();
    await page.getByText("Final: operational").first().waitFor();

    // 2. Compare on Snapshot v1 -> Parallel Futures persistence across refresh
    console.log("2. Testing Parallel Futures comparison & refresh persistence...");
    await page.getByRole("button", { name: /Compare on Snapshot v1/i }).click();
    await page.waitForURL(/\/workspace\/org_github_recovery\/compare\?comparisonId=cmp_/);
    await page.getByText("Queue Drain Trade-Offs").waitFor({ timeout: 15000 });
    await page.getByText("Webhook Delivery Queue").first().waitFor();
    await page.getByText("Pages Build Queue").first().waitFor();

    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("Queue Drain Trade-Offs").waitFor({ timeout: 15000 });
    await page.getByText("Policy A").first().waitFor();
    await page.getByText("Policy B").first().waitFor();

    // 3. Personal Demo Workspace fork, low-capacity sensitivity, and 2D graph fallback
    console.log("3. Testing Personal Workspace fork & low-capacity sensitivity...");
    await page.goto(`${WEB_URL}/workspace/org_github_recovery/city`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Customize in Personal Workspace/i }).click();
    await page.waitForURL(/\/workspace\/org_[a-z0-9]+\/city/);
    const personalOrgId = page.url().match(/\/workspace\/(org_[^/]+)\/city/)?.[1];
    assert.ok(personalOrgId && personalOrgId !== "org_github_recovery", "Expected forked personal org ID");

    // Edit assumptions: lower capacity to 650/min and run Policy A -> verify queue does not drain
    await page.getByRole("button", { name: /Edit Assumptions/i }).click();
    const budgetInput = page.locator('label:has-text("Total Budget (/min)") input');
    await budgetInput.fill("650");
    await page.getByRole("button", { name: "Run Policy A (Shared)", exact: true }).click();
    await page.getByText(/Did NOT drain within horizon/i).first().waitFor({ timeout: 15000 });

    // Verify 2D Graph toggle works cleanly
    await page.getByRole("button", { name: /^Graph$/i }).click();
    await page.getByText("2D Dependency Twin View").waitFor();

    // Create a report from this active run and test private authenticated downloads
    console.log("4. Testing Private Authenticated Report Downloads (PDF, CSV, JSON)...");
    await page.getByRole("button", { name: /^Report$/i }).click();
    await page.waitForURL(new RegExp(`/workspace/${personalOrgId}/reports/rep_`));
    await page.getByText("Workflow Impact Over Time").waitFor();

    for (const [btnLabel, expectedExt, checkFn] of [
      ["Export PDF (Static)", ".pdf", (buf) => buf.subarray(0, 8).toString("latin1").startsWith("%PDF-1.4")],
      ["CSV", ".csv", (buf) => buf.toString("utf-8").includes("QUEUE_METRIC") && buf.toString("utf-8").includes("github.blog")],
      ["JSON", ".json", (buf) => JSON.parse(buf.toString("utf-8")).run_id?.startsWith("sim_")],
    ]) {
      const [dl] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: btnLabel, exact: btnLabel !== "Export PDF (Static)" }).click(),
      ]);
      const p = await dl.path();
      const buf = fs.readFileSync(p);
      assert.ok(dl.suggestedFilename().endsWith(expectedExt), `Expected ${expectedExt}, got ${dl.suggestedFilename()}`);
      assert.ok(checkFn(buf), `Export validation failed for ${expectedExt}`);
    }

    // 5. Ecosystem edit -> historical replay snapshot integrity + Rerun on latest model + stale import preview
    console.log("5. Testing Historical Replay integrity, Rerun, & Stale Import Preview...");
    const simsBefore = await page.goto(`${WEB_URL}/workspace/${personalOrgId}/simulations`, { waitUntil: "networkidle" });
    assert.equal(simsBefore.status(), 200);
    await page.getByRole("link", { name: /Inspect & Replay/i }).first().click();
    await page.waitForURL(new RegExp(`/workspace/${personalOrgId}/simulations/sim_`));
    const v1SimUrl = page.url();

    await page.goto(`${WEB_URL}/workspace/${personalOrgId}/ecosystem`, { waitUntil: "networkidle" });
    await page.getByPlaceholder("e.g. Loyalty Engine").fill("Cache Relay");
    await page.getByRole("button", { name: /^Add System$/i }).click();
    await page.getByText("System added and 3D city layout updated.").waitFor();

    // Test stale import preview invalidation
    await page.getByRole("button", { name: /CSV \/ JSON Import/i }).click();
    await page.getByRole("button", { name: /Preview & Validate/i }).click();
    await page.getByText("Validation Status: Passed").waitFor();
    const commitBtn = page.getByRole("button", { name: /Commit Validated Import/i });
    assert.equal(await commitBtn.isDisabled(), false);
    const importArea = page.getByLabel("Import payload");
    await importArea.fill((await importArea.inputValue()) + "\n");
    await page.getByText(/Import content or format changed after preview/i).waitFor();
    assert.equal(await commitBtn.isDisabled(), true);

    // Return to historical simulation v1 and verify snapshot intact + Rerun on latest model (v2)
    await page.goto(v1SimUrl, { waitUntil: "networkidle" });
    await page.getByText(/Replaying historical snapshot v1/i).waitFor();
    await page.getByRole("button", { name: /Rerun on latest model \(v2\)/i }).click();
    await page.waitForURL((u) => u.toString() !== v1SimUrl && /\/simulations\/sim_/.test(u.toString()));
    await page.getByText(/Original Snapshot v2/i).waitFor();

    // 6. Integrations backend status check
    console.log("6. Testing Integrations backend verification...");
    await page.goto(`${WEB_URL}/workspace/${personalOrgId}/integrations`, { waitUntil: "networkidle" });
    await page.getByText("Verified (SELECT 1)").waitFor();
    await page.getByText("deterministic").first().waitFor();

    // 7. Mobile viewport (390x844) navigation & Escape close
    console.log("7. Testing Small-Screen Navigation (390x844)...");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: /Open navigation menu/i }).click();
    const drawer = page.getByRole("dialog", { name: /Workspace navigation drawer/i });
    await drawer.waitFor();
    for (const navLabel of ["Overview", "3D City (Digital Twin)", "Ecosystem Builder", "Simulations", "Compare Scenarios", "Reports", "Integrations", "Settings"]) {
      await drawer.getByRole("link", { name: navLabel }).waitFor();
    }
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "hidden" });

    // 8. Second isolated visitor cannot access Visitor 1's personal workspace
    console.log("8. Testing Multi-Visitor Isolation (403 Forbidden)...");
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page2 = await ctx2.newPage();
    await page2.goto(`${WEB_URL}/workspace/${personalOrgId}/ecosystem`, { waitUntil: "networkidle" });
    await page2.getByText("Unable to load data").waitFor({ timeout: 10000 });
    await page2.getByText(/Access denied/i).waitFor();
    await ctx2.close();

    await ctx1.close();

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join("; ")}`);
    assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join("; ")}`);
    console.log("ALL BROWSER E2E ASSERTIONS PASSED! (0 page errors, 0 console errors)");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("E2E TEST FAILED:", err);
  process.exit(1);
});
