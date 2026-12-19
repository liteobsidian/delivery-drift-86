import { Score } from "./audio-score";

const score = new Score();
self.onmessage = ({ data }: MessageEvent<{ bar: number; energy: number }>) => {
  const pcm = score.render(data.bar, data.energy);
  self.postMessage(pcm, { transfer: [pcm.left.buffer, pcm.right.buffer] });
};
