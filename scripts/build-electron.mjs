import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
await import("./build-notices.mjs");
await build({
  entryPoints: ["electron/main.ts"],
  outfile: "dist-electron/main.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron", "better-sqlite3", "pdfkit", "bwip-js"],
});
await build({
  entryPoints: ["electron/preload.ts"],
  outfile: "dist-electron/preload.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
});
await copyFile("src/Images/LogoSaleem.png", "dist-electron/receipt-logo.png");
await copyFile("assets/icon.png", "dist-electron/app-icon.png");
