import { assertPublishedContent } from "../src/game/missions/content/validate";

export default function seasonContent() {
  let season = false;
  return {
    name: "season-content",
    apply: "build",
    configResolved(config) { season = config.env.VITE_GAME_RELEASE === "season"; },
    buildStart: () => assertPublishedContent(),
    transformIndexHtml(html) {
      if (!season) return html;
      return html.replace("<title>Delivery Drift 86</title>", "<title>Delivery Drift</title>")
        .replace("<em> 86</em>", "").replace(/<link rel="icon" [^\n]*\/>/, '<link rel="icon" href="./delivery-drift.svg" />');
    },
  };
}
