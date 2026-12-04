// Render gallery cards from the exact game models and materials. Optional car IDs limit the batch.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = new URL("../../src/assets/vehicle-previews/", import.meta.url);
const rosterOutput = new URL("../../src/assets/ui/roster/", import.meta.url);
const args = process.argv.slice(2);
const rosterOnly = args.includes("--roster-only");
const roster = rosterOnly || args.includes("--roster");
const server = await createServer({ root, server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await mkdir(output, { recursive: true });
  if (roster) await mkdir(rosterOutput, { recursive: true });
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  const studio = `http://127.0.0.1:${server.httpServer.address().port}/option-studio`;
  await page.route(studio, route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto(studio);
  await page.exposeFunction("writePreview", async (name, image) => {
    if (!/^(?:roster\/)?[\w-]+\.webp$/.test(name)) throw new Error(`Invalid gallery filename ${name}`);
    const destination = name.startsWith("roster/") ? new URL(name.slice(7), rosterOutput) : new URL(name, output);
    await writeFile(destination, Buffer.from(image, "base64"));
    console.log(name);
  });
  await page.evaluate(async ({ selection, roster, rosterOnly }) => {
    const { renderOptions } = await import("/scripts/vehicles/preview-stage.ts");
    for await (const card of renderOptions(selection, { roster, rosterOnly })) await window.writePreview(...card);
  }, { selection: args.filter(arg => arg !== "--roster" && arg !== "--roster-only"), roster, rosterOnly });
} finally {
  await browser?.close();
  await server.close();
}
