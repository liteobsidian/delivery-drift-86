import courtyardMobile from "../../assets/ui/courtyard-mobile.webp";
import courtyardDesktop from "../../assets/ui/courtyard-dispatch.webp";
import krasnodarDay from "../../assets/ui/career-krasnodar.webp";
import sochiDay from "../../assets/ui/career-sochi.webp";
import kazanDay from "../../assets/ui/career-kazan.webp";
import petersburgDay from "../../assets/ui/career-spb.webp";
import yokohamaDay from "../../assets/ui/career-yokohama.webp";
import tokyoDay from "../../assets/ui/career-tokyo.webp";
import type { Chapter, Mood, SceneId, Speaker } from "./types";

const casts = import.meta.glob<string>("../../assets/story/cast/*.webp", { query: "?url", import: "default", eager: true });
const backgrounds = import.meta.glob<string>("../../assets/story/backgrounds/*.webp", { query: "?url", import: "default", eager: true });
const cutaways = import.meta.glob<string>([
  "../../assets/story/{strap,phone,schedule,signature,tire,flag}{,-motion}.webp",
  "../../assets/story/{decision-photo,decision-envelope,petersburg-office}.webp",
], { query: "?url", import: "default", eager: true });

const castNames: Record<Speaker, string> = {
  "Лёха": "lyokha", "Саня": "sanya", "Соня": "sonya", "Лысый": "lysy", "Костян": "kostyan",
  "Алёна": "alyona", "Андрюха": "andryukha", "Никитос": "nikitos", "Ржавый": "rzhavy",
  "Дэнчик": "denchik", "Славик": "slavik", "Мика Сато": "mika", "Кэн": "ken",
};
const locations: Record<Chapter, { name: string; day: string }> = {
  K: { name: "krasnodar", day: krasnodarDay }, S: { name: "sochi", day: sochiDay },
  Q: { name: "kazan", day: kazanDay }, P: { name: "petersburg", day: petersburgDay },
  Y: { name: "yokohama", day: yokohamaDay }, T: { name: "tokyo", day: tokyoDay },
};
const gestureScenes: Partial<Record<SceneId, string>> = { "K-A": "strap", "S-C": "phone", "Q-C": "schedule", "P-D": "signature", "Y-A": "tire", "T-D": "flag" };

export function expression(speaker: Speaker, mood: Mood, sceneId?: SceneId): string | undefined {
  const name = speaker === "Лёха" && sceneId === "K-C" ? "lyokha-loading" : castNames[speaker];
  return casts[`../../assets/story/cast/${name}-${mood}.webp`];
}

export function portrait(speaker: Speaker): string | undefined { return expression(speaker, "neutral"); }

export function location(id: SceneId): { url: string; fallback: string } {
  const city = locations[id[0] as Chapter];
  let special: string | undefined;
  if (id === "K-C") special = backgrounds["../../assets/story/backgrounds/krasnodar-loading.webp"];
  else if (id === "P-D") special = cutaways["../../assets/story/petersburg-office.webp"];
  else if (id.endsWith("-B") || id.endsWith("-D")) special = backgrounds[`../../assets/story/backgrounds/${city.name}-night.webp`];
  return { url: special ?? city.day, fallback: city.day };
}

export function gesture(id: SceneId) {
  const name = gestureScenes[id];
  return name ? {
    still: cutaways[`../../assets/story/${name}.webp`],
    motion: cutaways[`../../assets/story/${name}-motion.webp`],
  } : undefined;
}

export function photoDecision(include: boolean) {
  return cutaways[include ? "../../assets/story/decision-photo.webp" : "../../assets/story/decision-envelope.webp"];
}

export function homeArt(chapter: Chapter) { return locations[chapter].day; }

// The home, career and start card must reuse the same request on phones.
export function courtyardArt() {
  return matchMedia("(max-width: 1050px)").matches ? courtyardMobile : courtyardDesktop;
}
