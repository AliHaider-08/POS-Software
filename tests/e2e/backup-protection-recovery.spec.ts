import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

async function launch(root: string) {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: root,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs")],
    env,
  });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  const call = (action: string, payload?: unknown): Promise<any> =>
    page.evaluate(({ action, payload }) => window.store.call(action, payload), {
      action,
      payload,
    });
  return { app, page, call };
}
const owner = { name: "Owner", username: "owner", password: "owner-password" };

test("encrypted backups persist across restart and reject a wrong passphrase or damaged file before restoring records", async () => {
  test.setTimeout(120000);
  const root = mkdtempSync(join(tmpdir(), "pos-protection-desktop-"));
  let session = await launch(root);
  const passphrase = "a separate backup passphrase 123";
  try {
    let { page, call } = session;
    await call("setup", owner);
    await call("customer.save", { name: "Record in encrypted snapshot" });
    await page.reload();
    await page
      .getByRole("button", { name: "Backup & Restore", exact: true })
      .click();
    await page.getByLabel("Future backup format").selectOption("enable");
    await page
      .getByLabel("New backup passphrase", { exact: true })
      .fill(passphrase);
    await page
      .getByLabel("Confirm backup passphrase", { exact: true })
      .fill(passphrase);
    await page.getByLabel("Versions to keep").selectOption("30");
    await page.getByLabel("Administrator login password").fill(owner.password);
    await page.getByRole("button", { name: "Save backup protection" }).click();
    await expect(
      page.getByText("Future backups are encrypted (.posbak).", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByLabel("Administrator login password")).toHaveValue(
      "",
    );
    await page
      .locator("section.card")
      .filter({
        has: page.getByRole("heading", {
          name: "Backup protection",
          exact: true,
        }),
      })
      .screenshot({ path: "output/backup-protection.png" });
    await page
      .getByRole("button", { name: "Back up now", exact: true })
      .click();
    await expect(page.locator(".toast")).toContainText(
      "Backup created and verified",
    );
    const status = await call("backup.status");
    expect(status).toMatchObject({ encrypted: true, retention: 30, error: "" });
    const file = join(status.directory, status.versions[0].name);
    expect(file.endsWith(".posbak")).toBe(true);
    expect(
      readFileSync(file).includes(Buffer.from("Record in encrypted snapshot")),
    ).toBe(false);
    await session.app.close();
    session = await launch(root);
    ({ page, call } = session);
    await call("login", owner);
    expect(await call("backup.status")).toMatchObject({
      encrypted: true,
      retention: 30,
    });
    await call("customer.save", { name: "Record after snapshot" });
    // Automatic and closing backups use the same persisted encryption settings;
    // manual backup must work after restart without re-entering the passphrase.
    const next = await call("backup.create");
    expect(next.endsWith(".posbak")).toBe(true);
    await session.app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
      dialog.showMessageBox = async () => ({
        response: 1,
        checkboxChecked: false,
      });
    }, file);
    await expect(
      call("backup.restore", { passphrase: "incorrect" }),
    ).rejects.toThrow(/passphrase/);
    expect(await call("customers")).toHaveLength(2);
    const damaged = join(root, "damaged.posbak");
    const bytes = readFileSync(file);
    bytes[bytes.length - 20] ^= 1;
    writeFileSync(damaged, bytes);
    await session.app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, damaged);
    await expect(call("backup.restore", { passphrase })).rejects.toThrow(
      /passphrase/,
    );
    expect(await call("customers")).toHaveLength(2);
    await session.app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, file);
    await page.reload();
    await page
      .getByRole("button", { name: "Backup & Restore", exact: true })
      .click();
    await page
      .getByLabel("Backup passphrase (encrypted files only)")
      .fill(passphrase);
    await page.getByRole("button", { name: "Validate a backup file" }).click();
    await expect(page.locator(".toast")).toContainText(
      "Backup integrity and schema checks passed",
    );
    await expect(
      page.getByLabel("Backup passphrase (encrypted files only)"),
    ).toHaveValue("");
    expect(await call("backup.restore", { passphrase })).toBe(true);
    expect(await call("status")).toMatchObject({ user: null });
    await call("login", owner);
    expect((await call("customers")).map((r: any) => r.name)).toEqual([
      "Record in encrypted snapshot",
    ]);
    expect(
      readdirSync(join(root, "database")).some((n) =>
        /^(decrypt-backup-|backup-plaintext-)/.test(n),
      ),
    ).toBe(false);
  } finally {
    await session.app.close();
  }
});

