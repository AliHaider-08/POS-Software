import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, normalize, resolve } from "node:path";
import { extractFile, listPackage, statFile } from "@electron/asar";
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
function builtFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filename = join(directory, entry.name);
    return entry.isDirectory() ? builtFiles(filename) : [filename];
  });
}
for (const filename of [
  "dist-electron/main.cjs",
  "dist-electron/preload.cjs",
  "dist-electron/app-icon.png",
  "dist-electron/receipt-logo.png",
  "assets/icon.ico",
  "assets/icon.png",
  "assets/THIRD-PARTY-NOTICES.txt",
  ...builtFiles("dist"),
]) {
  assert.ok(
    extractFile(archive, normalize(filename)).equals(readFileSync(filename)),
    `${filename} is stale inside the packaged app. Run npm run dist.`,
  );
}
const packagedFiles = listPackage(archive)
  .map((filename) => filename.replaceAll("\\", "/").replace(/^\/+/, ""))
  .filter((filename) => !statFile(archive, normalize(filename)).files);
for (const filename of packagedFiles) {
  assert.ok(
    !/\.(db|sqlite|sqlite3|db-wal|db-shm|posbak|db\.partial|posbak\.partial|pfx|p12|key)$/i.test(filename),
    `Business data or signing keys must not ship: ${filename}`,
  );
  assert.ok(
    !/(^|\/)(tests?|__tests__|fixtures|examples?|coverage|docs|\.test-data|test-results)(\/|$)|\.map$/.test(
      filename,
    ),
    `Unneeded development file was packaged: ${filename}`,
  );
  assert.ok(
    !/^node_modules\/(lucide-react|react|react-dom|recharts|zod|zustand)\//.test(
      filename,
    ),
    `Already-bundled library was duplicated: ${filename}`,
  );
  assert.ok(
    !/^node_modules\/better-sqlite3\/(deps|src|build)\//.test(filename),
    `SQLite build sources were packaged: ${filename}`,
  );
}
const nativeFiles = packagedFiles.filter((filename) =>
  filename.endsWith(".node"),
);
assert.deepEqual(nativeFiles, [
  `node_modules/better-sqlite3/prebuilds/win32-${process.arch}.node`,
]);
assert.equal(
  statFile(archive, normalize(nativeFiles[0])).unpacked,
  true,
  "SQLite must remain outside ASAR for native loading.",
);
const locales = readdirSync(resolve("release/win-unpacked/locales"));
assert.ok(locales.includes("en-US.pak"));
assert.ok(
  locales.every((name) => ["en-US.pak", "en-GB.pak"].includes(name)),
  "Unused Electron language packs were packaged.",
);
assert.ok(
  statSync(archive).size < 20 * 1024 * 1024,
  "Application archive exceeded the 20 MiB packaging budget.",
);
console.log(
  "Package content checks passed: no test files, source maps, duplicate renderer libraries, or other-platform SQLite binaries.",
);
console.log(
  `Packaged app ${packagedPackage.version} matches the current Electron bundles and application icons.`,
);
mkdirSync(".test-data", { recursive: true });
const code = `
const assert=require('node:assert/strict');
const req=require('node:module').createRequire(require('node:path').resolve('release/win-unpacked/resources/app.asar/package.json'));
const Database=req('better-sqlite3');const db=new Database(':memory:');db.exec('create table smoke(id integer primary key, value text)');db.prepare('insert into smoke(value) values(?)').run('offline');assert.equal(db.prepare('select value from smoke').get().value,'offline');db.close();
const PDFDocument=req('pdfkit');const stream=require('node:fs').createWriteStream('.test-data/packaged-report.pdf');const doc=new PDFDocument();doc.pipe(stream);doc.font('Helvetica-Bold').text('Saleem Super Store - offline packaged PDF verification');
const customFont=require('node:path').join(process.env.WINDIR || 'C:/Windows','Fonts','arial.ttf');assert.ok(require('node:fs').existsSync(customFont),'Arial font required for fontkit verification');doc.font(customFont).text('Embedded TrueType font verification');doc.end();
stream.on('error',error=>{console.error(error);process.exitCode=1;});
stream.on('finish',async()=>{try{const buffer=await req('bwip-js/node').toBuffer({bcid:'code128',text:'SSS-TEST',scale:2,height:10,includetext:true});assert.equal(buffer.subarray(1,4).toString(),'PNG');console.log('Packaged SQLite, prepared statements, PDF standard/embedded fonts and barcode generation passed.');}catch(error){console.error(error);process.exitCode=1;}});
`;
const result = spawnSync(
  resolve(`release/win-unpacked/${localPackage.build.productName}.exe`),
  ["-e", code],
  { stdio: "inherit", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
);
process.exit(result.status ?? 1);
