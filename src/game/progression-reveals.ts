export type RevealStatus = "open" | "preview" | "hidden";

export function classifyReveals<T>(
  items: readonly T[],
  isOpen: (item: T, index: number) => boolean,
): RevealStatus[] {
  let previewShown = false;
  return items.map((item, index) => {
    if (isOpen(item, index)) return "open";
    if (previewShown) return "hidden";
    previewShown = true;
    return "preview";
  });
}

export const PROGRESSION_LOCK = `<svg class="progression-lock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M7.5 10V7.5a4.5 4.5 0 0 1 9 0V10"/><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M12 14.5v2"/>
</svg>`;
