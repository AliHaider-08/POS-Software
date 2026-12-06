import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync, readdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";

async function launch() {
  const root = mkdtempSync(join(tmpdir(), "pos-close-backup-"));
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (e): e is [string, string] => e[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: join(root, "store"),
    SALEEM_TEST_CLOSE_PROMPT: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs")],
    env,
  });
  const child = app.process();
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  const call = (action: string, payload?: unknown): Promise<any> =>
    page.evaluate(({ action, payload }) => window.store.call(action, payload), {
      action,
      payload,
    });
  await call("setup", {
    business_name: "Backup store",
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
  await app.evaluate(({ dialog }) => {
    const state: any = ((globalThis as any).closeBackupTest = {
      choice: 1,
      prompts: 0,
      errors: 0,
      folder: "",
      cancelFolder: false,
      forbidPicker: true,
    });
    dialog.showMessageBox = (async (...args: any[]) => {
      const options = args.at(-1);
      if (options.title === "Back up before closing") {
        state.prompts++;
        state.options = options;
        return { response: state.choice, checkboxChecked: false };
      }
      if (options.type === "error") state.errors++;
      return { response: 0, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
    dialog.showOpenDialog = (async () => {
      if (state.forbidPicker) throw new Error("Unexpected extra folder prompt");
      return {
        canceled: state.cancelFolder,
        filePaths: state.cancelFolder ? [] : [state.folder],
      };
    }) as typeof dialog.showOpenDialog;
  });
  const set = (values: Record<string, unknown>) =>
    app.evaluate((_, values) => {
      Object.assign((globalThis as any).closeBackupTest, values);
    }, values);
  const state = () => app.evaluate(() => (globalThis as any).closeBackupTest);
  const close = () =>
    app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].close();
    });
  const cleanup = async () => {
    if (child.exitCode === null) {
      await app
        .evaluate(({ BrowserWindow }) => {
          for (const w of BrowserWindow.getAllWindows()) w.destroy();
        })
        .catch(() => {});
      await app.close().catch(() => {});
    }
  };
  return { app, page, call, root, set, state, close, cleanup };
}

test("Back up now and backup on close run directly without extra folder prompts", async () => {
  test.setTimeout(120000);
  const t = await launch();
  try {
    await t.call("customer.save", { name: "Latest saved customer" });
    await t.close();
    await expect.poll(async () => (await t.state()).prompts).toBe(1);
    expect((await t.state()).options.buttons).toEqual([
      "Back up & close",
      "Cancel",
      "Close without backup",
    ]);
    expect((await t.call("status")).initialized).toBe(true);
    await t.page.reload();
    await t.page
      .getByRole("button", { name: "Backup & Restore", exact: true })
      .click();
    await t.page
      .getByRole("button", { name: "Back up now", exact: true })
      .click();
    await expect(t.page.locator(".toast")).toContainText(
      "Backup created and verified",
    );
    const directory = join(t.root, "store", "backups");
    expect((await t.call("backup.status")).directory).toBe(directory);
    expect((await t.state()).prompts).toBe(1);
    await t.call("customer.save", { name: "Saved after manual backup" });
    await t.set({ choice: 0 });
    const exited = t.app.waitForEvent("close");
    await t.close();
    await exited;
    const copies = readdirSync(directory).filter((n) => n.endsWith(".db"));
    expect(copies).toHaveLength(2);
    const db = new Database(join(directory, copies.sort().at(-1)!), {
      readonly: true,
    });
    try {
      expect(db.pragma("integrity_check", { simple: true })).toBe("ok");
      expect(db.prepare("SELECT name FROM customers").all()).toEqual([
        { name: "Latest saved customer" },
        { name: "Saved after manual backup" },
      ]);
    } finally {
      db.close();
    }
  } finally {
    await t.cleanup();
  }
});

test("first backup on close uses the local folder without any folder picker", async () => {
  const t = await launch();
  try {
    await t.call("customer.save", { name: "First close backup" });
    await t.set({ choice: 0 });
    const exited = t.app.waitForEvent("close");
    await t.close();
    await exited;
    const directory = join(t.root, "store", "backups");
    const copies = readdirSync(directory).filter((n) => n.endsWith(".db"));
    expect(copies).toHaveLength(1);
    const db = new Database(join(directory, copies[0]), { readonly: true });
    try {
      expect(db.pragma("integrity_check", { simple: true })).toBe("ok");
      expect(db.prepare("SELECT name FROM customers").all()).toEqual([
        { name: "First close backup" },
      ]);
    } finally {
      db.close();
    }
  } finally {
    await t.cleanup();
  }
});

test("quit while signed out still asks; an unavailable configured drive keeps the app open; skip closes explicitly", async () => {
  test.setTimeout(120000);
  const t = await launch();
  try {
    const directory = join(t.root, "backup-drive");
    mkdirSync(directory);
    await t.set({ folder: directory, forbidPicker: false });
    await t.call("backup.choose");
    await t.set({ forbidPicker: true });
    renameSync(directory, directory + "-disconnected");
    await t.call("logout");
    await t.set({ choice: 0 });
    await t.app.evaluate(({ app }) => {
      app.quit();
    });
    await expect.poll(async () => (await t.state()).errors).toBe(1);
    expect((await t.call("status")).initialized).toBe(true);
    await t.set({ choice: 2 });
    const exited = t.app.waitForEvent("close");
    await t.close();
    await exited;
  } finally {
    await t.cleanup();
  }
});
