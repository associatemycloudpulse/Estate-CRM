import {
  BASELINE_STAGE_KEYS,
  DEFAULT_LOST_REASONS,
  DEFAULT_SOURCES,
  DEFAULT_STAGES,
  DEFAULT_STALLED_DAYS,
  LEAD_PRIORITIES,
  REQUIRED_FIELD_OPTIONS,
  ADDED_SOURCE_KEYS,
  STANDARD_SOURCE_KEYS,
} from '../../constants/lead.js';
import { sourceDetailConfig } from '../leads/lead-source-details.js';
import { LeadStageHistory } from '../leads/lead-stage-history.model.js';
import { optionsOf, serializeCustomFields } from './crm-options.service.js';
import { Company } from '../companies/company.model.js';
import { CompanySettings } from './company-settings.model.js';
import { Lead } from '../leads/lead.model.js';
import { LeadSource } from './lead-source.model.js';
import { User } from '../users/user.model.js';
import { Team } from '../teams/team.model.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';

const validation = (path, message) =>
  new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });

/** Creates the settings document and system lead sources if missing. Safe to run repeatedly. */
export async function ensureCompanyDefaults(companyId) {
  await CompanySettings.updateOne(
    { companyId },
    { $setOnInsert: { companyId, pipelineStages: DEFAULT_STAGES, lostReasons: DEFAULT_LOST_REASONS } },
    { upsert: true },
  );
  for (const source of DEFAULT_SOURCES) {
    await LeadSource.updateOne(
      { companyId, key: source.key },
      { $setOnInsert: { companyId, ...source, isSystem: true, active: true } },
      { upsert: true },
    );
  }
}

/**
 * Adds the newer sources (Meta Ads, Google Ads, Email, Other) to a company created before they existed. Only inserts missing
 * rows; nothing existing is changed. Pass `onlyKey` to add one source. Returns true when a row was added.
 */
export async function ensureStandardSources(companyId, onlyKey) {
  let added = false;
  for (const source of DEFAULT_SOURCES.filter((s) => ADDED_SOURCE_KEYS.includes(s.key) && (!onlyKey || s.key === onlyKey))) {
    const res = await LeadSource.updateOne({ companyId, key: source.key }, { $setOnInsert: { companyId, ...source, isSystem: true, active: true } }, { upsert: true });
    if (res.upsertedCount) added = true;
  }
  return added;
}

async function loadSettings(companyId) {
  let settings = await CompanySettings.findOne({ companyId });
  if (!settings) {
    await ensureCompanyDefaults(companyId);
    settings = await CompanySettings.findOne({ companyId });
  }
  return settings;
}

export function serializeSettings(settings, company) {
  return {
    company: company
      ? {
          name: company.name,
          legalName: company.legalName ?? null,
          address: { line1: company.address?.line1 ?? null, line2: company.address?.line2 ?? null, city: company.address?.city ?? null, state: company.address?.state ?? null, pincode: company.address?.pincode ?? null, country: company.address?.country ?? null },
          hasLogo: Boolean(company.logoMediaId),
          contact: {
            email: company.contact?.email ?? null,
            phone: company.contact?.phone ?? null,
            website: company.contact?.website ?? null,
          },
        }
      : undefined,
    general: { currency: settings.currency, timezone: settings.timezone, language: settings.language, dateFormat: settings.dateFormat ?? 'DD MMM YYYY' },
    notificationDefaults: { disabledGroups: settings.notificationDefaults?.disabledGroups ?? [] },
    pipelineStages: [...settings.pipelineStages].sort((a, b) => a.order - b.order).map((s) => ({
      key: s.key,
      name: s.name,
      order: s.order,
      color: s.color,
      category: s.category,
      active: s.active,
      requiredFields: s.requiredFields ?? [],
      allowedNext: s.allowedNext ?? [],
      stalledAfterDays: s.stalledAfterDays ?? null,
      baseline: BASELINE_STAGE_KEYS.includes(s.key),
    })),
    lostReasons: settings.lostReasons.map((r) => ({ key: r.key, label: r.label, active: r.active })),
    assignment: {
      mode: settings.assignment.mode,
      fallbackUserId: settings.assignment.fallbackUserId?.toString() ?? null,
      responseTargetMinutes: settings.assignment.responseTargetMinutes,
      acceptanceRequired: settings.assignment.acceptanceRequired,
      rules: {
        matchTeam: settings.assignment.rules?.matchTeam === true,
        matchTerritory: settings.assignment.rules?.matchTerritory === true,
        matchProject: settings.assignment.rules?.matchProject === true,
      },
    },
    followUp: {
      defaultReminderMinutesBefore: settings.followUp.defaultReminderMinutesBefore,
      escalationAfterOverdueCount: settings.followUp.escalationAfterOverdueCount,
    },
    booking: {
      wonTrigger: settings.booking.wonTrigger,
      reservationHoldHours: settings.booking.reservationHoldHours,
      discountApprovalThresholdPercent: settings.booking.discountApprovalThresholdPercent,
    },
    retention: { archivedLeadPurgeDays: settings.retention?.archivedLeadPurgeDays ?? null },
    updatedAt: settings.updatedAt,
  };
}

