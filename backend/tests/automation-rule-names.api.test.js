// Two live automation rules never share a name; an archived rule frees its name.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AutomationRule } from '../src/modules/automation/automation-rule.model.js';
import { bearer, createCompanyAdmin, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const rule = (name) => ({ name, trigger: { event: 'lead.created' }, actions: [{ type: 'notify_agent' }] });

let token;
let other;

beforeAll(async () => {
  await AutomationRule.init(); // fails here if the database refuses the index
  token = await loginAs(app, await createCompanyAdmin('ruleNamesA'));
  other = await loginAs(app, await createCompanyAdmin('ruleNamesB'));
});

describe('automation rule names', () => {
  it('refuses a second live rule with the same name', async () => {
    expect((await api('post', '/automation/rules', token).send(rule('Welcome call'))).status).toBe(201);
    const again = await api('post', '/automation/rules', token).send(rule('Welcome call'));
    expect(again.status).toBe(422);
    expect(again.body.details[0]).toMatchObject({ path: 'name', message: 'A rule with this name already exists' });
  });

  it('creates only one rule when two requests arrive together', async () => {
    const results = await Promise.all([1, 2, 3].map(() => api('post', '/automation/rules', token).send(rule('Together'))));
    expect(results.map((r) => r.status).sort()).toEqual([201, 422, 422]);
  });

  it('allows the same name in another company', async () => {
    expect((await api('post', '/automation/rules', other).send(rule('Welcome call'))).status).toBe(201);
  });

  it('frees the name when the rule is archived, again and again', async () => {
    for (let i = 0; i < 2; i += 1) {
      const made = await api('post', '/automation/rules', token).send(rule('Seasonal'));
      expect(made.status).toBe(201);
      expect((await api('delete', `/automation/rules/${made.body.data.id}`, token)).status).toBeLessThan(300);
    }
    expect((await api('post', '/automation/rules', token).send(rule('Seasonal'))).status).toBe(201);
  });
});
