import { assertPublishedContent } from "../src/game/missions/content/validate";

export default function seasonContent() {
  return {
    name: "season-content",
    apply: "build",
    buildStart() {
      assertPublishedContent();
    },
  };
}
