import { useState } from 'react';
import { CompleteFollowUpModal, EditOutcomeModal } from '@/features/follow-ups/components/CompleteFollowUpModal';
import { FollowUpFormModal } from '@/features/follow-ups/components/FollowUpFormModal';
import { CancelFollowUpModal, RescheduleModal } from '@/features/follow-ups/components/RescheduleAndCancelModals';
import {
  useCancelFollowUp,
  useCompleteFollowUp,
  useCreateFollowUp,
  useRescheduleFollowUp,
  useStartFollowUp,
  useUpdateFollowUp,
  useUpdateFollowUpOutcome,
} from '@/features/follow-ups/hooks/useFollowUps';

/**
 * One place for every task action, shared by the follow-up lists, the calendar, the task page and the lead card.
 * `open(kind, followUp?)`: 'create' | 'edit' | 'reschedule' | 'complete' | 'outcome' | 'cancel' show a dialog;
 * 'start' runs at once. Render the returned `dialogs` node somewhere on the page. `onMessage(text, variant)` reports results.
 */
export function useFollowUpDialogs({ lead, onMessage }) {
  const [dialog, setDialog] = useState(null); // { kind, followUp }
  const create = useCreateFollowUp();
  const update = useUpdateFollowUp();
  const reschedule = useRescheduleFollowUp();
  const complete = useCompleteFollowUp();
  const updateOutcome = useUpdateFollowUpOutcome();
  const cancel = useCancelFollowUp();
  const start = useStartFollowUp();
  const close = () => setDialog(null);

  async function startNow(followUp) {
    try {
      await start.mutateAsync(followUp.id);
      onMessage?.('Marked as in progress.');
    } catch (error) {
      onMessage?.(error.message, 'danger');
    }
  }

  const dialogs = (
    <>
      {dialog?.kind === 'create' ? (
        <FollowUpFormModal
          mode="create"
          lead={lead}
          onClose={close}
          onSubmit={async (body) => {
            await create.mutateAsync(body);
            close();
            onMessage?.('Follow-up scheduled.');
          }}
        />
      ) : null}
      {dialog?.kind === 'edit' ? (
        <FollowUpFormModal
          mode="edit"
          followUp={dialog.followUp}
          onClose={close}
          onSubmit={async (body) => {
            await update.mutateAsync({ id: dialog.followUp.id, body });
            close();
            onMessage?.('Follow-up updated.');
          }}
        />
      ) : null}
      {dialog?.kind === 'reschedule' ? (
        <RescheduleModal
          followUp={dialog.followUp}
          onClose={close}
          onSubmit={async (body) => {
            await reschedule.mutateAsync({ id: dialog.followUp.id, body });
            close();
            onMessage?.('Follow-up rescheduled.');
          }}
        />
      ) : null}
      {dialog?.kind === 'complete' ? (
        <CompleteFollowUpModal
          followUp={dialog.followUp}
          onClose={close}
          onSubmit={async (body) => {
            const res = await complete.mutateAsync({ id: dialog.followUp.id, body });
            close();
            const warning = res.data.nextWarning ?? res.data.next?.assignmentWarning;
            if (warning) onMessage?.(`Follow-up completed. ${warning}`, 'warning');
            else onMessage?.(res.data.next ? 'Follow-up completed and the next one is scheduled.' : 'Follow-up completed.');
          }}
        />
      ) : null}
      {dialog?.kind === 'outcome' ? (
        <EditOutcomeModal
          followUp={dialog.followUp}
          onClose={close}
          onSubmit={async (body) => {
            await updateOutcome.mutateAsync({ id: dialog.followUp.id, body });
            close();
            onMessage?.('Outcome updated.');
          }}
        />
      ) : null}
      {dialog?.kind === 'cancel' ? (
        <CancelFollowUpModal
          followUp={dialog.followUp}
          onClose={close}
          onSubmit={async (reason) => {
            try {
              await cancel.mutateAsync({ id: dialog.followUp.id, reason });
              onMessage?.('Follow-up cancelled.');
            } catch (error) {
              onMessage?.(error.message, 'danger');
            }
            close();
          }}
        />
      ) : null}
    </>
  );

  return {
    open: (kind, followUp) => (kind === 'start' ? startNow(followUp) : setDialog({ kind, followUp })),
    dialogs,
  };
}
