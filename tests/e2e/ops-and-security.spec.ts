import { expect, test } from "@playwright/test";
import {
  clearAllEmulators,
  seedBaseRestaurantData,
  seedEmulatorStaffUser,
} from "./emulatorHelpers";

test.describe("Role Auth Guards, Admin, Staff POS, Kitchen & Notifications E2E", () => {
  test.beforeEach(async () => {
    await clearAllEmulators();
    await seedBaseRestaurantData();
    await seedEmulatorStaffUser("admin@aromabakery.test", "Admin@12345", "admin");
    await seedEmulatorStaffUser("staff@aromabakery.test", "Staff@12345", "staff");
    await seedEmulatorStaffUser(
      "kitchen@aromabakery.test",
      "Kitchen@12345",
      "kitchen",
    );
  });

  test("Unauthenticated users are blocked from Admin, Staff, and Kitchen routes", async ({
    page,
  }) => {
    for (const protectedRoute of ["/admin", "/staff/billing", "/kitchen"]) {
      await page.goto(protectedRoute);
      await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
    }
  });

  test("Admin logs in via Auth Emulator, inspects Operations Alerts and core Admin routes", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/login");
    await page.getByLabel("Email address").fill("admin@aromabakery.test");
    await page.getByLabel("Password").fill("Admin@12345");
    await page.getByRole("button", { name: /^Sign In$/i }).click();

    await expect(page).toHaveURL(/\/admin/, { timeout: 20_000 });

    // Open Operations Notification Center
    const alertsBtn = page.getByRole("button", { name: /Notifications/i });
    await expect(alertsBtn).toBeVisible();
    await alertsBtn.click();
    await expect(
      page.getByRole("dialog", { name: /Live Operations Notifications/i }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Verify Admin routes load without runtime crashes
    for (const adminRoute of [
      "/admin/orders",
      "/admin/billing",
      "/admin/payments",
      "/admin/reports",
      "/admin/settings",
    ]) {
      await page.goto(adminRoute, { waitUntil: "domcontentloaded" });
      await expect(page.locator("main, h1, h2").first()).toBeVisible();
    }

    expect(pageErrors).toEqual([]);
  });

  test("Staff settles Quick Bill POS order and gets WhatsApp link with /track", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/login");
    await page.getByLabel("Email address").fill("staff@aromabakery.test");
    await page.getByLabel("Password").fill("Staff@12345");
    await page.getByRole("button", { name: /^Sign In$/i }).click();

    await expect(page).toHaveURL(/\/staff/, { timeout: 20_000 });
    await page.goto("/staff/billing");

    // Switch to Quick Bill mode
    await page.getByRole("button", { name: /Quick Bill/i }).click();
    await expect(page.getByText("Aroma Special Pizza")).toBeVisible();

    // Add pizza to POS bill
    await page.getByText("Aroma Special Pizza").first().click();

    // Open Settlement modal -> Save & Settle Bill
    const settleTrigger = page
      .getByRole("button", { name: /^Settle$/i })
      .first();
    await settleTrigger.click();

    const saveSettleBtn = page.getByRole("button", {
      name: /Save & Settle Bill/i,
    });
    await expect(saveSettleBtn).toBeVisible();
    await saveSettleBtn.click();

    // Receipt modal opens with WhatsApp link pointing to /track
    const whatsappLink = page.getByRole("link", { name: /WhatsApp/i });
    await expect(whatsappLink).toBeVisible({ timeout: 15_000 });
    const href = await whatsappLink.getAttribute("href");
    expect(href).toContain("https://wa.me/");
    expect(decodeURIComponent(href ?? "")).toContain("/track?orderId=ARDC");

    expect(pageErrors).toEqual([]);
  });

  test("Kitchen staff logs in and accesses live KDS and Kitchen Notifications", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/login");
    await page.getByLabel("Email address").fill("kitchen@aromabakery.test");
    await page.getByLabel("Password").fill("Kitchen@12345");
    await page.getByRole("button", { name: /^Sign In$/i }).click();

    await expect(page).toHaveURL(/\/kitchen/, { timeout: 20_000 });
    await expect(page.getByText(/Kitchen Display Panel/i)).toBeVisible();

    const alertsBtn = page.getByRole("button", { name: /Notifications/i });
    await alertsBtn.click();
    await expect(page.getByText(/Kitchen Live Alerts/i)).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
