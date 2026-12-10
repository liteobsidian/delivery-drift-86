import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compressVehicleModels } from "./vehicles/compress-models.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const temp = await mkdtemp(join(tmpdir(), "delivery-drift-meshopt-"));
const source = join(temp, "src/assets/vehicles2");
const port = join(temp, "src/assets/props/port");
const generated = join(temp, "src/assets/props/port-meshopt/container.glb");
const hash = async path => createHash("sha256").update(await readFile(path)).digest("hex");
try {
  await Promise.all([mkdir(source, { recursive: true }), mkdir(port, { recursive: true })]);
  // First build also exercises the pinned download on a fresh checkout.
  await compressVehicleModels(temp);
  const container = join(port, "container.glb");
  await copyFile(join(root, "src/assets/props/port/shipping-container.glb"), container);
  await compressVehicleModels(temp);
  const original = await hash(generated), written = (await stat(generated)).mtimeMs;
  await compressVehicleModels(temp);
  assert.equal((await stat(generated)).mtimeMs, written);
  assert.equal(await hash(generated), original);
  await writeFile(generated, "incomplete previous output");
  await compressVehicleModels(temp);
  assert.equal(await hash(generated), original);
  await copyFile(join(root, "src/assets/vehicles2/ae86.glb"), container);
  await compressVehicleModels(temp);
  assert.notEqual(await hash(generated), original);
  await rm(container);
  await compressVehicleModels(temp);
  await assert.rejects(() => stat(generated), { code: "ENOENT" });
  await writeFile(join(source, "m4-g82.glb"), "damaged cached upstream");
  await assert.rejects(compressVehicleModels(temp), /pinned SHA-256/);
  console.log("Warm reuse, changed source, corrupted output, removal and pinned upstream verified.");
} finally { await rm(temp, { recursive: true, force: true }); }
