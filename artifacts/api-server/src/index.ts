import app from "./app";
import { startStoreWorker } from "./lib/store-service";
import { logger } from "./lib/logger";
import { startOnlineWorker } from "./lib/online-worker";
import { startMinigameWorker } from "./lib/minigames-service";
import { startRewardFusionArtWorker } from "./lib/fusion-reward-art";
import { startFusionFounderArtWorker } from "./lib/fusion-founder-art";
import { startWebPushWorker } from "./lib/web-push-service";
import { startCardGradingResultWorker } from "./lib/card-grading-results";
import { startMemoryCatalog } from "./lib/catalog-memory";
import { stopCatalogSql } from "./lib/catalog-sql";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
const stopOnlineWorker = startOnlineWorker();
const stopStoreWorker = startStoreWorker();
const stopMiniWorker = startMinigameWorker();
const stopRewardFusionArtWorker = startRewardFusionArtWorker();
const stopFusionFounderArtWorker = startFusionFounderArtWorker();
const stopWebPushWorker = startWebPushWorker();
const stopCardGradingResultWorker = startCardGradingResultWorker();
const stopMemoryCatalog = startMemoryCatalog();
process.on("SIGTERM", () => {
  stopOnlineWorker();
  stopStoreWorker();
  stopMiniWorker();
  stopRewardFusionArtWorker();
  stopFusionFounderArtWorker();
  stopWebPushWorker();
  stopCardGradingResultWorker();
  stopMemoryCatalog();
  server.close();
  void stopCatalogSql();
});
