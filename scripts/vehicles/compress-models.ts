import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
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

async function ensureM4Source(source: string): Promise<void> {
  const path = join(source, m4Source.file);
  try {
    await access(path);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const response = await fetch(m4Source.url, { signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`BMW M4 source download returned HTTP ${response.status}.`);
  const asset = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(asset).digest("hex") !== m4Source.sha256) {
    throw new Error("BMW M4 source does not match the pinned SHA-256.");
  }
  await writeAtomic(path, asset);
}

export async function compressVehicleModels(projectRoot = root): Promise<void> {
  await ensureM4Source(join(projectRoot, "src/assets/vehicles2"));
  await compressModelDirectory(projectRoot, "vehicles2", "vehicles2-meshopt");
  await compressModelDirectory(projectRoot, "props/port", "props/port-meshopt");
}

async function compressModelDirectory(projectRoot: string, sourcePath: string, outputPath: string): Promise<void> {
  const source = join(projectRoot, "src/assets", sourcePath);
  const output = join(projectRoot, "src/assets", outputPath);
  const files = (await readdir(source, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith(".glb"))
    .map(entry => entry.name)
    .sort();
  await mkdir(output, { recursive: true });

  await MeshoptEncoder.ready;
  const io = new NodeIO()
    .setLogger(new Logger(Logger.Verbosity.WARN))
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.encoder": MeshoptEncoder });

  let originalBytes = 0;
  let compressedBytes = 0;
  for (const name of files) {
    const input = await readFile(join(source, name));
    const document = await io.readBinary(input);
    // The M4 livery has closely spaced exterior layers. Keep more
    // position precision so quantization does not merge them visually.
    const quantizePosition = name === m4Source.file ? 16 : 14;
    await document.transform(meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition }));
    const compressed = Buffer.from(await io.writeBinary(document));
    originalBytes += input.length;
    compressedBytes += compressed.length;

    const target = join(output, name);
    const previous = await readFile(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (previous?.equals(compressed)) continue;
    await writeAtomic(target, compressed);
  }
  const sourceNames = new Set(files);
  for (const entry of await readdir(output, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".glb") && !sourceNames.has(entry.name)) {
      await rm(join(output, entry.name), { force: true });
    }
  }
  console.log(`Meshopt: ${files.length} GLBs, ${(originalBytes / 1e6).toFixed(2)} MB → ${(compressedBytes / 1e6).toFixed(2)} MB`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await compressVehicleModels();
}
