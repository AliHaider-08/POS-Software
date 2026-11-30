import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { extractFile } from "@electron/asar";
const archive = resolve("release/win-unpacked/resources/app.asar");
const localPackage = JSON.parse(readFileSync("package.json", "utf8"));
const packagedPackage = JSON.parse(
  extractFile(archive, "package.json").toString(),
);
assert.equal(
  packagedPackage.version,
  localPackage.version,
  "Packaged app version is stale. Run npm run dist.",
);
for (const filename of [
  "dist-electron/main.cjs",
  "dist-electron/preload.cjs",
]) {
  assert.ok(
    extractFile(archive, filename).equals(readFileSync(filename)),
    `${filename} is stale inside the packaged app. Run npm run dist.`,
  );
}
console.log(
  `Packaged app ${packagedPackage.version} matches the current Electron bundles, including database migrations.`,
);
mkdirSync(".test-data", { recursive: true });
const code = `
const assert=require('node:assert/strict');
const req=require('node:module').createRequire(require('node:path').resolve('release/win-unpacked/resources/app.asar/package.json'));
const Database=req('better-sqlite3');const db=new Database(':memory:');db.exec('create table smoke(id integer primary key, value text)');db.prepare('insert into smoke(value) values(?)').run('offline');assert.equal(db.prepare('select value from smoke').get().value,'offline');db.close();
const PDFDocument=req('pdfkit');const stream=require('node:fs').createWriteStream('.test-data/packaged-report.pdf');const doc=new PDFDocument();doc.pipe(stream);doc.text('Saleem Super Store - offline packaged PDF verification');doc.end();
stream.on('error',error=>{console.error(error);process.exitCode=1;});
stream.on('finish',async()=>{try{const buffer=await req('bwip-js/node').toBuffer({bcid:'code128',text:'SSS-TEST',scale:2,height:10});assert.equal(buffer.subarray(1,4).toString(),'PNG');console.log('Packaged SQLite, prepared statements, PDF fonts and barcode generation passed.');}catch(error){console.error(error);process.exitCode=1;}});
`;
const result = spawnSync(
  resolve("release/win-unpacked/Saleem Super Store.exe"),
  ["-e", code],
  { stdio: "inherit", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
);
process.exit(result.status ?? 1);
