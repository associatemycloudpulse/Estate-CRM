// The admin app keeps its own copy of the requirable lead fields and the stage-change sources. A drift would offer a field
// the server refuses, or show an unknown source in the stage history.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { REQUIRED_FIELD_OPTIONS, STAGE_CHANGE_VIA } from '../src/constants/lead.js';

const adminFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../admin/src/features/leads/leadFormat.js');
const admin = fs.readFileSync(adminFile, 'utf8');

describe('admin and backend agree on the pipeline vocabulary', () => {
  it('requirable lead fields: same paths, same labels, same order', () => {
    const start = admin.indexOf('export const REQUIRED_FIELD_OPTIONS');
    const body = admin.slice(start, admin.indexOf('\n];', start));
    const found = [...body.matchAll(/\['([\w.]+)', '([^']+)'\]/g)].map((m) => ({ path: m[1], label: m[2] }));
    expect(found).toEqual(REQUIRED_FIELD_OPTIONS);
  });

  it('every way a stage can change has a label in the stage history', () => {
    const start = admin.indexOf('export const STAGE_VIA_LABELS');
    const body = admin.slice(start, admin.indexOf('\n};', start));
    const keys = [...body.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]);
    expect([...keys].sort()).toEqual([...STAGE_CHANGE_VIA].sort());
  });
});
