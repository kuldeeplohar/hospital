import { expect, test } from "@playwright/test";
import { clinic, login, noHorizontalScroll, PASSWORD, resetOwnerTwoFactor, totp } from "./helpers";

test.describe.configure({ mode: "serial" });

test("reception: search patient, create token, bill and take payment", async ({ page }) => {
  await login(page, "demo-small", "reception@demo-small.test");
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto(`${clinic("demo-small")}/reception`);
  await page.getByPlaceholder("Search by name, UHID or mobile").fill("Kavita");
  await page.getByRole("option", { name: /Kavita Yadav/ }).click();
  await page.getByRole("button", { name: /Create token/ }).click();
  await expect(page.getByText(/Token .* created/)).toBeVisible();
  await noHorizontalScroll(page);
  await page.getByRole("link", { name: /Billing/ }).last().click();
  await expect(page.getByText("Consultation —").first()).toBeVisible();
  await page.getByRole("button", { name: "Finalise bill" }).click();
  const takePayment = page.getByRole("button", { name: "Take payment" });
  const warning = page.getByText("unpaid older bills", { exact: false });
  await expect(takePayment.or(warning)).toBeVisible();
  if (await warning.isVisible()) {
    // Warn-level rule: an older bill is unpaid; staff continue with a reason.
    await page.getByRole("textbox", { name: "Reason", exact: true }).fill("Patient will clear old dues next visit");
    await page.getByRole("button", { name: "Confirm" }).click();
  }
  await expect(takePayment).toBeVisible();
  await page.getByRole("button", { name: "Take payment" }).click();
  await expect(page.getByText(/RCP-\d{4}-\d{6}/)).toBeVisible();
  await expect(page.locator("dd").filter({ hasText: "₹0.00" }).first()).toBeVisible();
});

test("reception cannot open staff management (no-permission state)", async ({ page }) => {
  await login(page, "demo-small", "reception@demo-small.test");
  await page.goto(`${clinic("demo-small")}/settings/staff`);
  await expect(page.getByText("You don't have permission")).toBeVisible();
});

test("a user of one clinic cannot sign in to another clinic", async ({ page }) => {
  await login(page, "demo-hospital", "reception@demo-small.test", { expectSuccess: false });
  await expect(page.getByText("Email or password is wrong.")).toBeVisible();
});

test("doctor: open patient from queue, write and sign a prescription", async ({ page }) => {
  await login(page, "demo-small", "doctor@demo-small.test");
  await page.goto(`${clinic("demo-small")}/consult`);
  await page.getByRole("link", { name: "Kavita Yadav" }).last().click();
  await expect(page.getByText("The system records the doctor's decisions", { exact: false }).or(page.getByLabel("Diagnosis"))).toBeVisible();
  await page.getByLabel("Diagnosis").fill("Viral fever");
  await page.getByPlaceholder("Medicine").first().fill("Paracetamol 650");
  await page.getByPlaceholder("Dose").first().fill("1 tab");
  await page.getByPlaceholder("1-0-1").first().fill("1-0-1");
  await page.getByPlaceholder("Days").first().fill("3");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Sign prescription" }).click();
  await expect(page.getByText("Signed", { exact: true })).toBeVisible();
  // Fetched inside the browser: it resolves *.localhost itself, while Node's DNS may not.
  const href = (await page.getByRole("link", { name: /PDF/ }).first().getAttribute("href"))!;
  const pdfType = await page.evaluate(async (u) => (await fetch(u)).headers.get("content-type") ?? "", href);
  expect(pdfType).toContain("application/pdf");
});

test("owner: two-step setup, then today's dashboard (phone-friendly)", async ({ page }) => {
  await resetOwnerTwoFactor();
  await login(page, "demo-small", "owner@demo-small.test");
  await expect(page).toHaveURL(/\/account\/security/);
  await page.getByLabel("Enter your password to start").fill(PASSWORD);
  await page.getByRole("button", { name: "Start setup" }).click();
  const secret = (await page.locator("code").first().textContent())!.trim();
  await page.getByLabel(/6-digit code/).fill(totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText("Patients today")).toBeVisible();
  await expect(page.getByText("Collection")).toBeVisible();
  await expect(page.getByText("Total dues")).toBeVisible();
  await noHorizontalScroll(page);
  // Sign out and back in: now the code is asked at sign-in.
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "demo-small", "owner@demo-small.test");
  await expect(page).toHaveURL(/\/two-factor/);
  // A new 30-second window avoids reusing the setup code.
  await page.waitForTimeout(31_000);
  await page.getByLabel(/6-digit code/).fill(totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
});

test("public website: booking page shows free slots", async ({ page }) => {
  await page.goto(clinic("demo-small"));
  await expect(page).toHaveURL(/\/site/);
  await page.getByRole("link", { name: "Book appointment" }).first().click();
  await expect(page.getByRole("group", { name: "Time slot" }).or(page.getByText("No free slots"))).toBeVisible();
  await noHorizontalScroll(page);
});

test("no horizontal page scroll at 360 px on the main screens", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page, "demo-small", "reception@demo-small.test");
  for (const path of ["/dashboard", "/patients", "/patients/new", "/appointments", "/appointments/new", "/doctors", "/reception", "/opd", "/billing", "/billing/cash-closing", "/whatsapp"]) {
    await page.goto(`${clinic("demo-small")}${path}`);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});

test("patient app: installable shell, service worker for the offline page, unknown number reveals nothing", async ({ page }) => {
  await page.goto(`${clinic("demo-hospital")}/app`);
  await expect(page).toHaveURL(/\/app\/login/);
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifest).toBe("/app/manifest.webmanifest");
  const scope = await page.evaluate(async () => {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 15_000))]);
    return reg ? reg.scope : null;
  });
  expect(scope).toMatch(/\/app\/$/);
  await page.getByLabel("Mobile number").fill("9555500001");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText("If this number is registered with the clinic")).toBeVisible();
  await noHorizontalScroll(page);
});
