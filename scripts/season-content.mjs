import { assertPublishedContent } from "../src/game/missions/content/validate";

export default function seasonContent() {
  let season = false;
  let building = false;
  return {
    name: "season-content",
    configResolved(config) {
      season = config.env.VITE_GAME_RELEASE === "season";
      building = config.command === "build";
    },
    buildStart() {
      if (building) assertPublishedContent();
    },
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        if (!season) return html;
        return html.replace("<title>Delivery Drift 86</title>", "<title>Delivery Drift</title>")
          .replace('id="startup-loading"', 'id="startup-loading" class="dispatch-loading"')
          .replace("DELIVERY <span>DRIFT</span><em> 86</em>", '<img src="/src/assets/ui/delivery-drift-wordmark.webp" alt="Delivery Drift" />')
          .replace(/<link rel="icon" [^\n]*\/>/, '<link rel="icon" href="./delivery-drift.svg" />');
      },
    },
  };
}
