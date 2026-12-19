import { isWrecked } from "../garage/commands";
import { hasArrived } from "../missions/campaign";
import type { FreeOffer } from "../missions/content/free";
import { CHAPTERS, PILOTS, STORY_BY_ID, type CityId } from "../missions/content/manifest";
import { getOfferCard, getStoryCard, PUBLISHED_CONTENT } from "../missions/content/registry";
import type { SeasonCard } from "../missions/season-entry";
import { closeSeasonAttempt } from "../missions/season-storage";
import type { ActiveSeasonAttempt, ProfileRepository } from "../profile/repository";
import type { ProfileStore } from "../storage";
import { projectDeliverySectors, projectJournal } from "../story/journal";
import { courtyardArt, homeArt, location as sceneLocation } from "../story/media";
import { StoryPlayer } from "../story/player";
import type { SceneId } from "../story/types";
import type { GameScreen } from "../types";
import { SeasonCommands } from "./commands";
import { button, controls, element, optionalImage, panel } from "./elements";
import { projectBoard, projectHome, publishedCard } from "./models";
import { bestCareerStars } from "./season-career-rating";
import { renderSeasonCareer, type CareerSelection } from "./season-career";
import { legacyArchive } from "./legacy-archive";
import { recordDetails } from "../retention";
import { balance } from "../profile/model";
import { cityProgress, instrumentIcon } from "./instruments";
import { CARS, SEASON_STARTER_CAR, WORLD_MAPS } from "../config";
import wordmarkArt from "../../assets/ui/delivery-drift-wordmark.webp";
import { homeScene, nextRun } from "./home-scene";
import { renderInbox, type Contact } from "./phone-inbox";

type Board = "work" | "club";
type PhoneTab = "messages" | "scenes" | "receipts" | "archive";
const seasonPages = ["season", "season-work", "season-club", "season-career", "season-phone", "season-scene", "season-epilogue", "season-credits"] as const;
export type SeasonPage = typeof seasonPages[number];
export function isSeasonPage(screen: GameScreen): screen is SeasonPage {
  return (seasonPages as readonly GameScreen[]).includes(screen);
}
type SavedResult = NonNullable<Awaited<ReturnType<ProfileRepository["latestResult"]>>>;

export interface SeasonNavigationPort {
  screen: () => GameScreen;
  go: (screen: GameScreen) => void;
  brief: (card: SeasonCard) => void;
  restartAttempt: (attempt: ActiveSeasonAttempt) => Promise<void>;
  receipt: (entry: SavedResult) => void;
  displayError: (message: string) => void;
  storyCue: (id: SceneId) => void;
  storyAmbience: (id: SceneId) => void;
}

const phoneTabs: Record<PhoneTab, string> = { messages: "Сообщения", scenes: "Сцены", receipts: "Квитанции", archive: "Архив" };
const sceneState = { queued: "Новая", inProgress: "Начата", seen: "Просмотрена", skipped: "Пропущена" };
const rubles = (rub: number) => rub.toLocaleString("ru-RU") + " ₽";

export class SeasonNavigation {
  private story: StoryPlayer;
  private commands: SeasonCommands;
  private sceneDone: () => void = () => {};
  private sceneBack: () => void = () => {};
  private careerSelection?: CareerSelection;
  private phoneTab: PhoneTab = "messages";
  private phoneContact?: Contact;
  private listPages = new Map<string, number>();
  private briefOrigin: GameScreen = "season";
  private resultOrigin: GameScreen = "season";
  private officeOrigin: GameScreen = "season";
  private city?: CityId;
  private error = "";
  private busy = false;

  constructor(private root: HTMLElement, private store: ProfileStore, private port: SeasonNavigationPort) {
    this.commands = new SeasonCommands(store);
    this.story = new StoryPlayer(root, () => store.snapshot, command => this.commands.writeStory(command),
      complete => (complete ? this.sceneDone : this.sceneBack)(), () => this.port.screen() === "season-scene", id => this.port.storyCue(id));
  }

