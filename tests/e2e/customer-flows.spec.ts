import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import {
  addMenuItemToCart,
  clearAllEmulators,
  dismissWelcomeSplash,
  seedBaseRestaurantData,
} from "./emulatorHelpers";

interface AxeAuditSummary {
  route: string;
  violations: number;
  criticalOrSerious: number;
  details: { id: string; impact: string | null; help: string; nodes: number }[];
}

const a11yResults: AxeAuditSummary[] = [];

test.describe("Customer End-to-End & Accessibility Flows", () => {
  test.beforeEach(async () => {
    await clearAllEmulators();
    await seedBaseRestaurantData();
  });

  test.afterAll(() => {
    const outDir = path.resolve("Smart-Cafe-Test-Reports/Quality");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, "accessibility-results.json"),
      JSON.stringify(a11yResults, null, 2),
      "utf8",
    );
  });

  test("Customer completes full Menu -> Cart -> Takeaway Checkout -> Order Success -> Public /track flow", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    // Avoid offline/firewall timeouts on external Google Fonts CDN during headless QA
    await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//i, (route) =>
      route.fulfill({ status: 200, contentType: "text/css", body: "" }),
    );
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];
    const unexpected4xxUrls: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      const url = res.url();
      if (res.status() >= 500) {
        failedResponses.push(`${res.status()} ${url}`);
      } else if (
        res.status() >= 400 &&
        !url.includes("favicon") &&
        !url.includes("/google.firestore.v1.Firestore/Listen/")
      ) {
        unexpected4xxUrls.push(`${res.status()} ${url}`);
      }
    });

    // 1. Home page loads cleanly + Lucky Draw Announcement is visible
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await dismissWelcomeSplash(page);
    await expect(page.getByText(/Aroma Bakery/i).first()).toBeVisible();
    await expect(page.getByText(/LUCKY DRAW ANNOUNCEMENT/i)).toBeVisible();

    // Verify exact top nav order: Home -> Menu -> Orders -> Cart icon -> More
    const navTexts = await page
      .locator(".customer-nav > a, .customer-nav .customer-nav-more-btn")
      .allTextContents();
    expect(navTexts.map((t) => t.trim())).toEqual([
      "Home",
      "Menu",
      "Orders",
      "",
      "More",
    ]);

    const homeAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    a11yResults.push({
      route: "/",
      violations: homeAxe.violations.length,
      criticalOrSerious: homeAxe.violations.filter((v) =>
        ["critical", "serious"].includes(v.impact ?? ""),
      ).length,
      details: homeAxe.violations.map((v) => ({
        id: v.id,
        impact: v.impact ?? null,
        help: v.help,
        nodes: v.nodes.length,
      })),
    });

    // 2. Navigate to Menu, check category & Kitchen & Food Veg/Non-Veg filters, search & add item
    await page.goto("/menu", { waitUntil: "load" });
    await dismissWelcomeSplash(page);
    await expect(page.getByText("Aroma Special Pizza")).toBeVisible({ timeout: 25_000 });

    const kitchenFilterBtn = page.getByRole("button", { name: /Kitchen & Food/i });
    await kitchenFilterBtn.click();
    await expect(page.getByRole("button", { name: /^All$/i }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Veg/i }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Non-Veg/i }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^SOUPs$/i })).toHaveCount(0);

    const searchInput = page.getByPlaceholder(/search/i).first();
    await searchInput.fill("Pizza");
    await addMenuItemToCart(page, "Aroma Special Pizza");
    await expect(page.getByText(/View your cart and checkout/i)).toHaveCount(0);

    // Open Cart via bottom/header navigation so React CartContext state is preserved
    await page.getByRole("link", { name: /^Cart/i }).first().click();

    // 3. Verify Cart & proceed to Checkout
    await expect(page).toHaveURL(/\/cart/);
    await expect(page.getByText("Aroma Special Pizza")).toBeVisible();
    await page.getByRole("link", { name: /Proceed to Checkout/i }).click();

    // 4. Checkout flow -> Select Takeaway + Counter + Guest Name + Place Order
    await expect(page).toHaveURL(/\/checkout/);
    const takeawayOption = page.getByText(/Takeaway/i).first();
    await takeawayOption.click();

    await page.locator("#customer-name").fill("QA Test Guest");

    const payCounter = page.getByText(/Pay at Counter/i).first();
    if (await payCounter.isVisible().catch(() => false)) {
      await payCounter.click();
    }

    const placeOrderBtn = page.getByRole("button", { name: /Place Order/i });
    await placeOrderBtn.click();

    // 5. Order Success & Daily Serial Order ID verification
    await expect(page).toHaveURL(/\/order-success\/AR/i, { timeout: 25_000 });
    const orderUrl = page.url();
    const orderId = decodeURIComponent(orderUrl.split("/order-success/")[1] || "");
    expect(orderId).toMatch(/^AR[A-Z0-9-]+$/i);

    await expect(page.getByRole("heading", { name: /Order Confirmed!/i })).toBeVisible();
    await expect(page.getByText(orderId).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Pay Now via UPI/i })).toBeVisible();

    // 5b. Pay via UPI also appears on /orders and /orders/:id
    await page.goto("/orders", { waitUntil: "domcontentloaded" });
    await dismissWelcomeSplash(page);
    await expect(page.getByRole("button", { name: /Pay via UPI/i }).first()).toBeVisible();

    await page.goto(`/orders/${encodeURIComponent(orderId)}`, {
      waitUntil: "domcontentloaded",
    });
    await dismissWelcomeSplash(page);
    await expect(page.getByRole("button", { name: /Pay via UPI/i })).toBeVisible();

    // 6. Public WhatsApp self-service /track route works for any customer
    await page.goto(`/track?orderId=${encodeURIComponent(orderId)}`, {
      waitUntil: "domcontentloaded",
    });
    await dismissWelcomeSplash(page);
    await expect(page.getByText(new RegExp(orderId, "i")).first()).toBeVisible();
    await expect(page.getByText("Aroma Special Pizza")).toBeVisible();

    const trackAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    a11yResults.push({
      route: "/track",
      violations: trackAxe.violations.length,
      criticalOrSerious: trackAxe.violations.filter((v) =>
        ["critical", "serious"].includes(v.impact ?? ""),
      ).length,
      details: trackAxe.violations.map((v) => ({
        id: v.id,
        impact: v.impact ?? null,
        help: v.help,
        nodes: v.nodes.length,
      })),
    });

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      failedResponses,
      `Server 5xx errors: ${failedResponses.join("; ")}`,
    ).toEqual([]);
    expect(
      unexpected4xxUrls,
      `Unexpected 4xx HTTP responses: ${unexpected4xxUrls.join("; ")}`,
    ).toEqual([]);
    const nonEmulConsoleErrors = consoleErrors.filter(
      (line) =>
        !line.includes("favicon") &&
        !(
          unexpected4xxUrls.length === 0 &&
          line.includes("responded with a status of 400 (Bad Request)")
        ),
    );
    expect(
      nonEmulConsoleErrors,
      `Console errors: ${nonEmulConsoleErrors.join("; ")}`,
    ).toEqual([]);
  });

  test("Customer auxiliary routes & Mobile viewport render without horizontal overflow", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });

    // Verify Mobile Promo Carousel & Mobile More button drawer on Home
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await dismissWelcomeSplash(page);

    const promoSection = page.locator(".promo-carousel-section").first();
    await expect(promoSection).toBeVisible();
    const firstPromoTitle = promoSection.getByRole("heading", {
      name: "Fresh Wood-Fired Pizza Combo",
    });
    await expect(firstPromoTitle).toBeVisible();
    // Espresso Dark banner title must remain crisp white inside customer-layout
    await expect(firstPromoTitle).toHaveCSS("color", "rgb(255, 255, 255)");

    const nextSlideBtn = promoSection.getByRole("button", {
      name: "Next promotional slide",
    });
    await expect(nextSlideBtn).toBeVisible();
    await nextSlideBtn.click();
    await expect(promoSection.getByText("Weekend Brownie Treat")).toBeVisible();

    // Verify Slide 2 settles cleanly inside the mobile carousel viewport (no adjacent-slide overlap)
    await expect(async () => {
      const viewportBox = await promoSection.locator(".promo-carousel-viewport").boundingBox();
      const slide2Box = await promoSection.locator(".promo-carousel-slide.is-current").boundingBox();
      expect(viewportBox).not.toBeNull();
      expect(slide2Box).not.toBeNull();
      expect(Math.abs((slide2Box?.x ?? 0) - (viewportBox?.x ?? 0))).toBeLessThanOrEqual(3);
      expect(Math.abs((slide2Box?.width ?? 0) - (viewportBox?.width ?? 0))).toBeLessThanOrEqual(4);
    }).toPass({ timeout: 4_000 });

    // Confirm redundant mobile top-right header bag pill was removed
    await expect(page.locator(".customer-header-bag")).toHaveCount(0);

    const moreBtn = page.getByRole("button", { name: /^More$/i });
    await expect(moreBtn).toBeVisible();
    const moreBtnBox = await moreBtn.boundingBox();
    expect(moreBtnBox).not.toBeNull();
    expect((moreBtnBox?.x ?? 0) + (moreBtnBox?.width ?? 0)).toBeLessThanOrEqual(390);

    await moreBtn.click();
    const moreMenu = page.getByRole("menu", { name: "More customer services" });
    await expect(moreMenu).toBeVisible();
    const moreMenuBox = await moreMenu.boundingBox();
    expect(moreMenuBox).not.toBeNull();
    expect(moreMenuBox?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((moreMenuBox?.x ?? 0) + (moreMenuBox?.width ?? 0)).toBeLessThanOrEqual(390);
    await expect(moreMenu.getByRole("menuitem", { name: "Track Order" })).toBeVisible();
    await expect(moreMenu.getByRole("menuitem", { name: "Gaming Zone" })).toBeVisible();
    await expect(moreMenu.getByRole("menuitem", { name: "Lucky Draw" })).toBeVisible();

    await moreMenu.getByRole("menuitem", { name: "Gaming Zone" }).click();
    await expect(page).toHaveURL(/\/games/);
    await expect(moreMenu).toBeHidden();

    // Verify Reserve Table summary card uses readable light theme matching page (not dark #231a15)
    await page.goto("/reserve-table", { waitUntil: "domcontentloaded" });
    await dismissWelcomeSplash(page);
    const summaryHeading = page.getByRole("heading", {
      name: /Your reservation summary/i,
    });
    await expect(summaryHeading).toBeVisible();
    const summaryColors = await page.locator(".reservation-summary-card").evaluate((el) => {
      const style = window.getComputedStyle(el);
      const heading = el.querySelector("h2");
      const h2Color = heading ? window.getComputedStyle(heading).color : "";
      return { bg: style.backgroundColor, bgImage: style.backgroundImage, h2Color };
    });
    expect(summaryColors.bg).not.toBe("rgb(35, 26, 21)");
    expect(summaryColors.bgImage).toContain("linear-gradient");

    for (const route of [
      "/",
      "/menu",
      "/reserve-table",
      "/lucky-draw",
      "/games",
      "/gallery",
      "/track",
    ]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await dismissWelcomeSplash(page);
      await expect(page.locator("main, section").first()).toBeVisible();
      const overflowPx = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(
        overflowPx,
        `Horizontal overflow (${overflowPx}px) detected on mobile route ${route}`,
      ).toBeLessThanOrEqual(4);
    }

    expect(pageErrors).toEqual([]);
  });
});
