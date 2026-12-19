// Run after npm run build. A fresh, local browser profile is used for every run.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import { graphicsArgs } from "./verification-graphics.mjs";

const shots = process.env.MENU_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const server = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  const apple = process.env.SEASON_BROWSER === "webkit";
  browser = await (apple ? webkit : chromium).launch(apple ? {} : { args: graphicsArgs });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  page.setDefaultTimeout(25000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const shot = async (name, wait = 500) => {
    if (!shots) return;
    await page.waitForTimeout(wait);
    await page.screenshot({path:join(shots, name + ".jpg"), quality:94});
  };
  const button = name => page.getByRole("button", { name, exact: true });
  const tap = async label => button(label).tap();
  const phone = () => page.getByRole("button", { name: /^Телефон/ }).tap();
  async function fit(selector) {
    const overflow = await page.locator(selector).evaluate(node => {
      const bad = [];
      if (node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1) {
        bad.push([node.scrollWidth, node.scrollHeight, node.clientWidth, node.clientHeight]);
      }
      for (const b of node.querySelectorAll("button:enabled")) {
        const r = b.getBoundingClientRect();
        if (r.height && (r.left < -1 || r.right > innerWidth+1 || r.bottom > innerHeight+1 || r.top < -1)) bad.push(b.innerText);
      }
      return bad;
    });
    assert.deepEqual(overflow, [], selector + " overflow");
  }

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`);
  await button("Начать смену").waitFor();
  await page.locator(".courtyard-lit").waitFor();
  await shot("home", 1850);
  await tap("Фары во дворе");
  assert.equal(await button("Фары во дворе").getAttribute("aria-pressed"), "false");
  await tap("Фары во дворе");
  await page.locator(".shift-notice").tap();
  await button("Уже бегу, Сань").waitFor();
  await shot("inbox", 840);
  await page.emulateMedia({ reducedMotion:"reduce" });
  for (const [width, height] of [[1280,720],[667,375],[568,256],[480,270]]) {
    await page.setViewportSize({width,height});
    await fit(".phone-shell");
    await shot("inbox-"+width, 75);
  }
  await tap("Уже бегу, Сань");
  await page.locator(".phone-feed").getByText("Кофе твой на крыше.", {exact:false}).waitFor();
  await shot("sent-compact");
  await tap("К смене");
  assert.equal(await page.locator(".shift-notice").count(),0);
  await fit(".dispatch-home");
  await page.reload();
  await button("Телефон").waitFor();
  await phone();
  await page.locator(".phone-bubble.mine").waitFor();
  assert.equal(await page.locator(".phone-bubble.mine").innerText(), "Уже бегу, Сань");
  assert.equal(await page.locator(".phone-replies").count(), 0);
  await page.setViewportSize({width:844,height:390});
  await shot("sent");
  await tap("Встретиться");
  await tap("Пропустить сцену");
  await button("К заказу").waitFor();
  await shot("order");
  await tap("Сцены");
  await button("Открыть сцену").waitFor();
  await shot("scenes");
  await tap("Квитанции");
  await page.getByText("Сохранённых квитанций пока нет.").waitFor();
  await button("К заказам").waitFor();
  await shot("receipts");
  await tap("Архив");
  await page.getByText("В архиве пока нет записей.").waitFor();
  await tap("К карьере");
  await page.locator(".career-sheet").waitFor();
  await tap("К смене");
  await tap("Карьера");
  await page.locator(".season-cities button").nth(1).tap();
  assert.equal(await page.locator(".season-place h2").textContent(),"Сочи");
  assert.deepEqual(await page.locator(".career-sheet").evaluate(e=>e.getAnimations({subtree:true}).map(a=>a.animationName)),[]);
  await tap("К смене");
  await page.emulateMedia({reducedMotion:"no-preference"});
  await phone();
  await tap("К заказу");
  await button("На старт").waitFor();
  await shot("brief",850);
  await tap("Назад");
  assert.deepEqual(errors,[]);
  console.log("Menu and phone passed, including reply persistence, meeting, order, career, and reduced motion.");
} finally {
  await browser?.close();
  await server.close();
}
