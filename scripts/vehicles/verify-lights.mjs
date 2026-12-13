import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";

const output = "verification-shots/optics";
const server = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/optics`;
  await page.route(url, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto(url);
  const results = await page.evaluate(async () => {
    const THREE = await import("/node_modules/three/build/three.module.js");
    const { loadGameAssets, loadHeroModel } = await import("/src/game/assets.ts");
    const { buildHeroMesh } = await import("/src/game/car.ts");
    const { CARS } = await import("/src/game/config.ts");
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x243241);
    const key = new THREE.DirectionalLight(0xfff0de, 1.65);
    scene.add(new THREE.HemisphereLight(0xdef2ff, 0x98aabc, 1.33), key);
    const sheet = document.createElement("canvas");
    const ctx = sheet.getContext("2d");
    sheet.width = 920;
    sheet.height = 9 * 190;
    const sheets = [],
      checks = [];
    let row = 0;
    function inspect(id, mesh) {
      scene.add(mesh);
      mesh.updateMatrixWorld(true);
      const glow = mesh.getObjectByName("lens-glow");
      if (!glow) throw Error("Missing optics on " + id);
      const delta = [];
      if (row === 0) {
        ctx.fillStyle = "#101922";
        ctx.fillRect(0, 0, sheet.width, sheet.height);
      }
      for (const [i, dir] of [
        [0, -1],
        [1, 1],
        [2, 0],
      ]) {
        const w = i === 2 ? 440 : 240;
        const camera = new THREE.OrthographicCamera(-w / 200, w / 200, 1.9, 0, 0.1, 20);
        camera.position.set(dir ? 0 : 8, 0, dir * 8);
        camera.lookAt(0, 0, 0);
        key.position.set(5, 6, dir * 5);
        renderer.setSize(w, 190);
        renderer.render(scene, camera);
        ctx.drawImage(renderer.domElement, i * 240, row * 190);
        if (i < 2) {
          // Compare with the same model at night. In the studio the white paint
          // and red tail lenses can already be clipped by the key light.
          key.visible = false;
          renderer.render(scene, camera);
          const gl = renderer.getContext();
          const lit = new Uint8Array(w * 190 * 4);
          gl.readPixels(0, 0, w, 190, gl.RGBA, gl.UNSIGNED_BYTE, lit);
          glow.visible = false;
          renderer.render(scene, camera);
          const base = new Uint8Array(lit.length);
          gl.readPixels(0, 0, w, 190, gl.RGBA, gl.UNSIGNED_BYTE, base);
          glow.visible = true;
          key.visible = true;
          for (const side of [-1, 1]) {
            let pixels = 0;
            for (let y = 24; y < 155; y++)
              for (let x = 0; x < w; x++) {
                if (side * (x - w / 2) < 20) continue;
                const a = 4 * (y * w + x),
                  b = a;
                const channel = i === 0 ? 1 : 0;
                if (lit[a + channel] - base[b + channel] > 35 && lit[a + channel] > 178) pixels++;
              }
            delta.push(pixels);
          }
        }
        if (i === 0) {
          ctx.fillStyle = "white";
          ctx.font = "14px monospace";
          ctx.fillText(id, 4, row * 190 + 16);
        }
      }
      if (++row === 9) {
        sheets.push(sheet.toDataURL());
        row = 0;
      }
      checks.push({ id, delta });
      scene.remove(mesh);
    }
    for (const spec of CARS) inspect(spec.glb, buildHeroMesh(spec, await loadHeroModel(spec.glb)));
    const assets = await loadGameAssets();
    for (const [index, model] of [...assets.traffic, assets.police].entries())
      inspect(["sedan", "compact", "suv", "taxi", "police"][index], model.root);
    if (row) sheets.push(sheet.toDataURL());
    return { sheets, checks };
  });
  for (const [i, data] of results.sheets.entries())
    await writeFile(`${output}/fleet-${i}.png`, Buffer.from(data.split(",")[1], "base64"));
  console.table(
    results.checks.map(({ id, delta: [frontL, frontR, rearL, rearR] }) => ({ id, frontL, frontR, rearL, rearR })),
  );
  assert.equal(results.checks.length, 18);
  for (const { id, delta } of results.checks)
    assert(
      delta.every((n) => n >= 4),
      id + " has a dark lens",
    );
} finally {
  await browser?.close();
  await server.close();
}
