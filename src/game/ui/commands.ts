import type { SeasonProfile } from "../profile/model";
import type { ProfileStore } from "../storage";
import { applyStoryCommand, visitStartSheet } from "../story/commands";
import type { StoryCommand } from "../story/types";
import { answerText } from "../story/messages";

export class SeasonCommands {
  constructor(private store: ProfileStore) {}

  async writeStory(command: StoryCommand): Promise<boolean> {
    return this.update(profile => applyStoryCommand(profile, command));
  }

  reply(id: StoryCommand["sceneId"], answer: number): Promise<boolean> {
    return this.update(profile => answerText(profile, id, answer));
  }

  async enterBrief(missionId: string): Promise<boolean> {
    if (missionId !== "T03" || this.store.snapshot.story.choices["brief:T03"]) return true;
    return this.update(visitStartSheet);
  }

  private async update(mutate: (snapshot: SeasonProfile) => boolean): Promise<boolean> {
    const { revision, profileId } = this.store.snapshot;
    const saved = await this.store.repository.updateProfile(revision, mutate, profileId);
    if (saved.kind !== "saved") return false;
    this.store.acceptSnapshot(saved.snapshot);
    return true;
  }
}
