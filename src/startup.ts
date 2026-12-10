import { stagingBase } from "./staging";

// The tiny entry lets the first visit cache even the main JS/CSS bundles.
async function prepareAssetCache(): Promise<void> {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const workers = navigator.serviceWorker;
  const workerURL = new URL("asset-worker.js", new URL(stagingBase ?? "./", document.baseURI));
  workerURL.searchParams.set("build", new URL(import.meta.url).pathname.split("/").pop()!);
  const registration = workers.register(workerURL, {scope: stagingBase, updateViaCache: "none"});
  if (workers.controller?.scriptURL === workerURL.href) {
    void registration.catch(() => {});
    return;
  }
  // A browser that blocks site storage must still be able to launch the game.
  await new Promise<void>(resolve => {
    const done = () => {
      clearTimeout(timeout);
      workers.removeEventListener("controllerchange", done);
      resolve();
    };
    const timeout = setTimeout(done, 1500);
    workers.addEventListener("controllerchange", done);
    void registration.catch(done);
    if (workers.controller?.scriptURL === workerURL.href) done();
  });
}

if (import.meta.env.VITE_GAME_RELEASE === "season") {
  document.title = "Delivery Drift";
  document.querySelector("#startup-brand em")?.remove();
}

void prepareAssetCache().catch(() => {}).then(() => import("./main")).catch(error => {
  console.error("Could not load the game bundle", error);
  const status = document.getElementById("startup-status")!;
  const progress = document.querySelector<HTMLProgressElement>("#startup-progress")!;
  const action = document.querySelector<HTMLButtonElement>("#startup-action")!;
  status.textContent = "Не удалось загрузить игру. Проверьте подключение и повторите попытку.";
  progress.hidden = true;
  action.textContent = "Повторить загрузку";
  action.hidden = false;
  action.addEventListener("click", () => {
    action.disabled = true;
    status.textContent = "Запускаем игру…";
    progress.hidden = false;
    // The browser caches failed module loads for the lifetime of a document.
    window.location.reload();
  }, { once: true });
});
