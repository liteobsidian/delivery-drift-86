export type Chapter = "K" | "S" | "Q" | "P" | "Y" | "T";
export type SceneId = `${Chapter}-${"A" | "B" | "C" | "D"}`;
export type Speaker = "Лёха" | "Саня" | "Лысый" | "Андрюха" | "Костян" | "Никитос"
  | "Алёна" | "Соня" | "Ржавый" | "Дэнчик" | "Славик" | "Мика Сато" | "Кэн";
export type ChoiceKey = "publicPhoto" | "anyaUpdate" | "leraNotice";
export type SceneState = "queued" | "inProgress" | "seen" | "skipped";
export type StoryMemory = Readonly<Record<string, string>>;

export interface Choice {
  key: ChoiceKey;
  options: readonly [id: string, label: string][];
}

export type Mood = "neutral" | "focused" | "relieved";

export interface Beat {
  id: string;
  speaker: Speaker;
  mood?: Mood;
  line: string | ((memory: StoryMemory) => string);
  choice?: Choice;
}

export interface SceneDefinition {
  sceneId: SceneId;
  sceneVersion: number;
  title: string;
  place: string;
  trigger: "arriveChapter" | "missionFirstSuccess";
  gesture?: string;
  beats: readonly Beat[];
  dependsOn?: ChoiceKey;
}

export type ResolvedScene = Omit<SceneDefinition, "beats"> & {
  state: SceneState;
  resumeBeat: string;
  beats: readonly (Omit<Beat, "line"> & { line: string })[];
};

export type StoryAction =
  | { kind: "show"; beatId: string }
  | { kind: "choose"; beatId: string; key: ChoiceKey; option: string }
  | { kind: "exit"; state: "seen" | "skipped" };

export type StoryCommand = StoryAction & { sceneId: SceneId; sceneVersion: number; opId: string };