export async function getSettings(companyId) {
  const [settings, company] = await Promise.all([loadSettings(companyId), Company.findById(companyId)]);
  return serializeSettings(settings, company);
}

/** Non-sensitive lookups every lead screen needs (active stages, reasons, sources). */
export async function getLookups(companyId) {
  const settings = await loadSettings(companyId);
  if ((await LeadSource.countDocuments({ companyId, key: { $in: ADDED_SOURCE_KEYS } })) < ADDED_SOURCE_KEYS.length) await ensureStandardSources(companyId);
  const sources = await LeadSource.find({ companyId, active: true }).sort({ name: 1 });
  const teams = await Team.find({ companyId, status: 'active' }).sort({ name: 1 }).select('name');
  return {
    stages: [...settings.pipelineStages]
      .filter((s) => s.active)
      .sort((a, b) => a.order - b.order)
      .map((s) => ({
        key: s.key,
        name: s.name,
        color: s.color,
        category: s.category,
        order: s.order,
        allowedNext: s.allowedNext ?? [],
        stalledAfterDays: s.stalledAfterDays ?? null,
        requiredFields: s.requiredFields ?? [],
      })),
    lostReasons: settings.lostReasons.filter((r) => r.active).map((r) => ({ key: r.key, label: r.label })),
    // `standard` sources (WhatsApp, Email) are the only ones offered for a new lead; the other rows stay for integrations and historical leads.
    sources: sources.map((s) => ({ id: s._id.toString(), key: s.key, name: s.name, channel: s.channel, standard: STANDARD_SOURCE_KEYS.includes(s.key), ...sourceDetailConfig(s.key) })),
    teams: teams.map((t) => ({ id: t._id.toString(), name: t.name })),
    priorities: LEAD_PRIORITIES,
    // Labels the company chose (the keys above and the ones here are the same keys; see crm-options.service.js).
    priorityOptions: optionsOf(settings).priorities,
    propertyTypes: optionsOf(settings).propertyTypes.filter((o) => o.active),
    followUpTypes: optionsOf(settings).followUpTypes.filter((o) => o.active),
    customFields: serializeCustomFields(settings).filter((f) => f.active),
    requiredFieldOptions: REQUIRED_FIELD_OPTIONS,
    assignmentMode: settings.assignment.mode,
    currency: settings.currency,
    dateFormat: settings.dateFormat ?? 'DD MMM YYYY',
    timezone: settings.timezone,
  };
}

/** Raw (non-serialised) settings for other services, e.g. lead stage validation. */
export function getSettingsDocument(companyId) {
  return loadSettings(companyId);
}

