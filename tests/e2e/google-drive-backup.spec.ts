import { test, expect, _electron as electron } from "@playwright/test";
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";

test("Google Drive backup folder persists and creates verified snapshots without claiming cloud upload", async () => {
  test.setTimeout(120000);
  const root = mkdtempSync(join(tmpdir(), "pos-drive-backup-"));
  const directory = join(root, "My Drive", "POS Backups");
  mkdirSync(directory, { recursive: true });
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (e): e is [string, string] => e[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: join(root, "store"),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const launch = () =>
    electron.launch({
      args: [resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs")],
      env,
    });
  let app = await launch();
  let page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  const call = (action: string, payload?: unknown): Promise<any> =>
    page.evaluate(({ action, payload }) => window.store.call(action, payload), {
      action,
      payload,
    });
  const choose = async (folder: string | null, google = true) => {
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = (async () => ({
        canceled: folder === null,
        filePaths: folder === null ? [] : [folder],
      })) as typeof dialog.showOpenDialog;
    }, folder);
    await page
      .getByRole("button", {
        name: google ? "Use Google Drive folder" : "Choose backup folder",
        exact: true,
      })
      .click();
  };
  try {
    await call("setup", {
      name: "Owner",
      username: "owner",
      password: "owner-password",
    });
    await call("customer.save", { name: "Saved before Drive setup" });
    await page.reload();
    await page
      .getByRole("button", { name: "Backup & Restore", exact: true })
      .click();
    await choose(null);
    expect((await call("backup.status")).directory).toBe("");
    await choose(directory);
    await expect(
      page.getByText("Google Drive sync folder", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "Cloud upload is handled" }),
    ).toContainText("not verified here");
    expect(await call("backup.status")).toMatchObject({
      provider: "google-drive",
      directory,
      error: "",
    });
    let copies = readdirSync(directory).filter((n) => n.endsWith(".db"));
    expect(copies).toHaveLength(1);
    const snapshot = new Database(join(directory, copies[0]), {
      readonly: true,
    });
    try {
      expect(snapshot.pragma("integrity_check", { simple: true })).toBe("ok");
      expect(snapshot.prepare("SELECT name FROM customers").all()).toEqual([
        { name: "Saved before Drive setup" },
      ]);
    } finally {
      snapshot.close();
    }
    const invalid = join(root, "invalid-file");
    writeFileSync(invalid, "occupied");
    await choose(invalid);
    await expect(page.locator(".toast.error")).toBeVisible();
    expect(await call("backup.status")).toMatchObject({
      provider: "google-drive",
      directory,
    });
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    await page.reload();
    await page
      .getByRole("button", { name: "Backup & Restore", exact: true })
      .click();
    await expect(
      page.getByText("Google Drive sync folder", { exact: true }),
    ).toBeVisible();
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = (async () => {
        throw new Error("Unexpected folder picker during backup");
      }) as typeof dialog.showOpenDialog;
    });
    await page
      .getByRole("button", { name: "Back up now", exact: true })
      .click();
    await expect(page.locator(".toast")).toContainText(
      "Backup created and verified",
    );
    copies = readdirSync(directory).filter((n) => n.endsWith(".db"));
    expect(copies.length).toBeGreaterThanOrEqual(2);
    renameSync(directory, directory + "-offline");
    await expect(call("backup.create")).rejects.toThrow(/unavailable/i);
    expect(await call("backup.status")).toMatchObject({
      provider: "google-drive",
      directory,
    });
    renameSync(directory + "-offline", directory);
    const local = join(root, "USB-backups");
    mkdirSync(local);
    await choose(local, false);
    await expect(
      page.getByText("Local or external folder", { exact: true }),
    ).toBeVisible();
    expect(await call("backup.status")).toMatchObject({
      provider: "local",
      directory: local,
      error: "",
    });
    await page.setViewportSize({ width: 1040, height: 700 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await call("user.save", {
      name: "Cashier",
      username: "cashier",
      password: "cashier-password",
      role: "cashier",
    });
    await call("login", { username: "cashier", password: "cashier-password" });
    await expect(call("backup.chooseGoogleDrive")).rejects.toThrow(
      /permission/i,
    );
  } finally {
    await app.close();
  }
});