  // The renderer takes control without recreating the active page or story.
  connect(port: SeasonNavigationPort): void { this.port = port; }

  get backFromBrief() { return this.briefOrigin; }
  get backFromOffice() { return this.officeOrigin; }
  get backFromResult() { return this.resultOrigin; }

  go(screen: SeasonPage): void {
    this.error = "";
    this.port.go(screen);
  }

  continueShift(): void {
    const home = projectHome(this.store.snapshot);
    const next = () => {
      if (home.mission) void this.openBrief(home.mission, "season");
      else if (home.invitation) this.selectPhone("messages");
      else if (home.campaignFinished && !this.store.snapshot.career.creditsCompleted) this.go("season-epilogue");
      else this.go("season-work");
    };
    if (home.pendingScene) void this.openScene(home.pendingScene.id, next, () => this.go("season"));
    else next();
  }

  continueAfterResult(missionId: string): void {
    const chapter = CHAPTERS[STORY_BY_ID.get(missionId)?.chapter ?? 0];
    const trigger = chapter.missions.findIndex(item => item.id === missionId);
    const nextScene = trigger === 1 ? chapter.scenes[1] : trigger === 3 ? chapter.scenes[2] : trigger === 5 ? chapter.scenes[3] : undefined;
    const queued = projectJournal(this.store.snapshot).find(entry => entry.id === nextScene && (entry.state === "queued" || entry.state === "inProgress"));
    const next = () => this.continueShift();
    if (queued) void this.openScene(queued.id, next, () => this.port.go("result"));
    else next();
  }

  openOffice(screen: "garage" | "settings", origin = this.port.screen()): void {
    this.officeOrigin = origin;
    this.port.go(screen);
  }

  openReceipt(entry: SavedResult): void {
    this.resultOrigin = this.port.screen();
    this.port.receipt(entry);
  }

  selectPhone(tab: PhoneTab): void {
    this.phoneTab = tab;
    this.phoneContact = undefined;
    this.go("season-phone");
  }

  private async openBrief(card: SeasonCard, back: GameScreen): Promise<void> {
    await this.perform(async () => {
      if (card.launch !== "archive" && !await this.commands.enterBrief(card.mission.missionId)) return false;
      this.briefOrigin = back;
      this.resultOrigin = back === "season-career" ? back : "season";
      this.port.brief(card);
      return true;
    });
  }

  private async openScene(id: SceneId, done: () => void, back: () => void, archive = false): Promise<void> {
    this.sceneDone = done;
    this.sceneBack = back;
    this.story.open(id, archive);
    this.go("season-scene");
    this.port.storyAmbience(id);
    await this.story.enter();
  }

  private async perform(operation: () => Promise<boolean>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const region = this.root.firstElementChild as HTMLElement | null;
    if (region) region.inert = true;
    try {
      if (await operation()) return;
      this.error = "Состояние изменилось или сохранение недоступно. Открой карточку снова.";
    } catch (error) {
      console.error("Season action failed", error);
      this.error = "Не удалось выполнить действие. Повтори попытку.";
    } finally {
      this.busy = false;
      if (region) region.inert = false;
    }
    const status = this.root.querySelector<HTMLElement>(".shift-status");
    if (status) status.textContent = this.error;
    else this.port.displayError(this.error);
  }

  render(screen: SeasonPage): void {
    if (screen === "season-scene") this.story.render(true);
    else if (screen === "season") this.renderHome();
    else if (screen === "season-career") this.renderCareer();
    else if (screen === "season-phone") this.renderPhone();
    else if (screen === "season-epilogue") this.renderEpilogue();
    else if (screen === "season-credits") this.renderCredits();
    else this.renderBoard(screen === "season-work" ? "work" : "club");
  }

