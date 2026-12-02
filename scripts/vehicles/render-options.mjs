// Render gallery cards from the exact game models and materials. Optional car IDs limit the batch.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = new URL("../../src/assets/vehicle-previews/", import.meta.url);
const server = await createServer({ root, server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  const studio = `http://127.0.0.1:${server.httpServer.address().port}/option-studio`;
  await page.route(studio, route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto(studio);
  await page.exposeFunction("writePreview", async (name, image) => {
    if (!/^[\w-]+\.webp$/.test(name)) throw new Error(`Invalid gallery filename ${name}`);
    await writeFile(new URL(name, output), Buffer.from(image, "base64"));
    console.log(name);
  });
  await page.evaluate(async selection => {
    const { renderOptions } = await import("/scripts/vehicles/preview-stage.ts");
    for await (const card of renderOptions(selection)) await window.writePreview(...card);
  }, process.argv.slice(2));
} finally {
  await browser?.close();
  await server.close();
}
