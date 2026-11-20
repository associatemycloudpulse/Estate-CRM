// Lists every endpoint of the real Express app with the guards that run before its handler, by walking the router
// itself (not the source text). A route added tomorrow is picked up automatically, so the access tests below cannot
// silently miss it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireAuth } from '../../src/middlewares/auth.middleware.js';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
const FAKE_ID = '000000000000000000000001';
const FAKE_UUID = '00000000-0000-4000-8000-000000000001';

/** Concrete URL for a route pattern: ids become a valid ObjectId (a UUID for session ids, a known key for providers). */
export function concretePath(pattern) {
  return pattern.replace(/:(\w+)/g, (_, name) => (name === 'sessionId' ? FAKE_UUID : name === 'provider' ? 'whatsapp' : FAKE_ID));
}

/**
 * Every route: { method, path, authenticated, permissions: [{ mode, keys }] }.
 * `permissions` holds the requirePermission / requireAnyPermission guards that apply (a route may have several).
 */
export function listRoutes(app) {
  const index = fs.readFileSync(path.join(src, 'routes/index.js'), 'utf8');
  const mounts = [...index.matchAll(/router\.use\('([^']+)',\s*\w+\)/g)].map((m) => m[1]);
  const root = app.router;
  const api = root.stack.find((layer) => layer.handle?.stack?.some((l) => l.handle?.stack));
  const subs = api.handle.stack.filter((layer) => layer.handle?.stack);
  if (subs.length !== mounts.length) throw new Error(`expected ${mounts.length} mounted routers, found ${subs.length}`);

  const routes = [];
  subs.forEach((layer, i) => {
    const mount = mounts[i];
    if (!layer.matchers[0](concretePath(mount))) throw new Error(`router ${i} does not serve ${mount}`);
    const inherited = []; // router.use(...) middleware: applies to the routes declared after it
    for (const entry of layer.handle.stack) {
      if (!entry.route) {
        inherited.push(entry.handle);
        continue;
      }
      const handlers = [...inherited, ...entry.route.stack.map((s) => s.handle)];
      for (const method of Object.keys(entry.route.methods)) {
        routes.push({
          method: method.toUpperCase(),
          path: `${mount}${entry.route.path === '/' ? '' : entry.route.path}`,
          authenticated: handlers.includes(requireAuth),
          permissions: handlers.filter((h) => h.permissions).map((h) => h.permissions),
        });
      }
    }
  });
  return routes;
}
