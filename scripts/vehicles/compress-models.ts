import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Logger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const root = fileURLToPath(new URL("../../", import.meta.url));

const m4Source = {
  file: "m4-g82.glb",
  url: "https://raw.githubusercontent.com/coopercodes/bmwGLB/09d92c7cecafb5a4b56122ba2fb24245c122f56e/bmw_m4_competition_m_package.glb",
  sha256: "913ac951ba2645777c91393b86aed2def2433a807e57e626b203908aa474b8fb",
};

async function writeAtomic(target: string, bytes: Buffer): Promise<void> {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, bytes);
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

function digest(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function optionalFile(path: string): Promise<Buffer | undefined> {
  try { return await readFile(path); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function ensureM4Source(source: string): Promise<void> {
  const path = join(source, m4Source.file);
  const cached = await optionalFile(path);
  if (cached) {
    if (digest(cached) !== m4Source.sha256) throw new Error("Cached BMW M4 source does not match the pinned SHA-256.");
    return;
  }

  const response = await fetch(m4Source.url, { signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`BMW M4 source download returned HTTP ${response.status}.`);
  const asset = Buffer.from(await response.arrayBuffer());
  if (digest(asset) !== m4Source.sha256) {
    throw new Error("BMW M4 source does not match the pinned SHA-256.");
  }
  await writeAtomic(path, asset);
}

export async function compressVehicleModels(projectRoot = root): Promise<void> {
  await ensureM4Source(join(projectRoot, "src/assets/vehicles2"));
  const recipe = digest(Buffer.concat(await Promise.all([
    readFile(join(root, "scripts/vehicles/compress-models.ts")), readFile(join(root, "package-lock.json")),
  ])));
  await compressModelDirectory(projectRoot, "vehicles2", "vehicles2-meshopt", recipe);
  await compressModelDirectory(projectRoot, "props/port", "props/port-meshopt", recipe);
}

interface CachedModel { input: string; output: string }

async function compressModelDirectory(projectRoot: string, sourcePath: string, outputPath: string, recipe: string): Promise<void> {
  const source = join(projectRoot, "src/assets", sourcePath);
  const output = join(projectRoot, "src/assets", outputPath);
  const files = (await readdir(source, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith(".glb"))
    .map(entry => entry.name)
    .sort();
  await mkdir(output, { recursive: true });
  const cachePath = join(output, ".meshopt-cache.json");
  const cacheBytes = await optionalFile(cachePath);
  let prior: Record<string, CachedModel> = {};
  if (cacheBytes) {
    try {
      const saved = JSON.parse(cacheBytes.toString("utf8"));
      if (saved?.recipe === recipe && saved.models && typeof saved.models === "object") prior = saved.models;
    } catch { /* An incomplete cache is rebuilt from the sources. */ }
  }
  const models: Record<string, CachedModel> = {};

  await MeshoptEncoder.ready;
  const io = new NodeIO()
    .setLogger(new Logger(Logger.Verbosity.WARN))
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.encoder": MeshoptEncoder });

  let originalBytes = 0;
  let compressedBytes = 0;
  let rebuilt = 0;
  for (const name of files) {
    const input = await readFile(join(source, name));
    const target = join(output, name);
    const previous = await optionalFile(target);
    const inputHash = digest(input);
    originalBytes += input.length;
    if (previous && prior[name]?.input === inputHash && prior[name].output === digest(previous)) {
      models[name] = prior[name];
      compressedBytes += previous.length;
      continue;
    }
    const document = await io.readBinary(input);
    // The M4 livery has closely spaced exterior layers. Keep more
    // position precision so quantization does not merge them visually.
    const quantizePosition = name === m4Source.file ? 16 : 14;
    await document.transform(meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition }));
    const compressed = Buffer.from(await io.writeBinary(document));
    compressedBytes += compressed.length;
    rebuilt++;
    models[name] = { input: inputHash, output: digest(compressed) };
    if (!previous?.equals(compressed)) await writeAtomic(target, compressed);
  }
  const sourceNames = new Set(files);
  for (const entry of await readdir(output, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".glb") && !sourceNames.has(entry.name)) {
      await rm(join(output, entry.name), { force: true });
    }
  }
  const manifest = Buffer.from(JSON.stringify({ recipe, models }));
  if (!cacheBytes?.equals(manifest)) await writeAtomic(cachePath, manifest);
  console.log(`Meshopt: ${files.length} GLBs (${rebuilt} rebuilt), ${(originalBytes / 1e6).toFixed(2)} MB → ${(compressedBytes / 1e6).toFixed(2)} MB`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await compressVehicleModels();
}