  private renderHome(): void {
    const home = projectHome(this.store.snapshot);
    const { section, body } = panel(this.root, "Delivery Drift", home.city.name, "shift-home dispatch-home");
    const { garage, wallet, career } = this.store.snapshot;
    const current = garage.selectedCarId;
    const car = current === SEASON_STARTER_CAR.glb && garage.ownedById[current]?.variant !== "legacyTurbo"
      ? SEASON_STARTER_CAR : CARS.find(entry => entry.glb === current);
    const bar = element("div", "shift-telemetry");
    const funds = element("span", "shift-wallet", rubles(balance(wallet)));
    funds.prepend(instrumentIcon("wallet"));
    if (car) {
      const vehicle = element("span", "shift-vehicle", car.name.split(" «")[0]);
      vehicle.prepend(instrumentIcon("car"));
      bar.append(vehicle);
    }
    const city = PUBLISHED_CONTENT.find(entry => entry.cityId === home.city.cityId);
    const pin = section.querySelector(".shift-context")!;
    pin.prepend(instrumentIcon("pin"));
    if (city) pin.append(cityProgress(city, career));
    bar.append(funds);
    section.append(bar);
    const courtyard = home.city.cityId === "krasnodar" ? courtyardArt() : undefined;
    const art = optionalImage(courtyard ?? homeArt(home.city.id), "shift-home-art", homeArt(home.city.id));
    if (art) {
      art.fetchPriority = "high";
      section.prepend(homeScene(art, courtyard));
    }
    const wordmark = optionalImage(wordmarkArt, "dispatch-wordmark");
    const title = section.querySelector(".shift-title")!;
    if (wordmark) {
      title.append(wordmark);
      wordmark.addEventListener("load", () => title.classList.add("has-wordmark"));
      wordmark.addEventListener("error", () => title.classList.remove("has-wordmark"));
    }
    const wrecked = isWrecked(garage.ownedById[current]?.body);
    const text = wrecked ? "Машина разбита" : home.mission?.title ?? (home.invitation ? `Приглашение · ${home.invitation.name}`
      : home.campaignFinished ? "Последний заезд подтверждён." : "Продолжай смену на доске города.");
    const ticket = element("div", "dispatch-home-ticket");
    ticket.append(nextRun(wrecked, home.mission), element("p", "shift-current", text));
    body.append(ticket);
    if (this.store.snapshot.legacy && home.isFirst) body.append(element("p", "shift-copy", "Твой гараж перенесён. Первая смена начинается в Краснодаре."));
    const next = controls({
      primary: true, disabled: true, label: wrecked ? "В гараж" : home.isFirst ? "Начать смену" : "Продолжить смену",
      action: () => wrecked ? this.openOffice("garage") : this.continueShift(),
    });
    next.querySelector("button")!.append(instrumentIcon("go"));
    ticket.append(next);
    void this.renderActiveAttempt(ticket, next.querySelector("button")!);
    const navigation = controls(
      { label: "Работа", action: () => this.go("season-work") },
      { label: "Клуб", action: () => this.go("season-club") },
      { label: "Карьера", action: () => this.go("season-career") },
      { label: "Гараж", disabled: !home.opensGarage && !wrecked, title: home.opensGarage || wrecked ? undefined : "Откроется после первого заказа", action: () => this.openOffice("garage") },
      { label: home.unread ? `Телефон · ${home.unread}` : "Телефон", action: () => this.selectPhone("messages") },
      { label: "Настройки", action: () => this.openOffice("settings") },
    );
    navigation.setAttribute("role", "navigation");
    navigation.setAttribute("aria-label", "Разделы смены");
    const icons = ["delivery", "sprint", "career", "garage", "phone", "settings"] as const;
    navigation.querySelectorAll("button").forEach((tab, index) => {
      const kind = icons[index];
      tab.style.setProperty("--order", String(index));
      if (kind === "phone" && home.unread) {
        tab.setAttribute("aria-label", tab.textContent!);
        tab.replaceChildren("Телефон", element("span", "shift-badge", String(home.unread)));
      }
      tab.prepend(instrumentIcon(kind));
      if (tab.disabled) tab.append(instrumentIcon("lock"));
    });
    section.append(navigation);
    if (home.notice) {
      const { sender, preview } = home.notice;
      const alert = button({ label: "", action: () => this.selectPhone("messages") });
      alert.className = "shift-notice";
      alert.setAttribute("aria-label", `Сообщение от ${sender}. ${preview}`);
      alert.append(instrumentIcon("chat"), element("b", "", sender), element("span", "", preview), instrumentIcon("right"));
      section.append(alert);
    }
  }

