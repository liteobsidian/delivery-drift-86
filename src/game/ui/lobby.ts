import { AudioSystem } from "../audio";
import type { ProfileStore } from "../storage";
import { element } from "./elements";
import { isSeasonPage, SeasonNavigation, type SeasonNavigationPort, type SeasonPage } from "./navigation";

export type OpenGame = (action: (port: SeasonNavigationPort) => void | Promise<void>) => Promise<void>;

// The menu, story and profile work without a WebGL context. Transfer this exact
// navigation instance on first use so the journal, back stack and audio survive.
export class SeasonLobby {
  readonly root = element("div", "screen-wrap");
  readonly audio = new AudioSystem();
  readonly navigation: SeasonNavigation;
  port?: SeasonNavigationPort;
  screen: SeasonPage = "season";
  private listeners = new AbortController();

  constructor(overlay: HTMLElement, readonly store: ProfileStore, openGame: OpenGame) {
    this.audio.muted = store.profile.muted;
    this.audio.volume = store.profile.volume;
    this.audio.storyVolume = store.snapshot.settings.storyVolume ?? 1;
    this.navigation = new SeasonNavigation(this.root, store, {
      screen: () => this.screen,
      go: screen => {
        if (isSeasonPage(screen)) this.show(screen);
        else void openGame(port => port.go(screen));
      },
      brief: card => void openGame(port => port.brief(card)),
      restartAttempt: attempt => openGame(port => port.restartAttempt(attempt)),
      receipt: entry => void openGame(port => port.receipt(entry)),
      displayError: message => void openGame(port => port.displayError(message)),
      storyCue: id => this.audio.storyCue(id),
      storyAmbience: id => this.audio.startStoryAmbience(id),
    });
    const { signal } = this.listeners;
    window.addEventListener("blur", this.suspend, { signal });
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.suspend(); }, { signal });
    overlay.append(this.root);
    this.show("season");
  }

  private show(page: SeasonPage) {
    if (this.screen === "season-scene" && page !== this.screen) this.suspend();
    this.screen = page;
    this.root.dataset.screen = page;
    this.navigation.render(page);
  }

  suspend = () => this.audio.stopStoryAmbience();

  connect(port: SeasonNavigationPort) {
    this.listeners.abort();
    this.port = port;
    this.navigation.connect(port);
  }

  dispose() {
    this.listeners.abort();
    this.root.remove();
    this.audio.dispose();
    this.store.dispose();
  }
}
