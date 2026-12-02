import { expect, it } from "vitest";
import { RaceNotices } from "./race-notices";

it("shows one notice and lets urgent events overtake pending rewards", () => {
  const notices = new RaceNotices();
  notices.show("Бонус");
  notices.show("Чистый занос");
  notices.show("Чистый занос");
  notices.show("Машина тонет", true);
  expect(notices.current).toEqual({ text: "Машина тонет", urgent: true });
  notices.update(2.4);
  expect(notices.current?.text).toBe("Чистый занос");
  notices.update(2.4);
  expect(notices.current).toBeUndefined();
  notices.show("Доставка");
  notices.reset();
  expect(notices.current).toBeUndefined();
});

it("replaces an obsolete route notice without hiding an urgent warning", () => {
  const notices = new RaceNotices();
  notices.show("Вторые ворота", false, "checkpoint");
  notices.show("Третьи ворота", false, "checkpoint");
  expect(notices.current?.text).toBe("Третьи ворота");
  notices.show("Столкновение", true);
  notices.show("Четвёртые ворота", false, "checkpoint");
  notices.show("Финиш", false, "checkpoint");
  expect(notices.current?.text).toBe("Столкновение");
  notices.update(2.4);
  expect(notices.current?.text).toBe("Финиш");
});
