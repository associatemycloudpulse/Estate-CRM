// Health checks. `liveness` says the process is up (cheap, never touches the database).
// `database` says whether Mongo is reachable right now, by sending it a real ping.
import mongoose from 'mongoose';

const STATES = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };

export function liveness() {
  return { ok: true, service: 'estate-crm-backend', uptimeSeconds: Math.round(process.uptime()), time: new Date().toISOString() };
}

/**
 * Pings the database. Never includes the connection string or host: this endpoint is public.
 * A ping that does not answer within `timeoutMs` counts as down instead of hanging the request.
 */
export async function database({ connection = mongoose.connection, timeoutMs = 2000 } = {}) {
  const state = STATES[connection.readyState] ?? 'unknown';
  if (connection.readyState !== 1) return { ok: false, state };

  const started = performance.now();
  let timer;
  try {
    await Promise.race([
      connection.db.admin().ping(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('ping timed out')), timeoutMs);
      }),
    ]);
    return { ok: true, state, name: connection.name, latencyMs: Math.round(performance.now() - started) };
  } catch (error) {
    return { ok: false, state, error: error.message };
  } finally {
    clearTimeout(timer);
  }
}
