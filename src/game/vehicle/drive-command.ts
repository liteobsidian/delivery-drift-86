/** One command per body at the start of a fixed simulation tick. */
export interface DriveCommand {
  steer: number;
  throttle: number;
  brake: number;
  reverse: number;
  handbrake: boolean;
  nitro: boolean;
}

export const COAST: Readonly<DriveCommand> = Object.freeze({
  steer: 0, throttle: 0, brake: 0, reverse: 0, handbrake: false, nitro: false,
});
