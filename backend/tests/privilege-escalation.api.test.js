// Regression tests for the Part 18 security audit: people who manage users or roles must not be able to turn that
// permission into more access than they hold themselves (take over a stronger account, or widen a data scope).
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

let company;
let admin;
let manager; // user:manage + role:manage, own scope, no wildcard
let managerToken;

beforeAll(async () => {
  admin = await createCompanyAdmin('privEsc');
  company = admin.company;
  manager = await createLimitedUser(company, ['user:manage', 'user:view', 'role:manage', 'role:view', 'lead:view'], 'uman', { dataScope: 'own' });
  managerToken = await loginAs(app, manager);
});

describe('user management cannot out-rank the actor', () => {
  it('refuses to reset the password of, deactivate or revoke the sessions of a Company Admin', async () => {
    const id = admin.user._id.toString();
    const reset = await api('post', `/users/${id}/reset-password`, managerToken).send({ newPassword: 'Another@12345', password: 'Another@12345' });
    expect(reset.status).toBe(403);
    expect(reset.body.code).toBe('PRIVILEGE_ESCALATION');
    expect((await api('post', `/users/${id}/status`, managerToken).send({ status: 'inactive' })).status).toBe(403);
    expect((await api('post', `/users/${id}/sessions/revoke-all`, managerToken)).status).toBe(403);
  });

  it('may still manage someone whose access is no wider than their own', async () => {
    const peer = await createLimitedUser(company, ['lead:view'], 'peer', { dataScope: 'own' });
    const res = await api('post', `/users/${peer.user._id}/status`, managerToken).send({ status: 'inactive' });
    expect(res.status).toBe(200);
  });

  it('refuses to give someone a role with a wider data scope', async () => {
    const wide = await createLimitedUser(company, ['lead:view'], 'widerole', { dataScope: 'company' });
    const target = await createLimitedUser(company, ['lead:view'], 'target', { dataScope: 'own' });
    const res = await api('patch', `/users/${target.user._id}`, managerToken).send({ roleId: wide.role._id.toString() });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PRIVILEGE_ESCALATION');
  });
});

describe('role management cannot widen the actor’s own access', () => {
  it('refuses to create a role with a wider data scope or without the actor’s field masks', async () => {
    const wide = await api('post', '/roles', managerToken).send({ name: 'Wide Scope', permissions: ['lead:view'], dataScope: 'company' });
    expect(wide.status).toBe(403);
    const ok = await api('post', '/roles', managerToken).send({ name: 'Same Scope', permissions: ['lead:view'], dataScope: 'own' });
    expect(ok.status).toBe(201);
  });

  it('refuses to edit the role the actor holds', async () => {
    const res = await api('patch', `/roles/${manager.role._id}`, managerToken).send({ dataScope: 'company' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SELF_ACTION');
  });

  it('keeps a restricted actor from dropping the masked fields they have', async () => {
    const masked = await createLimitedUser(company, ['role:manage', 'role:view'], 'masked', { dataScope: 'own', restrictedFields: ['lead.phone'] });
    const token = await loginAs(app, masked);
    const res = await api('post', '/roles', token).send({ name: 'Unmasked', permissions: [], dataScope: 'own', restrictedFields: [] });
    expect(res.status).toBe(403);
  });
});
