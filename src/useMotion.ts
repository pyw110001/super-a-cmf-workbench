import { useEffect, useRef, useState } from "react";
import WorkerClass from "./motion.worker.ts?worker&inline";
import type { Layout } from "./layout.ts";
import { analyzeMotion, type MotionReport } from "./simulation.ts";

export function useMotion(layout: Layout | null) {
  const worker = useRef<Worker | null>(null);
  const revision = useRef(0);
  const [completed, setCompleted] = useState<{ layout: Layout; report: MotionReport } | null>(null);

  useEffect(() => {
    try {
      worker.current = new WorkerClass();
    } catch {
      // Local browsers can disable workers. The same solver can run on the page.
    }
    return () => {
      worker.current?.terminate();
      worker.current = null;
    };
  }, []);

  useEffect(() => {
    if (!layout) return;
    const id = ++revision.current;
    const active = worker.current;
    const runHere = () => setCompleted({ layout, report: analyzeMotion(layout.cells) });
    const onMessage = ({ data }: MessageEvent<{ revision: number; report: MotionReport }>) => {
      if (data.revision === id) setCompleted({ layout, report: data.report });
    };
    const onError = () => {
      window.clearTimeout(timer);
      active?.terminate();
      worker.current = null;
      runHere();
    };
    active?.addEventListener("message", onMessage);
    active?.addEventListener("error", onError);
    const timer = window.setTimeout(() => {
      if (active) active.postMessage({ revision: id, cells: layout.cells });
      else runHere();
    }, 75);
    return () => {
      window.clearTimeout(timer);
      active?.removeEventListener("message", onMessage);
      active?.removeEventListener("error", onError);
    };
  }, [layout]);

  return completed?.layout === layout ? completed?.report ?? null : null;
}