  private async renderActiveAttempt(ticket: HTMLElement, next: HTMLButtonElement): Promise<void> {
    try {
      const active = await this.store.repository.getActiveAttempt();
      if (!ticket.isConnected || !active) return;
      const status = element("p", "shift-status dispatch-attempt-status");
      status.dataset.seasonStatus = "";
      status.setAttribute("role", "status");
      ticket.classList.add("dispatch-active-attempt");
      ticket.replaceChildren(
        element("p", "shift-context", "Открытый заезд"),
        element("p", "shift-current", active.card?.title ?? active.plan.missionId),
        controls(
          active.card && { primary: true, label: "К старту", action: () => {
            void this.perform(async () => {
              await this.port.restartAttempt(active);
              return true;
            });
          } },
          { label: "Закрыть заезд", action: () => {
            void this.perform(async () => {
              if (!await closeSeasonAttempt(this.store.repository, active.attemptId)) {
                status.textContent = "Заезд пока не закрыт. Попробуй ещё раз.";
                return true;
              }
              this.go("season");
              return true;
            });
          } },
        ),
        status,
      );
    } catch (error) {
      console.error("Could not read the open season attempt", error);
    } finally {
      next.disabled = false;
      if (ticket.isConnected && document.activeElement === document.body) {
        ticket.querySelector("button")?.focus({ preventScroll: true });
      }
    }
  }

  private renderCareer(): void {
    const home = projectHome(this.store.snapshot);
    this.careerSelection ??= { city: home.city.cityId };
    const screen = "season-career";
    const update = renderSeasonCareer(this.root, this.store.snapshot.career, this.careerSelection, {
      back: () => this.go("season"),
      open: (id, repeat) => {
        const card = getStoryCard(id, repeat ? "archive" : "story");
        if (!card) return;
        const open = () => { void this.openBrief(card, screen); };
        const pending = repeat ? undefined : projectHome(this.store.snapshot).pendingScene;
        if (pending) void this.openScene(pending.id, open, () => this.go(screen));
        else open();
      },
    });
    const panel = this.root.firstElementChild;
    void this.store.repository.listResults(["story", "archive"]).then(entries => {
      if (this.root.firstElementChild === panel) update(bestCareerStars(entries.map(entry => entry.result)));
    }).catch(error => {
      console.error("Could not read season career results", error);
      if (this.root.firstElementChild === panel) {
        this.root.querySelector(".shift-status")!.textContent = "Не удалось загрузить результаты.";
      }
    });
  }

  private pagedList(list: HTMLElement, key: string, footer: HTMLElement): () => void {
    const count = element("span", "dispatch-page-count");
    count.setAttribute("aria-live", "polite");
    const previous = button({ label: "←", action: () => move(-1) });
    const next = button({ label: "→", action: () => move(1) });
    previous.setAttribute("aria-label", "Предыдущая страница");
    next.setAttribute("aria-label", "Следующая страница");
    const pages = element("nav", "dispatch-pagination");
    pages.setAttribute("aria-label", "Страницы списка");
    pages.append(previous, count, next);
    footer.append(pages);
    const update = () => {
      const pageCount = Math.max(1, Math.ceil(list.children.length / 2));
      const page = Math.min(this.listPages.get(key) ?? 0, pageCount - 1);
      this.listPages.set(key, page);
      pages.hidden = pageCount === 1;
      previous.disabled = page === 0;
      next.disabled = page === pageCount - 1;
      count.textContent = `${page + 1} / ${pageCount}`;
      for (const [index, item] of Array.from(list.children).entries()) {
        (item as HTMLElement).hidden = Math.floor(index / 2) !== page;
      }
    };
    const move = (offset: number) => {
      this.listPages.set(key, (this.listPages.get(key) ?? 0) + offset);
      update();
      const [requested, other] = offset < 0 ? [previous, next] : [next, previous];
      (requested.disabled ? other : requested).focus({ preventScroll: true });
    };
    pages.hidden = true;
    return update;
  }

