import path from "node:path";
import type { Plugin } from "vite";
import { assertProductionBoundary } from "./verify-production-boundary.mjs";

export default function stagingPreview(enabled: boolean): Plugin {
  const virtual = "\0virtual:settings-extension";
  let outDir: string;
  let building = false;
  return {
    name: "staging-preview",
    configResolved(config) {
      building = config.command === "build";
      if (enabled && (config.env.VITE_GAME_RELEASE !== "season" || config.env.VITE_SEASON_FIXTURE === "1")) {
        throw new Error("A staging preview requires the published season release.");
      }
      outDir = path.resolve(config.root, config.build.outDir);
    },
    resolveId(id) {
      if (id === "virtual:settings-extension") return virtual;
    },
    load(id) {
      if (id !== virtual) return;
      return enabled
        ? 'export { extendSettings } from "/src/game/staging-tools/settings.ts";'
        : "export function extendSettings() {}";
    },
    transformIndexHtml: {
      order: "pre",
      handler() {
        if (!enabled) return;
        return [
          { tag: "meta", attrs: { name: "delivery-drift-staging", content: "1" }, injectTo: "head-prepend" },
          { tag: "meta", attrs: { name: "delivery-drift-staging-profile-tools", content: "1" }, injectTo: "head-prepend" },
          { tag: "script", injectTo: "head-prepend", children: String.raw`
            const slot = /^\/stg\/(v-[0-9a-f]{24})(?:\/|$)/.exec(location.pathname);
            if (slot) {
              const base = document.createElement("base");
              base.href = "/stg/" + slot[1] + "/";
              document.head.append(base);
            }
          ` },
        ];
      },
    },
    generateBundle(_, bundle) {
      if (enabled) return;
      for (const item of Object.values(bundle)) {
        if (item.type === "chunk" && Object.keys(item.modules).some(id => id.includes("/staging-tools/"))) {
          this.error(`Staging module in production chunk: ${item.fileName}`);
        }
      }
    },
    closeBundle: {
      order: "post",
      async handler() {
        if (building && !enabled && outDir) await assertProductionBoundary(outDir);
      },
    },
  };
}
