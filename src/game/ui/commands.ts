import type { SeasonProfile } from "../profile/model";
import type { ProfileStore } from "../storage";
import { applyStoryCommand, visitStartSheet } from "../story/commands";
import type { StoryCommand } from "../story/types";

export class SeasonCommands {
  constructor(private store: ProfileStore) {}

  async writeStory(command: StoryCommand): Promise<boolean> {
    return this.update(profile => applyStoryCommand(profile, command));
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