  private renderBoard(kind: Board): void {
    const screen = kind === "work" ? "season-work" : "season-club";
    const snapshot = this.store.snapshot;
    const home = projectHome(snapshot);
    const city = this.city ?? home.city.cityId;
    const board = projectBoard(snapshot, kind, city);
    const { section, body, status } = panel(this.root, kind === "work" ? "Работа" : "Клуб",
      CHAPTERS.find(chapter => chapter.cityId === city)!.name, "dispatch-sheet");
    const chapter = PUBLISHED_CONTENT.find(entry => entry.cityId === city);
    if (chapter) {
      section.style.setProperty("--district", `url("${homeArt(chapter.id)}")`);
      section.querySelector(".shift-title")!.prepend(instrumentIcon(kind === "work" ? "delivery" : "sprint"));
    }
    const available = PUBLISHED_CONTENT.filter(chapter => hasArrived(snapshot.career, chapter.cityId));
    if (available.length > 1) {
      const selector = element("select", "shift-city");
      selector.setAttribute("aria-label", "Город");
      for (const chapter of available) {
        const item = element("option", "", chapter.name);
        item.value = chapter.cityId;
        item.selected = chapter.cityId === city;
        selector.append(item);
      }
      selector.onchange = () => {
        this.city = available.find(item => item.cityId === selector.value)?.cityId;
        this.go(screen);
      };
      section.append(selector);
    }
    const list = element("div", "shift-list");
    body.append(list);
    if (board.story) {
      const card = board.story;
      list.append(this.boardCard(card, "Текущий этап", {
        label: "Открыть бриф", primary: true,
        action: () => {
          const pending = projectHome(this.store.snapshot).pendingScene;
          if (pending) void this.openScene(pending.id, () => { void this.openBrief(card, screen); }, () => this.go(screen));
          else void this.openBrief(card, screen);
        },
      }));
    }
    const footer = controls({ label: "К смене", action: () => this.go("season") });
    footer.querySelector("button")!.prepend(instrumentIcon("back"));
    body.append(footer);
    const updateList = this.pagedList(list, `${kind}:${city}`, footer);

    if (!board.unlocked) {
      list.append(element("p", "shift-copy", kind === "work"
        ? "Свободные заказы появятся после первой приёмки." : "Первый вызов появится после работы у мастерской."));
      return;
    }
    if (kind === "club") {
      const archive = board.practice;
      if (archive) list.append(this.boardCard(archive, "Практика", {
        label: "К упражнению", action: () => { void this.openBrief(archive, screen); },
      }));
      else if (!board.story) list.append(element("p", "shift-copy", "Клуб откроет тренировку после первого зачтённого заезда."));
    }
    if (kind === "work" || snapshot.career.creditsCompleted) {
      status.textContent = "Обновляем доску…";
      void this.store.repository.ensureOffers(city).then(data => {
        if (!status.isConnected) return;
        this.store.acceptSnapshot(data.snapshot);
        const offers = data.offers.filter(offer => offer.launch === (kind === "work" ? "free" : "rematch"));
        const results = offers.flatMap(offer => {
          const card = getOfferCard(offer);
          return card ? [this.boardCard(card, offer.state === "accepted" ? "Активный контракт" : "Свободное предложение", {
            label: offer.state === "accepted" ? "Открыть бриф" : "Выбрать предложение",
            action: () => this.selectOffer(offer, card, kind),
          })] : [];
        });
        list.append(...results);
        status.textContent = results.length ? "" : "На доске пока нет новых предложений.";
        updateList();
      }).catch(() => { if (status.isConnected) status.textContent = "Доска недоступна. Вернись к смене и открой её снова."; });
    } else updateList();
  }

