// The admin app hard-codes permission names (route guards, sidebar, buttons). A typo there silently hides a screen
// or shows a button the API then refuses. This reads the admin source and checks every name against the backend catalogue.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS } from '../src/constants/permissions.js';

const adminSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../admin/src');

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(jsx?|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : [];
  });
}

const quoted = (text) => [...text.matchAll(/['"]([a-z]+:[a-z*]+)['"]/g)].map((m) => m[1]);

/** Permission names written in the contexts where the admin app asks "may this user...?". */
function permissionsUsed() {
  const found = [];
  for (const file of sourceFiles(adminSrc)) {
    // Comments often hold examples such as permission="x:y": only real code counts.
    const code = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const add = (keys) => keys.forEach((key) => found.push({ key, file: path.relative(adminSrc, file) }));
    for (const m of code.matchAll(/\bcan\(\s*[^,()]+(?:\([^)]*\))?\s*,\s*('[^']+'|"[^"]+")\s*\)/g)) add(quoted(m[1]));
    for (const m of code.matchAll(/\bcanAny\(\s*[^,()]+\s*,\s*\[([^\]]*)\]/g)) add(quoted(m[1]));
    for (const m of code.matchAll(/\bpermission=("[^"]+"|\{'[^']+'\})/g)) add(quoted(m[1]));
    for (const m of code.matchAll(/\banyPermission=\{\[([^\]]*)\]\}/g)) add(quoted(m[1]));
    for (const m of code.matchAll(/\bpermission:\s*('[^']+'|\[[^\]]*\])/g)) add(quoted(m[1]));
  }
  return found;
}

describe('admin permission names match the backend catalogue', () => {
  const used = permissionsUsed();

  it('finds the guards the admin app uses (the scan is not silently empty)', () => {
    expect(used.length).toBeGreaterThan(40);
    expect(new Set(used.map((u) => u.file)).size).toBeGreaterThan(15);
  });

  it('every permission the admin app checks exists', () => {
    const unknown = used.filter((u) => !PERMISSIONS.includes(u.key));
    expect(unknown, `unknown permission names: ${JSON.stringify(unknown)}`).toEqual([]);
  });

  it('every permission has a route guard or a screen that uses it (no dead permissions)', () => {
    const adminUses = new Set(used.map((u) => u.key));
    const backendSrc = fs.readdirSync(path.resolve(adminSrc, '../../backend/src/modules'), { recursive: true }).filter((f) => String(f).endsWith('.js'));
    const backendText = backendSrc.map((f) => fs.readFileSync(path.resolve(adminSrc, '../../backend/src/modules', String(f)), 'utf8')).join('\n');
    const dead = PERMISSIONS.filter((key) => !adminUses.has(key) && !backendText.includes(`'${key}'`));
    expect(dead, `permissions nothing checks: ${dead.join(', ')}`).toEqual([]);
  });
});
