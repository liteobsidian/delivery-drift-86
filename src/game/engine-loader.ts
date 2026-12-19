type Engine = typeof import("./game");

// When Rollup shares this chunk with other modules the entry namespace is
// itself a (minified) export. A normal static import unwraps it automatically.
function engineEntry(chunk: Record<string, unknown>): Engine {
  for (const value of [chunk, ...Object.values(chunk)]) {
    if (typeof (value as Partial<Engine> | undefined)?.Game === "function") return value as Engine;
  }
  throw new Error("Missing game entry");
}

// The home screen and an immediate tap share one load. A failed speculative
// import stays quiet until the player actually asks for the engine.
export function engineLoader(signal: AbortSignal) {
  let pending: Promise<Engine> | undefined;
  let retries = 0;
  function load(): Promise<Engine> {
    if (pending) return pending;
    const path = document.querySelector<HTMLMetaElement>('meta[name="game-entry"]')?.content;
    if (retries && path && /^assets\/game-[\w-]+\.js$/.test(path)) {
      const url = new URL(path, location.href);
      url.searchParams.set("retry", String(retries));
      pending = import(/* @vite-ignore */ url.href).then(engineEntry);
    } else {
      pending = import("./game");
    }
    return pending;
  }
  return {
    warm() { if (!signal.aborted) void load().catch(() => {}); },
    async open(): Promise<Engine> {
      try {
        return await load();
      } catch (error) {
        if (signal.aborted) throw error;
        // A different URL bypasses the rejected ES module and HTTP cache.
        // Retry only the download, never a garage, story or race command.
        retries++;
        pending = undefined;
        await new Promise(resolve => setTimeout(resolve, 350));
        if (signal.aborted) throw error;
        try {
          return await load();
        } catch (retryError) {
          retries++;
          pending = undefined;
          throw retryError;
        }
      }
    },
  };
}
