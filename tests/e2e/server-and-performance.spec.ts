import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  addMenuItemToCart,
  clearAllEmulators,
  dismissWelcomeSplash,
  seedBaseRestaurantData,
} from "./emulatorHelpers";

interface PerfMetric {
  route: string;
  httpStatus: number;
  ttfbMs: number;
  domContentLoadedMs: number;
  loadMs: number;
  failedRequests: number;
}

const perfMetrics: PerfMetric[] = [];

test.describe("Server Health, Asset Integrity & Performance", () => {
  test.beforeAll(async () => {
    await clearAllEmulators();
    await seedBaseRestaurantData();
  });

  test.afterAll(() => {
    const outDir = path.resolve("Smart-Cafe-Test-Reports/Quality");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, "perf-results.json"),
      JSON.stringify(perfMetrics, null, 2),
      "utf8",
    );
  });

  test("Routes respond 200 OK with clean load timings and zero broken assets", async ({
    page,
  }) => {
    // Avoid offline/firewall stalls on external Google Fonts CDN during headless QA
    await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//i, (route) =>
      route.fulfill({ status: 200, contentType: "text/css", body: "" }),
    );
    // Warm up Vite dev module transform cache before measuring warm navigation timings
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await dismissWelcomeSplash(page);

    for (const route of ["/", "/menu", "/reserve-table", "/track", "/login"]) {
      let failedRequests = 0;
      const listener = (res: { status: () => number; url: () => string }) => {
        if (res.status() >= 400 && !res.url().includes("favicon")) {
          failedRequests += 1;
        }
      };
      page.on("response", listener);

      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      await expect(page.locator("main, section, form").first()).toBeVisible();

      const timing = await page.evaluate(() => {
        const nav = performance.getEntriesByType(
          "navigation",
        )[0] as PerformanceNavigationTiming | undefined;
        if (!nav) return { ttfbMs: 0, domContentLoadedMs: 0, loadMs: 0 };
        return {
          ttfbMs: Math.round(nav.responseStart - nav.requestStart),
          domContentLoadedMs: Math.round(
            Math.max(0, nav.domContentLoadedEventEnd - nav.startTime),
          ),
          loadMs: Math.round(Math.max(0, nav.loadEventEnd - nav.startTime)),
        };
      });

      page.off("response", listener);

      expect(failedRequests, `Failed HTTP assets on ${route}`).toBe(0);
      expect(timing.domContentLoadedMs).toBeLessThan(15_000);

      perfMetrics.push({
        route,
        httpStatus: response?.status() ?? 0,
        ttfbMs: timing.ttfbMs,
        domContentLoadedMs: timing.domContentLoadedMs,
        loadMs: timing.loadMs,
        failedRequests,
      });
    }
  });

  test("Customer cart survives page refresh cleanly", async ({ page }) => {
    await page.goto("/menu", { waitUntil: "domcontentloaded" });
    await dismissWelcomeSplash(page);
    await addMenuItemToCart(page, "Aroma Special Pizza");

    await page.goto("/cart", { waitUntil: "domcontentloaded" });
    await dismissWelcomeSplash(page);
    await expect(page.getByText("Aroma Special Pizza")).toBeVisible();

    await page.reload({ waitUntil: "domcontentloaded" });
    await dismissWelcomeSplash(page);
    await expect(page.getByText("Aroma Special Pizza")).toBeVisible();
  });
});