  private boardCard(card: SeasonCard, label: string, action: Parameters<typeof button>[0]): HTMLElement {
    const node = element("article", "shift-item");
    const rules = card.mission.rules;
    node.append(element("p", "shift-context", label), element("h2", "", card.title));
    node.append(element("p", "shift-copy", "base" in rules
      ? rules.stops.map(stop => stop.recipient).join(" · ")
      : `${card.mission.family === "tandem" ? "Тандем" : "Спринт"} · ${rules.rival}`));
    const metrics = element("p", "shift-amount");
    metrics.append(instrumentIcon("time"), `${rules.timeLimit} с`, instrumentIcon("wallet"),
      rubles("base" in rules ? rules.base : rules.prize));
    node.append(metrics, button(action));
    return node;
  }

  private selectOffer(offer: FreeOffer, card: SeasonCard, kind: Board): void {
    const back = kind === "work" ? "season-work" : "season-club";
    if (offer.state === "accepted") { void this.openBrief(card, back); return; }
    const { body } = panel(this.root, card.title, "Предложение", "dispatch-sheet");
    body.append(element("p", "shift-copy", card.description), controls(
      { label: kind === "work" ? "Принять заказ" : "Подтвердить вызов", primary: true, action: () => {
        void this.perform(async () => {
          const result = await this.store.repository.acceptOffer(offer.offerId, this.store.snapshot.revision);
          if (result.kind !== "accepted") return false;
          this.store.acceptSnapshot(result.snapshot);
          const accepted = getOfferCard(result.offer);
          if (!accepted) return false;
          this.briefOrigin = back;
          this.resultOrigin = "season";
          this.port.brief(accepted);
          return true;
        });
      } },
      { label: "К доске", action: () => this.go(back) },
    ));
    body.querySelector("button")?.focus({ preventScroll: true });
  }

