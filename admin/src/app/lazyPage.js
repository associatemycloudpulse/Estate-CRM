import { lazy } from 'react';

const RELOADED_AT_KEY = 'estate_chunk_reload';
const RELOAD_GAP_MS = 30_000;

/** After a new deploy an open tab still asks for the old file names. One reload picks up the new ones. */
function reloadOnce() {
  try {
    if (!navigator.onLine) return false;
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT_KEY)) < RELOAD_GAP_MS) return false;
    sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
  } catch {
    return false; // without storage a reload loop could not be prevented
  }
  window.location.reload();
  return true;
}

export function loadPage(load, name, reload = reloadOnce) {
  return load().then(
    (module) => ({ default: module[name] }),
    (error) => {
      if (reload()) return new Promise(() => {}); // keep the placeholder up until the page reloads
      throw error;
    },
  );
}

/** A page downloaded only when it is first opened, so the first visit does not wait for every screen. */
export const lazyPage = (load, name) => lazy(() => loadPage(load, name));
