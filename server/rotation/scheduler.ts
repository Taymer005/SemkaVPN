export type RotationWorker = () => Promise<void>;

export type RotationScheduler = {
  start: () => void;
  stop: () => void;
  intervalMs: number;
};

export function createRotationScheduler(worker: RotationWorker, intervalMinutes = 60): RotationScheduler {
  const intervalMs = Math.max(1, intervalMinutes) * 60_000;
  let timer: NodeJS.Timeout | undefined;
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await worker();
    } finally {
      running = false;
    }
  };

  return {
    intervalMs,
    start() {
      if (timer) return;
      timer = setInterval(() => { void tick(); }, intervalMs);
    },
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = undefined;
    },
  };
}
