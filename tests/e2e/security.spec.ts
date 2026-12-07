import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("locks the desktop workspace, expires idle sessions and rejects IPC from another window", async () => {
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  env.SALEEM_TEST_DATA = mkdtempSync(join(tmpdir(), "saleem-auth-e2e-"));
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
    env,
  });
  try {
    const page = await app.firstWindow();
    await page.getByLabel("Your name").fill("Owner");
    await page
      .getByLabel("Store / business name", { exact: true })
      .fill("Security test store");
    await page.getByLabel("Username", { exact: true }).fill("owner");
    await page.getByLabel("Password", { exact: true }).fill("owner-password");
    await page
      .getByLabel("Confirm password", { exact: true })
      .fill("owner-password");
    await page
      .getByRole("button", { name: "Create administrator account" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Welcome back" }),
    ).toBeVisible();
    await page.getByLabel("Username", { exact: true }).fill("owner");
    await page.getByLabel("Password", { exact: true }).fill("owner-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Store overview" }),
    ).toBeVisible();
    const denied = await app.evaluate(async ({ BrowserWindow }, preload) => {
      const foreign = new BrowserWindow({
        show: false,
        webPreferences: {
          preload,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
        },
      });
      try {
        await foreign.loadURL("store://app/index.html");
        return await foreign.webContents.executeJavaScript(
          "typeof window.store === 'undefined' ? 'Missing preload' : window.store.call('catalog').then(()=>'', error=>error.message)",
        );
      } finally {
        foreign.destroy();
      }
    }, resolve("dist-electron/preload.cjs"));
    expect(denied).toBe("Untrusted request.");
    await page
      .getByRole("button", { name: "Lock workspace", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Welcome back" }),
    ).toBeVisible();
    const blocked = await page.evaluate(async () => {
      try {
        await window.store.call("catalog");
        return "";
      } catch (error) {
        return (error as Error).message;
      }
    });
    expect(blocked).toContain("sign in");
    const login = async () => {
      await page.getByLabel("Username", { exact: true }).fill("owner");
      await page.getByLabel("Password", { exact: true }).fill("owner-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Store overview" }),
      ).toBeVisible();
    };
    await login();
    await app.evaluate(() => {
      (globalThis as any).securityTestNow = Date.now;
      const original = Date.now;
      Date.now = () => original() + 16 * 60_000;
    });
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Welcome back" }),
    ).toBeVisible();
    await app.evaluate(() => {
      Date.now = (globalThis as any).securityTestNow;
    });
    await login();
    await app.evaluate(({ powerMonitor }) => {
      powerMonitor.emit("lock-screen");
    });
    expect(
      await page.evaluate(() => window.store.call("status")),
    ).toMatchObject({ user: null });
  } finally {
    await app.close();
  }
});
