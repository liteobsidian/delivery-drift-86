import type { SeasonProfile } from "../profile/model";
import { button, controls, element, optionalImage } from "../ui/elements";
import { expression, gesture, location, photoDecision, portrait } from "./media";
import { resolveScene } from "./resolve";
import type { ResolvedScene, SceneId, StoryAction, StoryCommand, StoryMemory } from "./types";

function frameImages(scene: ResolvedScene, index: number, memory: StoryMemory, reduced: boolean) {
  const beat = scene.beats[index];
  const neutral = portrait(beat.speaker);
  const cue = index === 1 ? gesture(scene.sceneId) : undefined;
  const photo = scene.sceneId === "P-B" && index === 0 ? photoDecision(memory.publicPhoto === "include") : undefined;
  return {
    cast: expression(beat.speaker, beat.mood ?? "neutral", scene.sceneId) ?? neutral,
    neutral,
    cutaway: (reduced ? cue?.still : cue?.motion ?? cue?.still) ?? photo,
    still: cue?.still,
  };
}

export class StoryPlayer {
  private id?: SceneId;
  private beatId?: string;
  private backdrop?: HTMLElement;
  private skipChoice = false;
  private archive = false;
  private busy = false;
  private opening = 0;
  private taps: ("previous" | "next")[] = [];

  private flushTaps(): void {
    while (!this.busy && this.taps.length && this.isOpen()) {
      const direction = this.taps.shift()!;
      this.root.querySelector<HTMLButtonElement>(`[data-direction="${direction}"]`)?.click();
    }
  }

  constructor(
    private root: HTMLElement,
    private profile: () => SeasonProfile,
    private save: (command: StoryCommand) => Promise<boolean>,
    private leave: (complete: boolean) => void,
    private isOpen: () => boolean,
    private cue: (id: SceneId) => void,
  ) {}

  open(id: SceneId, archive = false): void {
    this.id = id;
    this.backdrop = undefined;
    this.opening++;
    this.taps = [];
    this.archive = archive;
    this.beatId = archive ? "opening" : undefined;
    this.skipChoice = false;
  }

  async enter(): Promise<void> {
    const scene = this.id && resolveScene(this.id, this.profile());
    if (scene && !this.archive && scene.state === "queued") {
      await this.dispatch({ kind: "show", beatId: scene.resumeBeat }, { rerender: false });
    }
  }

  private async dispatch(
    payload: StoryAction,
    { rerender = true, exit = false, previewBeat = false } = {},
  ): Promise<void> {
    const scene = this.id && resolveScene(this.id, this.profile());
    if (!scene || this.busy) return;
    this.busy = true;
    const opening = this.opening;
    const preview = previewBeat && payload.kind === "show";
    if (preview) {
      this.beatId = payload.beatId;
      this.render(true);
    }
    const region = this.root.querySelector<HTMLElement>(".shift-scene");
    if (region) region.setAttribute("aria-busy", "true");
    let saved = false;
    try {
      saved = await this.save({ ...payload, sceneId: scene.sceneId, sceneVersion: scene.sceneVersion, opId: crypto.randomUUID() });
    } catch (error) {
      console.error("Could not save scene", error);
    } finally {
      this.busy = false;
      region?.removeAttribute("aria-busy");
    }
    if (!this.isOpen() || this.opening !== opening) return;
    if (preview) this.beatId = undefined;
    if (!saved) {
      this.taps = [];
      if (preview) this.render(true);
      const status = this.root.querySelector<HTMLElement>("[role=status]");
      if (status) status.textContent = "Не удалось сохранить сцену. Повтори действие.";
      return;
    }
    if (exit) this.leave(true);
    else {
      if (rerender && !preview) this.render(true);
      this.flushTaps();
    }
  }

