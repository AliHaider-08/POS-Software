import { build } from "esbuild";
import { mkdir, unlink } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import electron from "electron";

const outfile = new URL(
  "../.test-data/mobile-services.test.cjs",
  import.meta.url,
);
await mkdir(new URL("../.test-data/", import.meta.url), { recursive: true });
await build({
  entryPoints: ["tests/mobile-services.test.ts"],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["better-sqlite3", "pdfkit", "bwip-js"],
});
try {
  const result = spawnSync(electron, [...process.argv.slice(2), fileURLToPath(outfile)], {
    stdio: "inherit",
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await unlink(outfile);
}
