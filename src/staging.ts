// The HTML loader and asset worker use the same path contract before game code runs.
const stagingSlot = /^\/stg\/(v-[0-9a-f]{24})(?:\/|$)/.exec(globalThis.location?.pathname ?? "")?.[1];

export const stagingBase = stagingSlot ? `/stg/${stagingSlot}/` : undefined;

export function scopedGameName(name: string): string {
  return stagingSlot ? `${name}:${stagingSlot}` : name;
}
