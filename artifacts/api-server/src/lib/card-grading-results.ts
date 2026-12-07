import { logger } from "./logger";
import { miniRpc } from "./minigames-service";

export type CardGradingResultWorkerDependencies = {
  settleDue: () => Promise<number>;
};

const productionDependencies: CardGradingResultWorkerDependencies = {
  settleDue: () => miniRpc<number>("bf_card_grading_settle_due", { p_user: null }),
};

export async function processCardGradingResults(
  dependencies: CardGradingResultWorkerDependencies = productionDependencies,
): Promise<void> {
  try {
    const settled = await dependencies.settleDue();
    if (settled > 0) {
      logger.info({ settled }, "BFA grading results delivered to player Inboxes.");
    }
  } catch (error) {
    logger.warn(
      { error: error instanceof Error ? error.message.slice(0, 240) : String(error).slice(0, 240) },
      "BFA grading results could not be delivered; the worker will retry.",
    );
  }
}

export function startCardGradingResultWorker(): () => void {
  let stopped = false;
  let running = false;
  const run = async () => {
    if (stopped || running) return;
    running = true;
    try {
      await processCardGradingResults();
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), 60_000);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
