// The admin app keeps its own copy of the task vocabulary (types, priorities, outcomes). A drift between the two would
// show the wrong choices or, worse, tell the user an outcome confirms contact when the server does not agree.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FOLLOW_UP_OUTCOMES, FOLLOW_UP_PRIORITIES, FOLLOW_UP_TYPES, confirmsContact } from '../src/modules/follow-ups/follow-up.constants.js';

const adminFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../admin/src/features/follow-ups/followUpFormat.js');
const admin = fs.readFileSync(adminFile, 'utf8');

const block = (name) => {
  const start = admin.indexOf(`export const ${name}`);
  return admin.slice(start, admin.indexOf('\n];', start) > 0 && admin.indexOf('\n];', start) < admin.indexOf('\n};', start) ? admin.indexOf('\n];', start) : admin.indexOf('\n};', start));
};

describe('admin and backend agree on the task vocabulary', () => {
  it('outcomes: same codes, same labels, same "confirms contact" flag', () => {
    const body = block('FOLLOW_UP_OUTCOMES');
    const found = Object.fromEntries([...body.matchAll(/(\w+): \{ label: '([^']+)', contact: (true|false) \}/g)].map((m) => [m[1], { label: m[2], contact: m[3] === 'true' }]));
    expect(found).toEqual(FOLLOW_UP_OUTCOMES);
  });

  it('types and priorities match', () => {
    const types = [...block('FOLLOW_UP_TYPES').matchAll(/\['(\w+)', '[^']+'\]/g)].map((m) => m[1]);
    const priorities = [...block('FOLLOW_UP_PRIORITIES').matchAll(/\['(\w+)', '[^']+'\]/g)].map((m) => m[1]);
    expect(types).toEqual(FOLLOW_UP_TYPES);
    expect(priorities).toEqual(FOLLOW_UP_PRIORITIES);
  });

  it('every outcome offered for a task type exists, and each type offers at least one', () => {
    const body = block('OUTCOMES_BY_TYPE');
    for (const m of body.matchAll(/(\w+): \[([^\]]*)\]/g)) {
      const codes = [...m[2].matchAll(/'(\w+)'/g)].map((c) => c[1]);
      expect(codes.length, m[1]).toBeGreaterThan(0);
      for (const code of codes) expect(Object.keys(FOLLOW_UP_OUTCOMES), `${m[1]}: ${code}`).toContain(code);
    }
  });

  it('only genuine contact outcomes confirm contact; unknown or missing codes never do', () => {
    expect(Object.entries(FOLLOW_UP_OUTCOMES).filter(([, v]) => v.contact).map(([k]) => k).sort()).toEqual(['callback_requested', 'connected', 'interested', 'meeting_held', 'not_interested', 'replied']);
    for (const code of [undefined, null, '', 'unknown', 'no_answer', 'busy', 'message_sent', 'done']) expect(confirmsContact(code)).toBe(false);
  });
});
