import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDb, disconnectDb } from './db/index.js';
import { backfillPermissions, syncPermissions } from './modules/roles/roles.service.js';
import { startJobs, stopJobs } from './jobs/index.js';
import { closeRealtime, initRealtime } from './realtime/index.js';
import { createShutdown } from './utils/shutdown.js';

async function main() {
  await connectDb();
  await syncPermissions().catch((error) => console.error('[roles] permission sync failed', error));
  await backfillPermissions().catch((error) => console.error('[roles] permission backfill failed', error));
  const app = createApp();
  const server = app.listen(env.port, () => {
    logger.info(`Estate CRM API listening on http://localhost:${env.port}`);
  });
  initRealtime(server);
  startJobs({ intervalMs: env.jobIntervalMs }); // background schedulers (see jobs/index.js)

  const shutdown = createShutdown({ server, stopJobs, closeRealtime, closeDb: disconnectDb });
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  // A promise nobody handled is a bug worth seeing, but it should not take the whole API down.
  process.on('unhandledRejection', (reason) => console.error('[process] unhandled promise rejection', reason));
  // After an uncaught exception the process state cannot be trusted: shut down cleanly and let the supervisor restart it.
  process.on('uncaughtException', (error) => {
    console.error('[process] uncaught exception', error);
    shutdown('uncaughtException');
  });
}

main().catch((error) => {
  console.error('Failed to start server', error);
  process.exit(1);
});
