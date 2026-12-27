"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type JobInfo } from "@/services/api";

/** Polls GET /api/jobs/{id} until the job succeeds or fails. */
export function useJob() {
  const [job, setJob] = useState<JobInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = useRef(0);

  const track = useCallback((jobId: string, onDone: (job: JobInfo) => void) => {
    const current = ++token.current;
    setError(null);
    const tick = async () => {
      try {
        const next = await api.job(jobId);
        if (current !== token.current) return;
        setJob(next);
        if (next.status === "succeeded") {
          onDone(next);
          return;
        }
        if (next.status === "failed") {
          setError(next.error ?? "Generation failed.");
          return;
        }
        setTimeout(tick, 1200);
      } catch (err) {
        if (current === token.current) setError(err instanceof Error ? err.message : "Lost connection to the job.");
      }
    };
    tick();
  }, []);

  const reset = useCallback(() => {
    token.current++;
    setJob(null);
    setError(null);
  }, []);

  useEffect(() => () => {
    token.current++;
  }, []);

  const busy = job !== null && (job.status === "queued" || job.status === "running");
  return { job, error, busy, track, reset, setError };
}
