import { assertCan } from '../../helpers/permissions.helper.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { changeStage, setArchived, updateLead } from './leads.service.js';

const NEEDS = { archive: 'lead:archive', restore: 'lead:archive', stage: 'lead:update', priority: 'lead:update' };

/**
 * Runs one action over up to 100 leads. Each lead goes through the same single-lead service, so scope,
 * stage rules, archive rules, activity and audit entries are identical; a lead that cannot be changed is
 * reported in `failed` instead of failing the whole batch.
 */
export async function bulkUpdate({ req, body }) {
  assertCan(req, NEEDS[body.action]);
  const ids = [...new Set(body.leadIds)];
  const succeeded = [];
  const failed = [];

  for (const id of ids) {
    try {
      if (body.action === 'archive') await setArchived({ req, id, archived: true });
      else if (body.action === 'restore') await setArchived({ req, id, archived: false });
      else if (body.action === 'stage') {
        await changeStage({ req, id, body: { stageKey: body.stageKey, lostReasonKey: body.lostReasonKey, lostNote: body.lostNote }, via: 'bulk' });
      } else await updateLead({ req, id, body: { priority: body.priority } });
      succeeded.push(id);
    } catch (error) {
      failed.push({ id, code: error.code ?? 'ERROR', message: error.message });
    }
  }

  await writeAudit({
    req,
    action: 'lead.bulk_update',
    entityType: 'Lead',
    summary: `Bulk ${body.action}: ${succeeded.length} done, ${failed.length} skipped`,
    meta: { action: body.action, requested: ids.length, succeeded: succeeded.length, failed: failed.length },
  });
  return { action: body.action, requested: ids.length, succeeded, failed };
}