export async function updateSettings({ req, body }) {
  const settings = await loadSettings(req.companyId);
  const company = await Company.findById(req.companyId);
  const before = serializeSettings(settings, company);

  if (body.company) {
    if (body.company.name !== undefined) company.name = body.company.name;
    if (body.company.legalName !== undefined) company.legalName = body.company.legalName ?? undefined;
    if (body.company.address) {
      for (const [key, value] of Object.entries(body.company.address)) company.set(`address.${key}`, value ?? undefined);
    }
    if (body.company.contact) {
      company.contact = { ...(company.contact?.toObject?.() ?? company.contact ?? {}), ...body.company.contact };
    }
    await company.save();
  }
  for (const section of ['general', 'followUp', 'booking', 'retention']) {
    if (!body[section]) continue;
    for (const [key, value] of Object.entries(body[section])) {
      if (section === 'general') settings[key] = value;
      else settings[section][key] = value;
    }
  }
  if (body.notificationDefaults?.disabledGroups) settings.set('notificationDefaults.disabledGroups', [...new Set(body.notificationDefaults.disabledGroups)]);
  if (body.assignment) {
    const { fallbackUserId, rules, ...rest } = body.assignment;
    if (rules) for (const [key, value] of Object.entries(rules)) settings.set(`assignment.rules.${key}`, value);
    if (fallbackUserId) {
      const user = await User.findOne({ _id: fallbackUserId, companyId: req.companyId, status: 'active' });
      if (!user) throw validation('assignment.fallbackUserId', 'Fallback user must be an active user in your company');
    }
    Object.assign(settings.assignment, rest);
    if (fallbackUserId !== undefined) settings.assignment.fallbackUserId = fallbackUserId ?? undefined;
  }
  await settings.save();

  const after = serializeSettings(settings, company);
  await writeAudit({
    req,
    action: 'settings.update',
    entityType: 'CompanySettings',
    entityId: settings._id,
    summary: 'Updated company settings',
    before,
    after,
  });
  if (before.assignment.mode !== after.assignment.mode) {
    await writeAudit({
      req,
      action: 'settings.assignment_mode_changed',
      entityType: 'CompanySettings',
      entityId: settings._id,
      summary: `Assignment mode changed to ${after.assignment.mode}`,
      meta: { from: before.assignment.mode, to: after.assignment.mode },
    });
  }
  return after;
}

function keyFrom(label, existing) {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'item';
  let key = base;
  let n = 2;
  while (existing.has(key)) {
    key = `${base}_${n}`;
    n += 1;
  }
  return key;
}

/**
 * Replaces the pipeline with the submitted ordered list.
 * Rules: existing stages cannot be removed (deactivate instead) or change key/category;
 * new stages are always `open`; the won/lost/cancelled stages stay active; at least one open stage stays active.
 * Each stage may also carry required lead fields, the stages a lead may move to next, and a stalled-after-days limit.
 */
