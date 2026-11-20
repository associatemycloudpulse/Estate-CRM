// Graceful shutdown. On SIGTERM/SIGINT (a deploy, Ctrl+C, a container stop) the server stops taking new
// requests, lets running ones finish, stops the background jobs, closes Socket.IO and the database, then exits.
// If that takes longer than `timeoutMs` it exits anyway, so a stuck connection can never keep a deploy waiting.

export function createShutdown({ server, stopJobs, closeRealtime, closeDb, log = console, timeoutMs = 10_000, exit = (code) => process.exit(code) }) {
  let running = null;

  const closeServer = () =>
    new Promise((resolve) => {
      server.close((error) => {
        // ERR_SERVER_NOT_RUNNING means Socket.IO already closed it: that is the goal, not a failure.
        if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') log.error('[shutdown] closing the HTTP server failed', error);
        resolve();
      });
      server.closeIdleConnections?.(); // keep-alive sockets with no request would otherwise hold close() open
    });

  async function run(signal) {
    log.info(`[shutdown] ${signal} received, finishing in-flight requests`);
    stopJobs();
    const timer = setTimeout(() => {
      log.error(`[shutdown] still busy after ${timeoutMs}ms, forcing exit`);
      server.closeAllConnections?.();
      exit(1);
    }, timeoutMs);
    timer.unref?.();
    try {
      await closeServer();
      await closeRealtime();
      await closeDb();
      clearTimeout(timer);
      log.info('[shutdown] clean exit');
      exit(0);
    } catch (error) {
      clearTimeout(timer);
      log.error('[shutdown] failed', error);
      exit(1);
    }
  }

  /** The first signal starts shutting down. A second one (impatient Ctrl+C) exits immediately. */
  return function shutdown(signal) {
    if (running) {
      log.warn(`[shutdown] ${signal} again, exiting now`);
      exit(1);
      return running;
    }
    running = run(signal);
    return running;
  };
}
