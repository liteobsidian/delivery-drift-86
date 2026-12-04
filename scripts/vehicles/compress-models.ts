import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Logger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const root = fileURLToPath(new URL("../../", import.meta.url));

export async function compressVehicleModels(projectRoot = root): Promise<void> {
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
    await document.transform(meshopt({ encoder: MeshoptEncoder, level: "high" }));
    const compressed = Buffer.from(await io.writeBinary(document));
    originalBytes += input.length;
    compressedBytes += compressed.length;

    const target = join(output, name);
    const previous = await readFile(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (previous?.equals(compressed)) continue;
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, compressed);
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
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