export async function updatePipelineStages({ req, stages }) {
  const settings = await loadSettings(req.companyId);
  const before = serializeSettings(settings).pipelineStages;
  const current = new Map(settings.pipelineStages.map((s) => [s.key, s]));

  const submittedKeys = new Set(stages.filter((s) => s.key).map((s) => s.key));
  for (const key of current.keys()) {
    if (!submittedKeys.has(key)) {
      throw validation('stages', `Stage "${current.get(key).name}" cannot be removed. Deactivate it instead.`);
    }
  }
  if (submittedKeys.size !== stages.filter((s) => s.key).length) throw validation('stages', 'Duplicate stage keys');

  const names = new Set();
  const usedKeys = new Set(current.keys());
  const allowedFields = new Set(REQUIRED_FIELD_OPTIONS.map((f) => f.path));
  const checkRules = (input, index) => {
    for (const path of input.requiredFields ?? []) {
      if (!allowedFields.has(path)) throw validation(`stages.${index}.requiredFields`, `"${path}" cannot be required`);
    }
  };
  const next = stages.map((input, index) => {
    checkRules(input, index);
    const nameKey = input.name.trim().toLowerCase();
    if (names.has(nameKey)) throw validation(`stages.${index}.name`, `Duplicate stage name "${input.name}"`);
    names.add(nameKey);

    if (input.key) {
      const existing = current.get(input.key);
      if (!existing) throw validation(`stages.${index}.key`, `Unknown stage key "${input.key}"`);
      if (existing.category !== 'open' && input.active === false) {
        throw validation(`stages.${index}.active`, `The ${existing.category} stage must stay active`);
      }
      return {
        key: existing.key,
        category: existing.category,
        name: input.name.trim(),
        color: input.color ?? existing.color,
        active: input.active ?? existing.active,
        requiredFields: input.requiredFields ?? existing.requiredFields ?? [],
        allowedNext: input.allowedNext ?? existing.allowedNext ?? [],
        stalledAfterDays: existing.category === 'open' ? (input.stalledAfterDays !== undefined ? input.stalledAfterDays : (existing.stalledAfterDays ?? null)) : null,
        order: index,
      };
    }
    const key = keyFrom(input.name, usedKeys);
    usedKeys.add(key);
    return {
      key,
      category: 'open',
      name: input.name.trim(),
      color: input.color ?? '#64748b',
      active: input.active ?? true,
      requiredFields: input.requiredFields ?? [],
      allowedNext: input.allowedNext ?? [],
      stalledAfterDays: input.stalledAfterDays !== undefined ? input.stalledAfterDays : DEFAULT_STALLED_DAYS,
      order: index,
    };
  });

  // Transition rules may only point at manual-move stages that exist, never at the stage itself.
  const byKey = new Map(next.map((s) => [s.key, s]));
  next.forEach((stage, index) => {
    for (const key of stage.allowedNext) {
      const target = byKey.get(key);
      if (!target || key === stage.key) throw validation(`stages.${index}.allowedNext`, `"${key}" is not a stage this one can move to`);
      if (target.category === 'won' || target.category === 'cancelled') {
        throw validation(`stages.${index}.allowedNext`, `${target.name} is set automatically from the booking, so it cannot be a manual move`);
      }
    }
    stage.allowedNext = [...new Set(stage.allowedNext)];
  });

  if (!next.some((s) => s.category === 'open' && s.active)) {
    throw validation('stages', 'At least one open stage must stay active');
  }

  settings.pipelineStages = next;
  await settings.save();
  const after = serializeSettings(settings).pipelineStages;
  await writeAudit({
    req,
    action: 'settings.pipeline_updated',
    entityType: 'CompanySettings',
    entityId: settings._id,
    summary: 'Updated pipeline stages',
    before: { stages: before },
    after: { stages: after },
  });
  return after;
}

/**
 * Deletes a custom open stage. Baseline stages cannot be deleted (deactivate them). A stage that still holds leads
 * (archived ones included) can only be deleted by moving them to another active open stage in the same call; every
 * moved lead gets a history row, so nothing is lost. Other stages' transition rules that pointed here are cleaned up.
 */