  private renderPhone(): void {
    const snapshot = this.store.snapshot;
    const home = projectHome(snapshot);
    const { section, body, status } = panel(this.root, "Телефон", home.city.name, "phone-shell");
    section.dataset.tab = this.phoneTab;
    const bar = element("header", "phone-bar");
    const back = button({ label: "К смене", action: () => this.go("season") });
    back.prepend(instrumentIcon("back"));
    const heading = section.querySelector(".shift-title")!;
    heading.prepend(instrumentIcon("phone"));
    const tabs = element("nav", "phone-tabs");
    tabs.setAttribute("aria-label", "Разделы телефона");
    const icons = { messages: "chat", scenes: "video", receipts: "receipt", archive: "career" } as const;
    for (const tab of Object.keys(phoneTabs) as PhoneTab[]) {
      const option = button({ label: phoneTabs[tab], action: () => this.selectPhone(tab) });
      option.prepend(instrumentIcon(icons[tab]));
      if (tab === this.phoneTab) option.setAttribute("aria-current", "page");
      tabs.append(option);
    }
    section.querySelector(".shift-context")!.remove();
    bar.append(back, heading, tabs);
    section.prepend(bar);
    section.addEventListener("keydown", event => {
      if (event.key === "Escape" && !this.busy) { event.preventDefault(); this.go("season"); }
    });
    const list = element("div", "phone-list");
    const footer = element("footer", "phone-pages");
    body.append(list, footer);
    const updateList = this.pagedList(list, `phone:${this.phoneTab}`, footer);
    if (this.phoneTab === "messages") {
      renderInbox(list, snapshot, home, {
        selected: this.phoneContact,
        select: contact => { this.phoneContact = contact; },
        meet: (id, archive) => {
          const back = () => this.go("season-phone");
          void this.openScene(id, () => {
            this.phoneContact = undefined;
            back();
          }, back, archive);
        },
        answer: (id, index, done) => {
          void this.perform(async () => {
            if (!await this.commands.reply(id, index)) return false;
            done(this.store.snapshot);
            return true;
          });
        },
        start: () => isWrecked(snapshot.garage.ownedById[snapshot.garage.selectedCarId]?.body)
          ? this.openOffice("garage") : this.continueShift(),
        travel: () => {
          void this.perform(async () => {
            const invitation = this.store.snapshot.career.pendingInvitationId;
            if (!invitation) return false;
            const saved = await this.store.repository.arriveChapter(invitation);
            if (saved.kind !== "saved") return false;
            this.store.acceptSnapshot(saved.snapshot);
            this.city = undefined;
            this.phoneContact = undefined;
            this.continueShift();
            return true;
          });
        },
      });
      return;
    }
    const empty = (receipts: boolean) => {
      const card = element("div", "phone-empty");
      card.append(
        instrumentIcon(receipts ? "receipt" : "career"),
        element("h2", "", receipts ? "Сохранённых квитанций пока нет." : "В архиве пока нет записей."),
        element("p", "", receipts
          ? "После заезда здесь можно проверить выплату и штрафы."
          : "Здесь появятся твои лучшие результаты на трассах."),
        button(receipts
          ? { label: "К заказам", action: () => this.go("season-work") }
          : { label: "К карьере", action: () => this.go("season-career") }),
      );
      list.append(card);
    };
    const journal = projectJournal(snapshot);
    if (this.phoneTab === "scenes") {
      for (const note of journal.reverse()) list.append(this.sceneRow(note));
      if (snapshot.career.creditsCompleted) list.append(controls({ label: "Титры Delivery Drift", action: () => this.go("season-credits") }));
      for (const sector of projectDeliverySectors(snapshot)) {
        const item = element("article", "shift-item");
        item.append(element("h2", "", sector.title), element("p", "shift-copy",
          `Сектор пройден за ${(sector.elapsedTicks / 60).toFixed(1)} с · груз ${(sector.cargoIntegrity * 100).toFixed(1)}%`));
        list.append(item);
      }
    } else if (this.phoneTab === "receipts") {
      status.textContent = "Читаем сохранённые квитанции…";
      void this.store.repository.listResults().then(entries => {
        if (!status.isConnected) return;
        for (const entry of entries) {
          const card = publishedCard(entry.result.missionId);
          const line = element("article", "shift-item");
          line.append(element("p", "shift-context", entry.result.family === "delivery" ? "Доставка" : "Гонка"),
            element("h2", "", card?.title ?? entry.result.missionId), element("p", "shift-amount", rubles(entry.receipt.walletDelta)),
            button({ label: "Открыть квитанцию", action: () => this.openReceipt(entry) }));
          list.append(line);
        }
        status.textContent = "";
        if (!entries.length) empty(true);
        updateList();
      }).catch(() => { if (status.isConnected) status.textContent = "Квитанции не загрузились. Открой раздел снова."; });
    } else {
      for (const [key, record] of Object.entries(snapshot.records)) {
        let id = key;
        try { const parts: unknown = JSON.parse(key); if (Array.isArray(parts) && typeof parts[0] === "string") id = parts[0]; } catch { /* old records may use a plain key */ }
        const item = element("article", "shift-item");
        const value = typeof record.score === "number" && Number.isFinite(record.score)
          ? `${record.score.toFixed(2)} балла` : `${(record.elapsedTicks / 60).toFixed(1)} с`;
        item.append(element("h2", "", publishedCard(id)?.title ?? id), element("p", "shift-copy", value));
        list.append(item);
      }
      for (const [key, value] of Object.entries(snapshot.legacy?.records ?? {})) {
        const previous = recordDetails(key);
        if (!previous || !Number.isFinite(value)) continue;
        const map = WORLD_MAPS.find(item => item.id === previous.mapId)?.name;
        const label = previous.courseName ?? map ?? previous.car.name;
        const amount = previous.mode === "time-attack" ? `${value.toFixed(1)} с`
          : previous.mode === "delivery" ? rubles(value) : `${Math.round(value)} очк.`;
        const item = element("article", "shift-item");
        item.append(element("p", "shift-context", "Перенесённый рекорд"), element("h2", "", label),
          element("p", "shift-copy", `${previous.car.name} · ${amount}`));
        list.append(item);
      }
      for (const entry of legacyArchive(snapshot.legacy)) {
        const item = element("article", "shift-item");
        item.append(element("p", "shift-context", entry.category), element("h2", "", entry.title),
          element("p", "shift-copy", entry.detail));
        list.append(item);
      }
      if (!list.childElementCount) empty(false);
    }
    if (this.phoneTab !== "receipts") updateList();
  }

