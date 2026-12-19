// Exercise the compressed rigs through the same Car, paint and light code as a race.
// Example: node scripts/vehicles/verify-damage.mjs --looks ae86 supra r34
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

const args = process.argv.slice(2);
const output = process.env.SHOT_DIR ?? "verification-shots/damage";
const server = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage();
  const url = "http://127.0.0.1:" + server.httpServer.address().port + "/rig-check";
  await page.route(url, route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (!r.ok()) errors.push(r.url() + " " + r.status()); });
  await page.goto(url);
  await page.exposeFunction("saveSheet", (name, image) => {
    assert.match(name, /^[\w-]+$/);
    return writeFile(output + "/" + name + ".webp", Buffer.from(image.split(",")[1], "base64"));
  });
  const rows = await page.evaluate(async ({ selection, looks, close }) => {
    const T = await import("/node_modules/three/build/three.module.js");
    const { loadHeroModel } = await import("/src/game/assets.ts");
    const { Car, getCarGlowTexture } = await import("/src/game/car.ts");
    const { VEHICLE_CATALOG, FACTORY_LOOK } = await import("/src/game/vehicle-customization.ts");
    const { lampMounts } = await import("/src/game/vehicle/optics.ts");
    const { CARS } = await import("/src/game/config.ts");
    const { studioProbe } = await import("/src/game/lighting.ts");
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    const w = 576, h = 324;
    renderer.setSize(w, h);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    const probe = studioProbe(renderer);
    const scene = new T.Scene();
    scene.background = new T.Color(0x263344);
    scene.fog = new T.Fog(0x263344, 10, 25);
    scene.add(new T.HemisphereLight(0xcbe3ff, 0x9b8583, 1.6));
    for (const [color, intensity, x, y, z] of [
      [0xffe6ca, 2.45, -5, 6, -4], [0xbbd8ff, 2.2, 4, 3, 6], [0xffffff, 1.1, 0, 6, 1],
    ]) {
      const light = new T.DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      scene.add(light);
    }
    const floor = new T.Mesh(new T.PlaneGeometry(90, 90), new T.MeshStandardMaterial({ color: 0x40495a }));
    floor.position.y = -0.02;
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const shadow = new T.Mesh(new T.PlaneGeometry(3.9, 6.7), new T.MeshBasicMaterial({
      map: getCarGlowTexture(), transparent: true, depthWrite: false, color: 0, opacity: 1.15,
    }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(shadow);
    const camera = new T.PerspectiveCamera(24, w / h, .05, 80);
    const canvas = document.createElement("canvas");
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    function shoot(i, x, y, z) {
      camera.position.set(x, y, z);
      camera.lookAt(0, .66, 0);
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, i % 2 * w, (i >> 1) * h);
    }
    const detail = canvas.cloneNode();
    const zoom = detail.getContext("2d");
    const results = [];
    for (const spec of CARS) {
      const id = spec.glb;
      if (selection.length && !selection.includes(id)) continue;
      const model = await loadHeroModel(id);
      if (!model) throw Error("Failed to load " + id);
      const car = new Car(spec);
      car.setHeroModel(model);
      car.group.position.set(0, 0, 0);
      car.reflect(probe.texture);
      scene.add(car.group);
      const mounts = () => lampMounts(car.group.getObjectByName("lens-glow"));
      const reset = () => { car.repair(); car.reflect(probe.texture); };
      const broken = () => mounts().map(lamp => Number(lamp.broken)).join("");
      const save = key => window.saveSheet(key, canvas.toDataURL("image/webp", .94));
      const inspect = i => {
        if (!close) return;
        const end = i % 2 ? 1 : -1;
        const at = mounts()[end < 0 ? 0 : 3].position;
        camera.position.set(at.x + end * .64, at.y + .32, at.z + end * 1.48);
        camera.lookAt(at.x, at.y, at.z);
        renderer.render(scene, camera);
        zoom.drawImage(renderer.domElement, i % 2 * w, (i >> 1) * h);
      };
      inspect(0);
      inspect(1);
      shoot(0, -4.7, 1.85, -5.7);
      shoot(1, 4.7, 1.95, 5.7);
      const before = mounts()[0].position.clone();
      car.damageCar(6, -.6, -2.1);
      const travel = Math.round(mounts()[0].position.distanceTo(before) * 1000);
      const tap = broken();
      car.damageCar(20, -.6, -2.1);
      shoot(2, -4.7, 1.85, -5.7);
      inspect(2);
      const front = broken();
      reset();
      car.damageCar(23, .6, 2.1);
      shoot(3, 4.7, 1.95, 5.7);
      inspect(3);
      const rear = broken();
      reset();
      await save(id);
      if (close) await window.saveSheet(id + "-lenses", detail.toDataURL("image/webp", .96));
      const catalog = VEHICLE_CATALOG[id];
      if (looks && catalog) {
        const paint = catalog.paints.at(-1), wrap = catalog.wraps[0], rims = catalog.rims.at(-1);
        car.setVehicleLook({ ...FACTORY_LOOK, paint: paint.id, rims: rims.id });
        const wait = async () => {
          const requests = [];
          // TextureLoader owns detached images. Image.decode shares its URL cache.
          for (const url of [catalog.paintMask, wrap?.url]) if (url) {
            const img = new Image();
            img.src = url;
            requests.push(img.decode());
          }
          await Promise.all(requests);
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        };
        await wait();
        shoot(0, -6.9, 1.15, -.4);
        shoot(1, 5.2, 3.9, 3.65);
        car.setVehicleLook({ ...FACTORY_LOOK, wrap: wrap?.id ?? "none", rims: catalog.rims[0].id });
        await wait();
        shoot(2, 6.9, 1.15, .4);
        shoot(3, -5.2, 3.9, -3.65);
        await save(id + "-looks");
      }
      results.push({ id, travel, tap, front, rear, repaired: broken() });
      scene.remove(car.group);
      car.dispose();
    }
    probe.dispose();
    renderer.dispose();
    return results;
  }, { selection: args.filter(a => !a.startsWith("--")), looks: args.includes("--looks"), close: args.includes("--close") });
  console.table(rows);
  assert.deepEqual(errors, []);
  assert.equal(rows.length, args.filter(a => !a.startsWith("--")).length || 13);
  for (const { id, travel, tap, front, rear, repaired } of rows) {
    assert(travel > 22 && travel < 145, id + " lamp did not move with its panel");
    assert.deepEqual([tap, front, rear, repaired], ["0000", "1000", "0001", "0000"], id);
  }
} finally {
  await browser?.close();
  await server.close();
}