export async function deletePipelineStage({ req, key, migrateToKey }) {
  const settings = await loadSettings(req.companyId);
  const stage = settings.pipelineStages.find((s) => s.key === key);
  if (!stage) throw new AppError('Stage not found', { status: 404, code: 'NOT_FOUND' });
  if (BASELINE_STAGE_KEYS.includes(stage.key) || stage.category !== 'open') {
    throw new AppError(`${stage.name} is a built-in stage and cannot be deleted. Deactivate it instead.`, { status: 409, code: 'STAGE_PROTECTED' });
  }
  const remaining = settings.pipelineStages.filter((s) => s.key !== key);
  if (!remaining.some((s) => s.category === 'open' && s.active)) throw validation('key', 'At least one open stage must stay active');

  const inUse = await Lead.countDocuments({ companyId: req.companyId, stageKey: key });
  let target = null;
  if (inUse) {
    if (!migrateToKey) {
      throw new AppError(`${stage.name} still holds ${inUse} lead(s). Choose a stage to move them to first.`, {
        status: 409,
        code: 'STAGE_IN_USE',
        details: { leads: inUse },
      });
    }
    target = remaining.find((s) => s.key === migrateToKey);
    if (!target || target.category !== 'open' || !target.active) throw validation('migrateToKey', 'Choose an active open stage');
  }

  let moved = 0;
  if (target) {
    const now = new Date();
    const leads = await Lead.find({ companyId: req.companyId, stageKey: key }).select('_id stageEnteredAt');
    await Lead.updateMany({ companyId: req.companyId, stageKey: key }, { $set: { stageKey: target.key, stageCategory: target.category, stageEnteredAt: now } });
    await LeadStageHistory.insertMany(
      leads.map((l) => ({
        companyId: req.companyId,
        leadId: l._id,
        fromStageKey: stage.key,
        fromStageName: stage.name,
        fromCategory: stage.category,
        toStageKey: target.key,
        toStageName: target.name,
        toCategory: target.category,
        via: 'stage_removed',
        note: `Stage "${stage.name}" was deleted`,
        durationMs: l.stageEnteredAt ? Math.max(0, now.getTime() - l.stageEnteredAt.getTime()) : undefined,
        actorId: req.user._id,
        actorName: req.user.name,
      })),
    );
    moved = leads.length;
  }

  const before = serializeSettings(settings).pipelineStages;
  settings.pipelineStages = remaining
    .sort((a, b) => a.order - b.order)
    .map((s, index) => {
      const plain = s.toObject();
      return { ...plain, order: index, allowedNext: (plain.allowedNext ?? []).filter((k) => k !== key) };
    });
  await settings.save();
  const after = serializeSettings(settings).pipelineStages;
  await writeAudit({
    req,
    action: 'settings.pipeline_stage_deleted',
    entityType: 'CompanySettings',
    entityId: settings._id,
    summary: `Deleted pipeline stage ${stage.name}${moved ? ` (moved ${moved} lead(s) to ${target.name})` : ''}`,
    before: { stages: before },
    after: { stages: after },
    meta: { moved },
  });
  return { stages: after, moved };
}

export async function updateLostReasons({ req, reasons }) {
  const settings = await loadSettings(req.companyId);
  const before = settings.lostReasons.map((r) => ({ key: r.key, label: r.label, active: r.active }));
  const current = new Map(settings.lostReasons.map((r) => [r.key, r]));

  const submitted = new Set(reasons.filter((r) => r.key).map((r) => r.key));
  for (const [key, reason] of current) {
    if (!submitted.has(key)) throw validation('reasons', `Reason "${reason.label}" cannot be removed. Deactivate it instead.`);
  }

  const labels = new Set();
  const usedKeys = new Set(current.keys());
  const next = reasons.map((input, index) => {
    const label = input.label.trim();
    if (labels.has(label.toLowerCase())) throw validation(`reasons.${index}.label`, `Duplicate reason "${label}"`);
    labels.add(label.toLowerCase());
    if (input.key) {
      if (!current.has(input.key)) throw validation(`reasons.${index}.key`, `Unknown reason key "${input.key}"`);
      return { key: input.key, label, active: input.active ?? true };
    }
    const key = keyFrom(label, usedKeys);
    usedKeys.add(key);
    return { key, label, active: input.active ?? true };
  });

  if (!next.some((r) => r.active)) throw validation('reasons', 'At least one lost reason must stay active');
  settings.lostReasons = next;
  await settings.save();
  await writeAudit({
    req,
    action: 'settings.lost_reasons_updated',
    entityType: 'CompanySettings',
    entityId: settings._id,
    summary: 'Updated lost reasons',
    before: { reasons: before },
    after: { reasons: next },
  });
  return next;
}

/** True when any lead in the company still points at this stage. */
export function isStageInUse(companyId, stageKey) {
  return Lead.exists({ companyId, stageKey });
}