  private renderEpilogue(): void {
    const { section, body } = panel(this.root, "Домой", "Эпилог · Токио", "shift-home dispatch-home dispatch-epilogue");
    const art = optionalImage(homeArt("T"), "shift-home-art");
    if (art) section.prepend(art);
    body.append(
      element("p", "shift-copy", "В самолёте Алёна достаёт из рюкзака две пачки чипсов и протягивает Лёхе наушник."),
      element("p", "shift-copy", "«С третьей серии, Лёш. Я тебе все скачала». На телефоне последнее сообщение от Сани. «Четверг, в семь. И чайник захвати»."),
      controls({ label: "К титрам", primary: true, action: () => this.go("season-credits") },
        { label: "К смене", action: () => this.go("season") }),
    );
  }

  private renderCredits(): void {
    const { body } = panel(this.root, "Delivery Drift", "Титры", "dispatch-sheet");
    const list = element("dl", "shift-list");
    for (const [name, role] of [
      ["Лёха", "Водитель и курьер"], ["Алёна", "Клубная программа и оборудование"],
      ["Саня", "Мастерская"], ["Лысый", "Заявки и поездки"], ["Соня", "Фотографии и запись заездов"],
      [`${PILOTS.kirill}, ${PILOTS.nika}, ${PILOTS.rustam}, ${PILOTS.vera}, Кэн и Мика Сато`, "Заезды и площадки клуба"],
      ["Андрюха и Дэнчик", "Подготовка заездов и помощь на площадках"],
    ]) {
      const row = element("div", "shift-item");
      row.append(element("dt", "", name), element("dd", "shift-copy", role));
      list.append(row);
    }
    const played = this.store.snapshot.career.creditsCompleted;
    const sources = element("a", "shift-copy", "Авторы моделей, шрифта и иллюстраций");
    sources.href = "./ASSET-CREDITS.txt";
    sources.target = "_blank";
    sources.rel = "noopener";
    list.append(sources);
    const finish = () => {
      if (this.store.snapshot.career.creditsCompleted) {
        this.go("season-work");
        return;
      }
      void this.perform(async () => {
        const saved = await this.store.repository.completeCredits(this.store.snapshot.revision);
        if (saved.kind !== "saved") return false;
        this.store.acceptSnapshot(saved.snapshot);
        this.city = "krasnodar";
        this.go("season-work");
        return true;
      });
    };
    const footer = controls(
      { label: "Продолжить работу", primary: true, action: finish },
      ...(played ? [{ label: "К журналу", action: () => this.selectPhone("scenes") }]
        : [{ label: "Пропустить титры", action: finish }, { label: "К эпилогу", action: () => this.go("season-epilogue") }]),
    );
    body.append(list, footer);
    this.pagedList(list, "credits", footer)();
  }

  private sceneRow(note: ReturnType<typeof projectJournal>[number]): HTMLElement {
    const item = element("article", "shift-item");
    const backdrop = sceneLocation(note.id);
    item.classList.add("journal-entry");
    item.style.setProperty("--district", `url("${backdrop.url}")`);
    const archive = note.state === "seen" || note.state === "skipped";
    item.append(element("p", "shift-context", `${note.place} · ${sceneState[note.state]}`), element("h2", "", note.title));
    if (note.decisionOpen) item.append(element("p", "shift-copy", "Решение открыто."));
    const back = () => this.go("season-phone");
    item.append(button({ label: archive ? "Открыть сцену" : "Читать сцену", action: () => { void this.openScene(note.id, back, back, archive); } }));
    return item;
  }
}
