import { analyzeMotion } from "./simulation.ts";
import type { Cell } from "./design.ts";

self.onmessage = ({ data }: MessageEvent<{ revision: number; cells: Cell[] }>) => {
  const report = analyzeMotion(data.cells);
  self.postMessage({ revision: data.revision, report });
};
