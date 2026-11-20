// Fire-and-forget work that must not delay or fail the request (sending an email, writing an audit row).
// Errors are logged, never thrown. `idle()` lets tests wait until everything started so far has finished.
const running = new Set();

export function runInBackground(task, label = 'background task') {
  const job = Promise.resolve()
    .then(task)
    .catch((error) => console.error(`[${label}] failed`, error?.message ?? error))
    .finally(() => running.delete(job));
  running.add(job);
  return job;
}

/** Resolves when all background work started so far has finished. */
export async function idle() {
  while (running.size) await Promise.all([...running]);
}
