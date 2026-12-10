declare module "virtual:settings-extension" {
  export function extendSettings(root: HTMLElement, store: import("./game/storage").ProfileStore): void;
}
