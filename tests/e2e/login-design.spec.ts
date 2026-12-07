import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("redesigned login fits desktop and laptop sizes while retaining Arabic motion and sign-in controls", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "pos-login-design-")),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
    env,
  });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await page.evaluate(async () => {
      await window.store.call("setup", {
        business_name: "Saleem Super Stored",
        name: "Owner",
        username: "owner",
        password: "owner-password",
      });
      await window.store.call("logout");
    });
    await page.reload();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const prayer = page.locator(".auth-bismillah-track");
    await expect(prayer.locator("span").first()).toHaveText(
      "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ",
    );
    expect(
      await prayer.evaluate(
        (element) => getComputedStyle(element).animationName,
      ),
    ).toBe("auth-bismillah-scroll");
    const start = await prayer.evaluate(
      (element) => getComputedStyle(element).transform,
    );
    await expect
      .poll(() =>
        prayer.evaluate((element) => getComputedStyle(element).transform),
      )
      .not.toBe(start);
    for (const viewport of [
      { width: 1536, height: 1024 },
      { width: 1366, height: 768 },
      { width: 1024, height: 700 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(
        page.getByRole("heading", { name: "Welcome back", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Sign in", exact: true }),
      ).toBeInViewport();
      await expect(
        page.getByLabel("Password", { exact: true }),
      ).toBeInViewport();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await page
          .locator(".auth-right")
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
      ).toBe(true);
      await page.screenshot({
        path: `test-results/login-design-${viewport.width}.png`,
      });
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(
      await prayer.evaluate(
        (element) => getComputedStyle(element).animationName,
      ),
    ).toBe("none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page
      .getByRole("button", { name: "Forgot owner password?", exact: true })
      .click();
    const recovery = page.getByRole("dialog", {
      name: "Recover owner account",
      exact: true,
    });
    await expect(recovery).toBeVisible();
    await recovery.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByLabel("Username", { exact: true }).fill("owner");
    await page
      .getByLabel("Password", { exact: true })
      .fill("incorrect-password");
    await page
      .getByRole("button", { name: "Show password", exact: true })
      .click();
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
      "type",
      "text",
    );
    await page
      .getByRole("button", { name: "Hide password", exact: true })
      .click();
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
      "type",
      "password",
    );
    await page.getByLabel("Password", { exact: true }).press("Enter");
    await expect(page.locator(".error-box")).toContainText(
      "Incorrect username or password",
    );
    await page.getByLabel("Password", { exact: true }).fill("owner-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Store overview", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Lock workspace", exact: true })
      .click();
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
      "type",
      "password",
    );
  } finally {
    await app.close();
  }
});
