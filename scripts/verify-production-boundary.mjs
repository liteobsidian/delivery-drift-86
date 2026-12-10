import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const forbiddenName = /staging-(?:tools|profile|version)|settings-extension|\.map$/i;
const markers = [
  "delivery-drift-staging-profile-tools",
  "staging-profile-tools",
  "staging-profile-form",
  "Админ-панель",
  "Управление тестовым профилем",
  "Сохранить и перезапустить",
  "sourceMappingURL=",
].flatMap(marker => [
  Buffer.from(marker),
  Buffer.from(marker.replace(/[^\x00-\x7f]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)),
]);

export async function assertProductionBoundary(root, { allowLegacyMarker = false } = {}) {
  const forbidden = allowLegacyMarker ? markers : [...markers, Buffer.from("delivery-drift-staging")];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name);
      const name = relative(root, file);
      if (forbiddenName.test(name)) throw new Error(`Production boundary rejected file: ${name}`);
      if (entry.isDirectory()) {
        await visit(file);
      } else {
        if (!entry.isFile()) throw new Error(`Expected a regular production file: ${name}`);
        const contents = await readFile(file);
        if (forbidden.some(marker => contents.includes(marker))) {
          throw new Error(`Production boundary detected staging code or a source map in ${name}`);
        }
      }
    }
  }
  await visit(root);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , root, option, extra] = process.argv;
  if (!root || extra || option && option !== "--allow-legacy-marker") {
    throw new Error("Usage: node scripts/verify-production-boundary.mjs <dist> [--allow-legacy-marker]");
  }
  await assertProductionBoundary(resolve(root), { allowLegacyMarker: !!option });
  console.log("Production boundary verified.");
}