  render(focus = false): void {
    const scene = this.id && resolveScene(this.id, this.profile());
    if (!scene) return this.leave(false);
    const memory = this.profile().story.choices;
    const choiceBeat = scene.beats.find(node => node.choice && !memory[node.choice.key]);
    const id = this.skipChoice ? choiceBeat?.id : this.beatId ?? scene.resumeBeat;
    const index = Math.max(0, scene.beats.findIndex(beat => beat.id === id));
    const beat = scene.beats[index];
    const archived = scene.state === "seen" || scene.state === "skipped";
    const next = scene.beats[index + 1];

    const section = element("section", this.profile().settings.largeSubtitles ? "shift-scene large-subtitles" : "shift-scene");
    section.setAttribute("aria-label", scene.title);
    section.dataset.scene = scene.sceneId;
    if (!this.backdrop) {
      const art = element("div", "shift-scene-art");
      const place = location(scene.sceneId);
      const image = optionalImage(place.url, "shift-scene-backdrop", place.fallback);
      if (image) art.append(image);
      this.backdrop = art;
    }
    const stage = element("div", "shift-scene-stage");
    const cast = element("div", "shift-scene-cast");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const artwork = frameImages(scene, index, memory, reduced);
    const figure = optionalImage(artwork.cast, "shift-scene-figure", artwork.neutral);
    if (figure) cast.append(figure);
    stage.append(cast);
    const cutaway = optionalImage(artwork.cutaway, "shift-scene-detail", artwork.still);
    if (cutaway) {
      const inset = element("div", "shift-scene-cutaway");
      inset.append(cutaway);
      stage.append(inset);
    }
    if (next) {
      const incoming = frameImages(scene, index + 1, memory, reduced);
      for (const url of [incoming.cast, incoming.cutaway]) {
        if (!url) continue;
        const preload = new Image();
        preload.src = url;
        void preload.decode().catch(() => undefined);
      }
    }

    const frame = element("div", "shift-script");
    const header = element("header", "shift-scene-head");
    const place = element("p", "shift-context", scene.place);
    const title = element("h1", "shift-title", scene.title);
    const locationLabel = element("div");
    locationLabel.append(place, title);
    const line = element("div", "shift-subtitle");
    line.id = "shift-dialogue";
    line.setAttribute("aria-live", "polite");
    line.append(element("p", "shift-speaker", beat.speaker), element("p", "shift-line", beat.line));
    if (index === 1 && scene.gesture) line.append(element("p", "shift-gesture-caption", scene.gesture));
    const status = element("p", "shift-status");
    status.setAttribute("role", "status");
    frame.append(line, status);
    const close = (state: "seen" | "skipped") => {
      if (archived) this.leave(true);
      else void this.dispatch({ kind: "exit", state }, { exit: true });
    };
    const previous = scene.beats[index - 1];
    const pendingChoice = beat.choice && !memory[beat.choice.key];
    const navigate = (direction: "previous" | "next") => {
      if (direction === "next" && pendingChoice) return;
      if (direction === "previous" && !previous) return;
      if (this.busy) {
        this.taps.push(direction);
        return;
      }
      const target = direction === "previous" ? previous : next;
      if (!target) return close("seen");
      this.skipChoice = false;
      if (direction === "next" && target.id === "exchange" && scene.gesture) this.cue(scene.sceneId);
      if (archived || this.archive) {
        this.beatId = target.id;
        this.render(true);
      } else void this.dispatch({ kind: "show", beatId: target.id }, { previewBeat: true });
    };
    const half = (direction: "previous" | "next", label: string, disabled: boolean) => {
      const control = button({ label: "", action: () => navigate(direction), disabled });
      control.className = direction === "previous" ? "shift-rewind" : "shift-advance";
      control.dataset.direction = direction;
      control.setAttribute("aria-label", label);
      control.setAttribute("aria-describedby", line.id);
      control.setAttribute("aria-keyshortcuts", direction === "previous" ? "ArrowLeft" : "Enter Space ArrowRight");
      return control;
    };
    section.append(half("previous", "Предыдущая реплика", !previous),
      half("next", next ? "Дальше" : "Продолжить", Boolean(pendingChoice)));
    section.addEventListener("keydown", event => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        if (!event.repeat) navigate(event.key === "ArrowLeft" ? "previous" : "next");
      } else if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    });
    const tools = controls();
    tools.classList.add("shift-scene-tools");
    const back = button({ label: this.archive ? "К журналу" : "Выйти", action: () => {
      if (!this.busy) this.leave(false);
    } });
    back.setAttribute("aria-label", this.archive ? "К журналу" : "Выйти из сцены");
    if (beat.choice && !memory[beat.choice.key]) {
      const row = controls();
      row.classList.add("shift-choices");
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", "Выбери ответ");
      row.setAttribute("aria-describedby", line.id);
      row.tabIndex = -1;
      const choice = beat.choice;
      for (const [option, label] of choice.options) row.append(button({
        label, primary: true, action: () => {
          if (this.busy) return;
          const choose = async () => {
            this.skipChoice = false;
            if (archived) this.beatId = next?.id;
            if (scene.gesture && index === 1) this.cue(scene.sceneId);
            await this.dispatch({ kind: "choose", beatId: beat.id, key: choice.key, option }, { exit: archived });
          };
          void choose();
        },
      }));
      row.append(button({ label: "Решить позже", action: () => close(this.skipChoice ? "skipped" : "seen") }));
      frame.append(row);
    } else {
      if (!archived) {
        const skip = button({ label: "Пропустить", action: () => {
          if (this.busy) return;
          if (choiceBeat) { this.skipChoice = true; this.render(true); }
          else close("skipped");
        } });
        skip.setAttribute("aria-label", "Пропустить сцену");
        tools.append(skip);
      }
    }
    tools.append(back);
    header.append(locationLabel, tools);
    section.prepend(this.backdrop);
    section.append(header, stage, frame);
    this.root.style.display = "flex";
    this.root.replaceChildren(section);
    if (focus) section.querySelector<HTMLElement>(".shift-advance:enabled, .shift-choices")?.focus({ preventScroll: true });
  }
}
