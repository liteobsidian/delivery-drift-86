import { markBack } from "./ui/elements";
import { SeasonLobby, type OpenGame } from "./ui/lobby";
import { engineLoader } from "./engine-loader";
import type { Game } from "./game";
import { ProfileStore } from "./storage";
import { ProfileRepository, type ProfileEnvelope, type ProfileLoad } from "./profile/repository";
import { scopedGameName } from "../staging";

const SESSION_LOCK = scopedGameName("delivery-drift-86-career");
const SLOW_LOAD_DELAY = 10_000;
let disposeSession: (() => void) | undefined;

export function startGame(canvas: HTMLCanvasElement): void {
  stopGame();
  const controller = new AbortController();
  const { signal } = controller;
  const released = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  const root = canvas.parentElement!;
  const overlay = document.getElementById("ui-overlay")!;
  const loading = document.getElementById("startup-loading")!;
  const status = document.getElementById("startup-status")!;
  const percent = document.getElementById("startup-percent")!;
  const progress = document.querySelector<HTMLProgressElement>("#startup-progress")!;
  const action = document.querySelector<HTMLButtonElement>("#startup-action")!;
  let game: Game | undefined;
  let lobby: SeasonLobby | undefined;
  let repository: ProfileRepository | undefined;
  const recovery = document.createElement("section");
  recovery.className = "startup-recovery";
  recovery.hidden = true;
  status.closest(".startup-panel")?.append(recovery);
  let slowTimer: number | undefined;

  const orientation = "(orientation: portrait)";
  const portrait = matchMedia(orientation);
  const isPortrait = () => matchMedia(orientation).matches;
  const turn = document.querySelector<HTMLDialogElement>("#turn-phone")!;
  let ready = false;
  let suspended = false;
  let initialFocus = true;
  const focusInitialButton = () => {
    if (!initialFocus) return;
    initialFocus = false;
    overlay.querySelector<HTMLButtonElement>(".shift-actions .is-primary")
      ?.focus({ preventScroll: true });
  };
  const syncOrientation = () => {
    if (isPortrait()) {
      if (ready && !suspended) {
        game?.suspendForRotation();
        lobby?.suspend();
        suspended = true;
      }
      if (!turn.matches(":modal")) {
        turn.close();
        turn.showModal();
      }
    } else {
      if (turn.open) turn.close();
      if (ready && suspended) {
        game?.resumeAfterRotation();
        suspended = false;
        focusInitialButton();
      }
    }
  };
  document.addEventListener("cancel", event => {
    if (isPortrait() && event.target instanceof HTMLDialogElement) event.preventDefault();
  }, { capture: true, signal });
  window.addEventListener("keydown", event => {
    if (!isPortrait() || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  // This root survives the transition from the lightweight lobby to the game.
  // Leave native controls, modal dialogs and the driving pause key alone.
  window.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.defaultPrevented || event.repeat || event.isComposing
      || event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]")) return;
    if (event.target instanceof Element && event.target.closest("select, textarea, [contenteditable]")) return;
    const back = overlay.querySelector<HTMLButtonElement>(".style-picker .nav-back")
      ?? overlay.querySelector<HTMLButtonElement>(".screen-wrap .nav-back");
    if (!back || back.disabled || back.closest("[inert]") || !back.getClientRects().length) return;
    event.preventDefault();
    back.click();
  }, { signal });
  portrait.addEventListener("change", syncOrientation, { signal });
  window.addEventListener("resize", syncOrientation, { signal });
  syncOrientation();

  const waiting = document.createElement("div");
  waiting.className = "screen-wrap";
  waiting.innerHTML = `
    <section class="panel">
      <h2>Игра открыта в другой вкладке</h2>
      <p class="dim" role="status">Закрой её, чтобы продолжить здесь с последнего сохранения.</p>
      <button class="btn primary" type="button">Ждать освобождения</button>
    </section>`;

  const fail = (error: unknown, message = "Не удалось запустить игру") => {
    if (signal.aborted) return;
    console.error("Game startup failed", error);
    game?.dispose();
    lobby?.dispose();
    lobby = undefined;
    game = undefined;
    root.inert = true;
    loading.hidden = false;
    progress.hidden = true;
    percent.textContent = "";
    status.textContent = message;
    action.textContent = "Перезагрузить";
    action.hidden = false;
    action.onclick = () => window.location.reload();
  };

  const addButton = (label: string, handler: () => void, back = false) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn small";
    if (back) markBack(button, label);
    else button.textContent = label;
    button.onclick = handler;
    recovery.append(button);
  };

  const showRecovery = (state: Exclude<ProfileLoad, { kind: "ready" }>) => {
    root.inert = true;
    progress.hidden = true;
    percent.textContent = "";
    action.hidden = true;
    status.textContent = {
      recoverable: "Выбери копию профиля",
      corrupt: "Профиль повреждён",
      unsupported: "Профиль создан в другой версии игры",
      unavailable: "Сохранение недоступно",
      new: "Профиль ещё не создан",
    }[state.kind];
    recovery.replaceChildren();
    recovery.hidden = false;
    if (state.kind === "recoverable") {
      for (const source of state.sources) {
        const label = source.warnings.includes("invalidMoney") ? "Восстановить гараж без остатка"
          : source.key.endsWith("-backup") ? "Восстановить резервную копию"
            : source.key.endsWith("-v1") ? "Восстановить раннее сохранение" : "Восстановить гараж";
        addButton(label, () => { void launch(source.id); });
      }
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.hidden = true;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file || !repository) return;
      try {
        const envelope: ProfileEnvelope = JSON.parse(await file.text());
        const imported = await repository.importSnapshot(envelope);
        if (imported.kind === "saved") void launch();
        else status.textContent = imported.kind === "conflict" ? "В базе уже есть другой профиль" : "Не удалось восстановить профиль";
      } catch {
        status.textContent = "Не удалось прочитать файл профиля";
      }
    };
    addButton("Восстановить из файла", () => input.click());
    recovery.append(input);
    addButton("Повторить чтение", () => { void launch(); });
    recovery.querySelector("button")?.focus();
  };

  const launch = async (recoverySource?: string) => {
    waiting.remove();
    recovery.hidden = true;
    loading.hidden = false;
    syncOrientation();
    root.inert = true;
    progress.hidden = false;
    progress.removeAttribute("value");
    percent.textContent = "";
    status.textContent = "Готовим игру…";
    action.hidden = true;
    action.textContent = "Играть сейчас";

    try {
      repository ??= new ProfileRepository();
      const loaded = recoverySource ? await repository.initializeFromLegacy(recoverySource) : await repository.createProfile();
      if (signal.aborted) return;
      if (loaded.kind !== "ready") {
        showRecovery(loaded);
        await released;
        return;
      }
      const store = new ProfileStore(repository, loaded.snapshot);
      const engine = engineLoader(signal);
      if (import.meta.env.PROD && import.meta.env.MODE !== "verification") {
        let opening = false;
        const openGame: OpenGame = async enter => {
          if (opening || !lobby || signal.aborted) return;
          opening = true;
          root.inert = true;
          let phase: "download" | "init" | "screen" = "download";
          const showProgress = window.setTimeout(() => {
            status.textContent = "Готовим выезд…";
            loading.hidden = false;
          }, 150);
          try {
            const { Game } = await engine.open();
            if (signal.aborted || !lobby) return;
            phase = "init";
            const entry = lobby;
            game = new Game(canvas, () => {}, store, entry);
            lobby = undefined;
            if (isPortrait()) game.suspendForRotation();
            else game.start();
            loading.hidden = true;
            root.inert = false;
            window.clearTimeout(showProgress);
            phase = "screen";
            await enter(entry.port!);
          } catch (error) {
            if (signal.aborted) return;
            const graphics = error instanceof Error && error.message === "WebGL2 unavailable";
            if (!lobby || (phase !== "download" && !graphics)) {
              fail(error, phase === "screen" ? "Не удалось открыть выбранный экран" : "Не удалось подготовить 3D-сцену");
              return;
            }
            // No renderer owns the menu yet. Keep the profile, active screen
            // and selected mission in memory, including a skipped intro.
            console.warn("Could not open game", phase, error);
            loading.hidden = false;
            progress.hidden = true;
            status.textContent = graphics
              ? "Браузер не запустил 3D. Закрой другие вкладки и попробуй ещё раз."
              : "Не удалось скачать движок. Проверь подключение и попробуй ещё раз.";
            recovery.replaceChildren();
            recovery.hidden = false;
            const reset = () => {
              opening = false;
              action.hidden = true;
              action.onclick = null;
              progress.hidden = false;
              recovery.hidden = true;
              recovery.replaceChildren();
            };
            action.hidden = false;
            action.textContent = "Повторить";
            action.onclick = () => {
              reset();
              status.textContent = "Готовим выезд…";
              void openGame(enter);
            };
            addButton("К смене", () => {
              reset();
              root.inert = false;
              loading.hidden = true;
              lobby?.navigation.go("season");
            }, true);
            addButton("Перезагрузить", () => window.location.reload());
            action.focus();
          } finally {
            window.clearTimeout(showProgress);
          }
        };
        lobby = new SeasonLobby(overlay, store, openGame);
        ready = true;
        loading.hidden = true;
        root.inert = false;
        if (!isPortrait()) focusInitialButton();
        syncOrientation();
        // Let the home art win the first network slot. An immediate action uses
        // the very same module promise even if the image has not loaded yet.
        const art = overlay.querySelector<HTMLImageElement>(".shift-home-art");
        const warm = () => { if (lobby) engine.warm(); };
        if (art && !art.complete) void art.decode().then(warm, warm);
        else warm();
        await released;
        return;
      }
      const { Game } = await engine.open();
      if (signal.aborted) { store.dispose(); return; }
      game = new Game(canvas, (finished, total) => {
        if (signal.aborted || loading.hidden) return;
        if (finished === 0) status.textContent = "Загружаем модели…";
        progress.max = total;
        progress.value = finished;
        percent.textContent = `${Math.floor(100 * finished / total)}%`;
      }, store);
      const skip = new Promise<void>((resolve) => { action.onclick = () => resolve(); });
      slowTimer = window.setTimeout(() => {
        status.textContent = "Модели ещё загружаются…";
        action.hidden = false;
      }, SLOW_LOAD_DELAY);
      await Promise.race([game.initialModels, skip, released]);
      window.clearTimeout(slowTimer);
      if (signal.aborted) return;

      action.onclick = null;
      action.hidden = true;
      status.textContent = "Готовим первый кадр…";
      ready = true;
      loading.hidden = true;
      root.inert = false;
      if (!isPortrait()) {
        game.start();
        focusInitialButton();
      }
      syncOrientation();
      await released;
    } catch (error) {
      window.clearTimeout(slowTimer);
      fail(error);
    }
  };

  const locks = navigator.locks;
  const acquire = (wait: boolean) => {
    void locks.request(SESSION_LOCK, wait ? { signal } : { ifAvailable: true }, async (lock) => {
      if (signal.aborted) return;
      if (lock) {
        await launch();
      } else {
        loading.hidden = true;
        root.inert = false;
        overlay.appendChild(waiting);
        waiting.querySelector("button")!.focus();
        syncOrientation();
      }
    }).catch((error: unknown) => {
      if (signal.aborted) return;
      if (error instanceof DOMException && (error.name === "SecurityError" || error.name === "NotSupportedError")) {
        void launch(); // ProfileStore still blocks writes over a newer snapshot.
      } else {
        fail(error);
      }
    });
  };

  const waitButton = waiting.querySelector("button")!;
  waitButton.addEventListener("click", () => {
    waitButton.disabled = true;
    waiting.querySelector("p")!.textContent = "Игра запустится здесь, как только закроешь другую вкладку.";
    acquire(true);
  });

  disposeSession = () => {
    controller.abort();
    turn.close();
    window.clearTimeout(slowTimer);
    game?.dispose();
    lobby?.dispose();
    lobby = undefined;
    repository?.close();
    recovery.remove();
    waiting.remove();
    recovery.hidden = true;
    loading.hidden = true;
    root.inert = false;
    action.onclick = null;
  };

  loading.hidden = false;
  root.inert = true;
  // An immediate stop must not leave a pending tab lock.
  queueMicrotask(() => {
    if (signal.aborted) return;
    if (locks) acquire(false);
    else void launch();
  });
}

export function stopGame(): void {
  disposeSession?.();
  disposeSession = undefined;
}