test("signed-out closing creates an encrypted backup without another password or folder prompt", async () => {
  const root = mkdtempSync(join(tmpdir(), "pos-encrypted-close-"));
  const { app, call } = await launch(root);
  const child = app.process();
  try {
    await call("setup", owner);
    await call("backup.protection.save", {
      mode: "enable",
      retention: 0,
      administrator_password: owner.password,
      passphrase: "a separate closing backup passphrase",
      confirm_passphrase: "a separate closing backup passphrase",
    });
    await call("customer.save", { name: "Saved before signed-out closing" });
    await call("logout");
    await app.evaluate(({ dialog }) => {
      process.env.SALEEM_TEST_CLOSE_PROMPT = "1";
      dialog.showMessageBox = async (...args: any[]) => {
        if (args.at(-1).title !== "Back up before closing")
          throw new Error("Unexpected extra closing dialog");
        return { response: 0, checkboxChecked: false };
      };
      dialog.showOpenDialog = async () => {
        throw new Error("Unexpected folder prompt during closing backup");
      };
    });
    const exited = app.waitForEvent("close");
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].close(),
    );
    await exited;
    const files = readdirSync(join(root, "backups"));
    expect(files).toHaveLength(1);
    expect(files[0].endsWith(".posbak")).toBe(true);
    expect(
      readFileSync(join(root, "backups", files[0]))
        .subarray(0, 19)
        .toString(),
    ).toBe("DEVZONE-POS-BACKUP\n");
    expect(
      readdirSync(join(root, "database")).some((n) =>
        n.startsWith("backup-plaintext-"),
      ),
    ).toBe(false);
  } finally {
    if (child.exitCode === null) {
      await app
        .evaluate(({ BrowserWindow }) => {
          for (const window of BrowserWindow.getAllWindows()) window.destroy();
        })
        .catch(() => {});
      await app.close().catch(() => {});
    }
  }
});

test("owner can generate an offline code and recover through the sign-in screen without losing store records", async () => {
  test.setTimeout(90000);
  const { app, page, call } = await launch(
    mkdtempSync(join(tmpdir(), "pos-recovery-desktop-")),
  );
  try {
    await call("setup", owner);
    await call("customer.save", { name: "Preserved recovery customer" });
    await page.reload();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page
      .getByRole("button", { name: "Owner recovery", exact: true })
      .click();
    await page.getByLabel("Administrator login password").fill("incorrect");
    await page.getByRole("button", { name: "Generate recovery code" }).click();
    await expect(page.locator(".error-box")).toContainText("incorrect");
    await expect(page.getByLabel("New owner recovery code")).toHaveCount(0);
    await page.getByLabel("Administrator login password").fill(owner.password);
    await page.getByRole("button", { name: "Generate recovery code" }).click();
    const codeField = page.getByLabel("New owner recovery code");
    await expect(codeField).toBeVisible();
    const code = await codeField.inputValue();
    expect(code.replaceAll("-", "")).toHaveLength(64);
    await expect(page.getByLabel("Administrator login password")).toHaveValue(
      "",
    );
    await page
      .getByRole("button", { name: "Lock workspace", exact: true })
      .click();
    await page.getByRole("button", { name: "Forgot owner password?" }).click();
    const recovery = page.getByRole("dialog", {
      name: "Recover owner account",
    });
    await recovery.getByLabel("Owner username").fill("owner");
    await recovery.getByLabel("Owner recovery code").fill(code);
    await recovery
      .getByLabel("New login password")
      .fill("replacement-owner-password");
    await recovery
      .getByLabel("Confirm new password")
      .fill("replacement-owner-password");
    await recovery
      .getByRole("button", { name: "Recover account", exact: true })
      .click();
    await expect(recovery).toHaveCount(0);
    await page.getByLabel("Username", { exact: true }).fill("owner");
    await page
      .getByLabel("Password", { exact: true })
      .fill("replacement-owner-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Store overview" }),
    ).toBeVisible();
    expect((await call("customers"))[0].name).toBe(
      "Preserved recovery customer",
    );
    expect(await call("recovery.status")).toMatchObject({ configured: false });
    await call("logout");
    await expect(
      call("account.recover", {
        username: "owner",
        code,
        password: "another-owner-password",
        confirm_password: "another-owner-password",
      }),
    ).rejects.toThrow(/Recovery details/);
  } finally {
    await app.close();
  }
});
