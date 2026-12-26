import { expect, test, type Page } from "@playwright/test";
import { clinic, login, PASSWORD, resetOwnerTwoFactor, totp } from "./helpers";

async function ownerSignIn(page: Page) {
  await resetOwnerTwoFactor();
  await login(page, "demo-small", "owner@demo-small.test");
  await expect(page).toHaveURL(/\/account\/security/);
  await page.getByLabel("Enter your password to start").fill(PASSWORD);
  await page.getByRole("button", { name: "Start setup" }).click();
  const secret = (await page.locator("code").first().textContent())!.trim();
  await page.getByLabel(/6-digit code/).fill(totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("owner: WhatsApp panel setup screen and a campaign draft (mock provider, no real messages)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "one run is enough");
  test.setTimeout(180_000);
  await ownerSignIn(page);

  await page.goto(`${clinic("demo-small")}/whatsapp`);
  await expect(page.getByText(/message\(s\) handed to WhatsApp/)).toBeVisible();

  // Switching to the panel asks for its login; nothing is sent to the real panel here.
  await page.getByLabel("Provider", { exact: true }).selectOption("panel");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("No panel login saved yet.")).toBeVisible();
  await expect(page.getByText(/Save your WhatsApp panel login below/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Check and save" })).toBeVisible();
  await expect(page.getByText("appointment_reminder").first()).toBeVisible();
  // Back to the mock provider for the rest of the demo.
  await page.getByLabel("Provider", { exact: true }).selectOption("mock");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("No panel login saved yet.")).toHaveCount(0);

  // Campaign draft with the mock panel's templates.
  await page.getByRole("link", { name: "Campaigns" }).click();
  await expect(page).toHaveURL(/\/whatsapp\/campaigns/);
  await expect(page.getByText(/latest marketing consent/)).toBeVisible();
  await page.getByRole("button", { name: "Load approved templates" }).click();
  await page.getByLabel("Campaign name", { exact: true }).fill("E2E health camp");
  await page.getByLabel("Template", { exact: true }).selectOption("mock-health_camp-en");
  await page.getByLabel("{{1}}").fill("Sharma Family Clinic");
  await page.getByLabel("{{2}}").fill("Sunday 10 AM");
  await expect(page.getByText("Sharma Family Clinic: Free health check-up camp on Sunday 10 AM.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Count patients" }).click();
  await expect(page.getByText(/patient number\(s\) will get this/)).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/whatsapp\/campaigns\/[0-9a-f-]{36}/);
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();

  // Starting either asks to confirm the count or says nobody has agreed yet.
  await page.getByRole("button", { name: "Start campaign" }).click();
  await expect(page.getByText(/This will send to \d+ patient number|No patient has agreed/)).toBeVisible();
  const cancelVisible = await page.getByRole("button", { name: "Cancel", exact: true }).isVisible();
  if (cancelVisible) await page.getByRole("button", { name: "Cancel", exact: true }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Cancel campaign" }).click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
});
