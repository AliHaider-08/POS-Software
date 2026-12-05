import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import Database from "better-sqlite3";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("local backup folder, verified versions, failed selection and automatic restart backup", async ({}, testInfo) => {
  test.setTimeout(120000);
  const root = mkdtempSync(join(tmpdir(), "saleem-backup-e2e-"));
  const directory = join(root, "POS backup");
  mkdirSync(directory);
  const invalidDirectory = join(root, "not-a-folder.txt");
  writeFileSync(invalidDirectory, "A file cannot be a backup directory.");
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  env.SALEEM_TEST_DATA = join(root, "store");
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  let application: ElectronApplication | undefined;
  let page!: Page;
  const launch = async () => {
    application = await electron.launch({
      executablePath: process.env.SALEEM_TEST_ELECTRON,
      args: [resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs")],
      env,
    });
    page = await application.firstWindow();
    await page.waitForLoadState("domcontentloaded");
  };
  const call = (action: string, payload?: unknown) =>
    page.evaluate(({ action, payload }) => window.store.call(action, payload), {
      action,
      payload,
    });
  const choose = async (folder: string | null) => {
    await application!.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: folder === null,
        filePaths: folder === null ? [] : [folder],
      });
    }, folder);
    await page
      .getByRole("button", { name: "Choose backup folder", exact: true })
      .click();
  };
  const snapshots = () =>
    readdirSync(directory).filter((name) =>
      /^saleem-backup-.+\.db$/.test(name),
    );
  const customersInSnapshot = (name: string) => {
    const snapshot = new Database(join(directory, name), {
      readonly: true,
      fileMustExist: true,
    });
    try {
      expect(snapshot.pragma("integrity_check", { simple: true })).toBe("ok");
      expect(snapshot.pragma("foreign_key_check")).toEqual([]);
      return snapshot.prepare("SELECT name FROM customers ORDER BY id").all();
    } finally {
      snapshot.close();
    }
  };
  try {
    await launch();
    await call("setup", {
      name: "Backup owner",
      username: "owner",
      password: "owner-password-123",
    });
    await call("customer.save", { name: "Before choosing backup folder" });
    await page.reload();
    await page
      .getByRole("button", { name: "Backup & Restore", exact: true })
      .click();
    await expect(page.locator(".backup-banner")).toContainText("Action needed");
    await expect(
      page.getByRole("button", { name: "Back up now", exact: true }),
    ).toBeDisabled();

    await choose(null);
    await expect(
      page.getByRole("button", { name: "Choose backup folder", exact: true }),
    ).toBeEnabled();
    expect((await call("backup.status")).directory).toBe("");
    await expect(page.locator(".toast")).toHaveCount(0);

    // The chosen folder deliberately shares the live database's physical disk.
    await choose(directory);
    await expect(page.locator(".toast")).toContainText("first backup created");
    const configured = await call("backup.status");
    expect(configured.directory).toBe(directory);
    expect(configured.last).toBeTruthy();
    expect(configured.error).toBe("");
    expect(snapshots()).toHaveLength(1);
    expect(customersInSnapshot(snapshots()[0])).toEqual([
      { name: "Before choosing backup folder" },
    ]);
    await expect(page.locator(".backup-banner")).toContainText("Protected");
    await expect(
      page.getByRole("button", { name: "Back up now", exact: true }),
    ).toBeEnabled();

    await page.getByRole("button", { name: "Dismiss notification" }).click();
    await choose(null);
    await expect(
      page.getByRole("button", { name: "Choose backup folder", exact: true }),
    ).toBeEnabled();
    expect(await call("backup.status")).toMatchObject({
      directory,
      last: configured.last,
    });
    await expect(page.locator(".toast")).toHaveCount(0);

    await choose(invalidDirectory);
    await expect(page.locator(".toast.error")).toBeVisible();
    expect(await call("backup.status")).toMatchObject({
      directory,
      last: configured.last,
    });
    expect(snapshots()).toHaveLength(1);

    await call("customer.save", { name: "Recorded after first backup" });
    await page
      .getByRole("button", { name: "Back up now", exact: true })
      .click();
    await expect(page.locator(".toast")).toContainText(
      "Backup created and verified",
    );
    expect(snapshots()).toHaveLength(2);
    const latest = [...snapshots()].sort().at(-1)!;
    expect(customersInSnapshot(latest)).toEqual([
      { name: "Before choosing backup folder" },
      { name: "Recorded after first backup" },
    ]);
    await page.screenshot({
      path: testInfo.outputPath("configured-local-backups.png"),
    });

    await call("customer.save", { name: "Recorded before next daily startup" });
    const databasePath = (await call("backup.status")).database;
    await application!.close();
    application = undefined;
    // Simulate the following day's startup without changing the machine clock.
    const database = new Database(databasePath);
    try {
      database
        .prepare("UPDATE settings SET value=? WHERE key='last_backup'")
        .run(JSON.stringify("2020-01-01T00:00:00.000Z"));
    } finally {
      database.close();
    }
    const previousCount = snapshots().length;
    await launch();
    await call("login", { username: "owner", password: "owner-password-123" });
    await expect.poll(() => snapshots().length).toBeGreaterThan(previousCount);
    expect((await call("backup.status")).directory).toBe(directory);
    expect(customersInSnapshot([...snapshots()].sort().at(-1)!)).toEqual([
      { name: "Before choosing backup folder" },
      { name: "Recorded after first backup" },
      { name: "Recorded before next daily startup" },
    ]);
    expect(
      readdirSync(directory).some((name) => name.endsWith(".partial")),
    ).toBe(false);
  } finally {
    await application?.close();
  }
});
