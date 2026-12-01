import { createRequire } from "node:module";
import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

// Renderer libraries are bundled by Vite; retain their notices without shipping
// their second, unused copies from node_modules.
const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const bundled = [
  "lucide-react",
  "react",
  "react-dom",
  "recharts",
  "zod",
  "zustand",
];
const visited = new Set();
const notices = [];

function collect(name, parentDirectory, optional = false) {
  const require = createRequire(join(parentDirectory, "package.json"));
  const packageFile = require.resolve
    .paths(name)
    ?.map((directory) => join(directory, name, "package.json"))
    .find(existsSync);
  if (!packageFile) {
    if (optional) return;
    throw new Error(`Missing license metadata for ${name}`);
  }
  const directory = dirname(realpathSync(packageFile));
  if (visited.has(directory)) return;
  visited.add(directory);
  const pkg = JSON.parse(readFileSync(packageFile, "utf8"));
  const licenses = readdirSync(directory, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        /^(licen[sc]e|copying|notice)([.\-_]|$)/i.test(entry.name),
    )
    .map(
      (entry) =>
        `${entry.name}\n${readFileSync(join(directory, entry.name), "utf8")}`,
    );
  notices.push(
    `${pkg.name}@${pkg.version}\nLicense: ${typeof pkg.license === "string" ? pkg.license : JSON.stringify(pkg.license)}\n${licenses.join("\n\n")}`,
  );
  for (const dependency of Object.keys(pkg.dependencies ?? {})) {
    collect(
      dependency,
      directory,
      dependency in (pkg.optionalDependencies ?? {}),
    );
  }
  for (const dependency of Object.keys(pkg.optionalDependencies ?? {})) {
    collect(dependency, directory, true);
  }
}

for (const name of [...Object.keys(manifest.dependencies), ...bundled]) {
  collect(name, resolve("."));
}
writeFileSync(
  "assets/THIRD-PARTY-NOTICES.txt",
  `Third-party software notices\n\n${notices.sort().join("\n\n------------------------------------------------------------\n\n")}\n`,
);
console.log(
  `Preserved third-party notices for ${visited.size} bundled/runtime packages.`,
);
