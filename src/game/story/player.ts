import type { SeasonProfile } from "../profile/model";
import { button, controls, element, optionalImage } from "../ui/elements";
import { expression, gesture, location, photoDecision, portrait, pose } from "./media";
import { resolveScene } from "./resolve";
import type { SceneId, StoryAction, StoryCommand } from "./types";

export class StoryPlayer {
  private id?: SceneId;
  private beatId?: string;
  private skipChoice = false;
  private archive = false;
  private busy = false;
  private opening = 0;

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
    this.opening++;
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
    { rerender = true, exit = false } = {},
  ): Promise<void> {
    const scene = this.id && resolveScene(this.id, this.profile());
    if (!scene || this.busy) return;
    this.busy = true;
    const opening = this.opening;
    const region = this.root.querySelector<HTMLElement>(".shift-scene");
    if (region) region.setAttribute("aria-busy", "true");
    const saved = await this.save({ ...payload, sceneId: scene.sceneId, sceneVersion: scene.sceneVersion, opId: crypto.randomUUID() });
    this.busy = false;
    region?.removeAttribute("aria-busy");
    if (!this.isOpen() || this.opening !== opening) return;
    if (!saved) {
      this.root.querySelector<HTMLElement>("[role=status]")!.textContent = "Не удалось сохранить сцену. Повтори действие.";
      return;
    }
    if (exit) this.leave(true);
    else if (rerender) this.render(true);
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
    const art = element("div", "shift-scene-art");
    const backdrop = optionalImage(location(scene.sceneId), "shift-scene-backdrop");
    if (backdrop) art.append(backdrop);
    const portraitUrl = portrait(beat.speaker);
    const keyArtwork = index === 1 ? gesture(scene.sceneId) : undefined;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gestureImage = reduced ? keyArtwork?.still : keyArtwork?.motion ?? keyArtwork?.still;
    const choiceFrame = scene.sceneId === "P-B" && index === 0 ? photoDecision(memory.publicPhoto === "include") : undefined;
    const posture = !gestureImage && !choiceFrame && (index === 0 || index === scene.beats.length - 1) ? pose(beat.speaker, index === 0 ? 1 : 2) : undefined;
    const mood = beat.choice ? "concerned" : index === 0 ? "attentive" : next ? "focused" : "relieved";
    const face = expression(beat.speaker, mood);
    const figure = optionalImage(
      gestureImage ?? choiceFrame ?? posture ?? face ?? portraitUrl,
      `shift-scene-figure${gestureImage ? " shift-gesture" : posture ? " shift-pose" : ""}`,
      reduced ? undefined : keyArtwork?.still, portraitUrl,
    );
    if (figure) art.append(figure);
    if (posture && face) {
      const insert = optionalImage(face, "shift-scene-face");
      if (insert) art.append(insert);
    }
    const frame = element("div", "shift-script");
    const place = element("p", "shift-context", scene.place);
    const title = element("h1", "shift-title", scene.title);
    const line = element("div", "shift-subtitle");
    line.setAttribute("aria-live", "polite");
    line.append(element("p", "shift-speaker", beat.speaker), element("p", "shift-line", beat.line));
    if (index === 1 && scene.gesture) line.append(element("p", "shift-gesture-caption", scene.gesture));
    const status = element("p", "shift-status");
    status.setAttribute("role", "status");
    frame.append(place, title, line, status);
    const displayNext = () => {
      if (!next || this.busy) return;
      if (next.id === "exchange" && scene.gesture) this.cue(scene.sceneId);
      if (archived || this.archive) {
        this.beatId = next.id;
        this.render(true);
      } else void this.dispatch({ kind: "show", beatId: next.id });
    };
    const close = (state: "seen" | "skipped") => {
      if (archived) this.leave(true);
      else void this.dispatch({ kind: "exit", state }, { exit: true });
    };
    if (beat.choice && !memory[beat.choice.key]) {
      const row = controls();
      const choice = beat.choice;
      for (const [option, label] of choice.options) row.append(button({
        label, primary: true, action: () => {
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
      frame.append(controls(
        { label: next ? "Дальше" : "Продолжить", primary: true, action: next ? displayNext : () => close("seen") },
        !archived && { label: "Пропустить сцену", action: () => {
          if (choiceBeat) { this.skipChoice = true; this.render(true); }
          else close("skipped");
        } },
      ));
    }
    frame.append(controls({ label: this.archive ? "К журналу" : "Выйти из сцены", action: () => this.leave(false) }));
    section.append(art, frame);
    this.root.style.display = "flex";
    this.root.replaceChildren(section);
    if (focus) frame.querySelector<HTMLButtonElement>(".is-primary")?.focus({ preventScroll: true });
  }
}
