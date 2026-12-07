import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const entryPoint = resolve(
  process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs",
);

test("each client signs in after registration and again after restart", async () => {
  test.setTimeout(120000);
  for (const name of ["Alpha Mart", "Beta General Store"]) {
    const env: Record<string, string> = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    );
    env.SALEEM_TEST_DATA = mkdtempSync(join(tmpdir(), "devzone-client-"));
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.VITE_DEV_SERVER_URL;
    let app = await electron.launch({
      args: [entryPoint],
      env,
    });
    try {
      let page = await app.firstWindow();
      await page.waitForLoadState("domcontentloaded");
      const call = (action: string, payload?: unknown): Promise<any> =>
        page.evaluate(
          ({ action, payload }) => window.store.call(action, payload),
          { action, payload },
        );
      await expect(
        page.getByRole("heading", {
          name: "Let’s set up your store",
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.getByRole("navigation")).toHaveCount(0);
      await expect(
        page.getByRole("img", { name: "Saleem Super Store" }),
      ).toHaveCount(0);
      await expect(call("catalog")).rejects.toThrow(/sign in/i);
      await page
        .getByLabel("Store / business name", { exact: true })
        .fill(name);
      await page.getByLabel("Your name", { exact: true }).fill("Shop Owner");
      await page.getByLabel("Username", { exact: true }).fill("owner");
      await page.getByLabel("Password", { exact: true }).fill("owner-password");
      await page
        .getByLabel("Confirm password", { exact: true })
        .fill("different-password");
      await page
        .getByRole("button", {
          name: "Create administrator account",
          exact: true,
        })
        .click();
      await expect(page.locator(".error-box")).toContainText(
        "Passwords do not match.",
      );
      expect((await call("status")).initialized).toBe(false);
      for (const viewport of [
        { width: 1366, height: 768 },
        { width: 1024, height: 700 },
      ]) {
        await page.setViewportSize(viewport);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
        await page
          .getByLabel("Store / business name", { exact: true })
          .scrollIntoViewIfNeeded();
        await page.locator(".auth-right").evaluate((element) => {
          element.scrollTop = 0;
        });
        await page.screenshot({
          path: `test-results/client-setup-${name.split(" ")[0]}-${viewport.width}.png`,
        });
      }
      await page
        .getByLabel("Confirm password", { exact: true })
        .fill("owner-password");
      await page
        .getByRole("button", { name: "Show password", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: "Create administrator account",
          exact: true,
        })
        .click();
      await expect(
        page.getByRole("heading", { name: "Welcome back", exact: true }),
      ).toBeVisible();
      await expect(page.locator(".toast")).toContainText(
        "Account created. Please sign in.",
      );
      await expect(page.locator(".auth-brand .brand")).toContainText(name);
      await expect(page.getByRole("navigation")).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Store overview", exact: true }),
      ).toHaveCount(0);
      await expect(page.getByLabel("Password", { exact: true })).toHaveValue(
        "",
      );
      await expect(page.getByLabel("Username", { exact: true })).toHaveValue(
        "",
      );
      await expect(
        page.getByLabel("Password", { exact: true }),
      ).toHaveAttribute("type", "password");
      await expect(
        page.getByLabel("Confirm password", { exact: true }),
      ).toHaveCount(0);
      expect(await call("status")).toMatchObject({
        initialized: true,
        user: null,
      });
      await expect(call("catalog")).rejects.toThrow(/sign in/i);
      await expect(call("dashboard")).rejects.toThrow(/sign in/i);
      await page.screenshot({
        path: `test-results/client-created-login-${name.split(" ")[0]}.png`,
      });
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Welcome back", exact: true }),
      ).toBeVisible();
      await page.getByLabel("Username", { exact: true }).fill("owner");
      await page
        .getByLabel("Password", { exact: true })
        .fill("incorrect-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.locator(".error-box")).toContainText(
        "Incorrect username or password",
      );
      await expect(page.getByRole("navigation")).toHaveCount(0);
      await page.getByLabel("Password", { exact: true }).fill("owner-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Store overview", exact: true }),
      ).toBeVisible();
      await expect(page.locator(".sidebar .brand")).toContainText(name);
      expect((await call("catalog")).products).toEqual([]);
      expect(await call("suppliers")).toEqual([]);
      expect(await call("sales")).toEqual([]);
      expect(await call("customers")).toEqual([]);
      expect(await call("purchases")).toEqual([]);
      expect(await call("loans")).toEqual([]);
      expect(await call("expenses")).toEqual([]);
      expect(await call("held.list")).toEqual([]);
      expect((await call("inventory")).batches).toEqual([]);
      expect((await call("settings")).business_name).toBe(name);
      await call("supplier.save", { name: `${name} supplier` });
      await app.close();
      app = await electron.launch({
        args: [entryPoint],
        env,
      });
      page = await app.firstWindow();
      await page.waitForLoadState("domcontentloaded");
      await expect(
        page.getByRole("heading", { name: "Welcome back", exact: true }),
      ).toBeVisible();
      await expect(page.locator(".auth-brand .brand")).toContainText(name);
      await expect(
        page.getByLabel("Store / business name", { exact: true }),
      ).toHaveCount(0);
      await expect(
        call("setup", {
          name: "Replacement",
          username: "other",
          password: "other-owner-password",
        }),
      ).rejects.toThrow("already configured");
      await page.getByLabel("Username", { exact: true }).fill("owner");
      await page.getByLabel("Password", { exact: true }).fill("owner-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Store overview", exact: true }),
      ).toBeVisible();
      expect((await call("suppliers")).map((row: any) => row.name)).toEqual([
        `${name} supplier`,
      ]);
    } finally {
      await app.close();
    }
  }
});
