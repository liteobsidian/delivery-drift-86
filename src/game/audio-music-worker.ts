import { Score, type MusicTrack } from "./audio-score";

let score: Score | undefined;
self.onmessage = ({ data }: MessageEvent<{ bar: number; energy: number; track: MusicTrack }>) => {
  score ??= new Score(data.track);
  const pcm = score.render(data.bar, data.energy);
  self.postMessage(pcm, { transfer: [pcm.left.buffer, pcm.right.buffer] });
};
