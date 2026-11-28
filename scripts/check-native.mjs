import { spawnSync } from "node:child_process";
import electron from "electron";
const result = spawnSync(
  electron,
  [
    "-e",
    "const Database=require('better-sqlite3');const db=new Database(':memory:');console.log('SQLite runtime verified:',db.prepare('select sqlite_version() as version').get().version);db.close();",
  ],
  { stdio: "inherit", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
);
process.exit(result.status ?? 1);
