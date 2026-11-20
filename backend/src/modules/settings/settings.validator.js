// Validation for company settings. Section objects are all optional so a screen can save just its own tab.
import { z } from 'zod';
import { ASSIGNMENT_MODES, SOURCE_CHANNELS } from '../../constants/lead.js';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #1a2b3c');
const optionalText = (max) => z.union([z.string().trim().max(max), z.null()]);

/** Uses the runtime's IANA database, so only real timezones (e.g. Asia/Kolkata) pass. */
function isValidTimezone(value) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const updateSettingsBody = z
  .object({
    company: z
      .object({
        name: z.string().trim().min(2).max(120),
        legalName: optionalText(160),
        address: z
          .object({ line1: optionalText(160), line2: optionalText(160), city: optionalText(80), state: optionalText(80), pincode: optionalText(12), country: optionalText(80) })
          .partial(),
        contact: z
          .object({
            email: z.union([z.string().trim().email(), z.literal(''), z.null()]),
            phone: optionalText(30),
            website: optionalText(200),
          })
          .partial(),
      })
      .partial(),
    general: z
      .object({
        currency: z.string().trim().length(3, 'Use a 3-letter ISO code').toUpperCase(),
        timezone: z.string().trim().refine(isValidTimezone, 'Unknown timezone'),
        language: z.string().trim().min(2).max(10),
        dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD MMM YYYY']),
      })
      .partial(),
    notificationDefaults: z.object({ disabledGroups: z.array(z.string().trim().min(1).max(40)).max(30) }).partial(),
    assignment: z
      .object({
        mode: z.enum(ASSIGNMENT_MODES),
        fallbackUserId: z.union([objectId, z.null()]),
        responseTargetMinutes: z.number().int().min(5).max(10080),
        acceptanceRequired: z.boolean(),
        rules: z.object({ matchTeam: z.boolean(), matchTerritory: z.boolean(), matchProject: z.boolean() }).partial(),
      })
      .partial(),
    followUp: z
      .object({
        defaultReminderMinutesBefore: z.number().int().min(0).max(10080),
        escalationAfterOverdueCount: z.number().int().min(0).max(100),
      })
      .partial(),
    booking: z
      .object({
        reservationHoldHours: z.number().int().min(1).max(720),
        discountApprovalThresholdPercent: z.number().min(0).max(100),
      })
      .partial(),
    retention: z.object({ archivedLeadPurgeDays: z.union([z.number().int().min(30).max(3650), z.null()]) }).partial(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

/** The whole ordered stage list. Existing stages are matched by `key`; entries without a key are new open stages. */
export const pipelineStagesBody = z.object({
  stages: z
    .array(
      z.object({
        key: blankToUndefined(z.string().trim().min(1).max(60).optional()),
        name: z.string().trim().min(2).max(60),
        color: hexColor.optional(),
        active: z.boolean().optional(),
        requiredFields: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
        allowedNext: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
        stalledAfterDays: z.union([z.number().int().min(1).max(365), z.null()]).optional(),
      }),
    )
    .min(4)
    .max(30),
});

export const deleteStageBody = z.object({
  migrateToKey: blankToUndefined(z.string().trim().min(1).max(60).optional()),
});

export const lostReasonsBody = z.object({
  reasons: z
    .array(
      z.object({
        key: blankToUndefined(z.string().trim().min(1).max(60).optional()),
        label: z.string().trim().min(2).max(80),
        active: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(40),
});

export const createSourceBody = z.object({
  name: z.string().trim().min(2).max(60),
  channel: z.enum(SOURCE_CHANNELS),
});

export const updateSourceBody = z
  .object({
    name: z.string().trim().min(2).max(60),
    channel: z.enum(SOURCE_CHANNELS),
    active: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

const branchFields = {
  name: z.string().trim().min(2).max(80),
  code: z.union([z.string().trim().max(12), z.null()]),
  city: z.string().trim().min(2).max(80),
  address: optionalText(200),
  phone: optionalText(30),
  managerId: z.union([objectId, z.null()]),
  status: z.enum(['active', 'inactive']),
};
export const createBranchBody = z.object(branchFields).partial({ code: true, address: true, phone: true, managerId: true, status: true });
export const updateBranchBody = z.object(branchFields).partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const optionKindParams = z.object({ kind: z.enum(['priorities', 'property-types', 'follow-up-types']) });
export const crmOptionsBody = z.object({
  items: z
    .array(z.object({ key: z.string().trim().min(1).max(40), label: z.string().trim().min(1).max(40), color: hexColor.optional(), active: z.boolean().optional() }).strict())
    .min(1)
    .max(20),
});
export const customFieldsBody = z.object({
  fields: z
    .array(
      z
        .object({
          key: z.string().trim().max(40).optional(),
          label: z.string().trim().min(2).max(60),
          type: z.enum(['text', 'number', 'date', 'select', 'multiselect', 'boolean']),
          options: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
          required: z.boolean().optional(),
          active: z.boolean().optional(),
          order: z.number().optional(), // sent back by the editor; the order is the position in the list
        })
        .strict(),
    )
    .max(30),
});
