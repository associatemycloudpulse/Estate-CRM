import { useState } from 'react';
import { ReasonModal } from '@/components/forms/ReasonModal';
import { Modal } from '@/components/ui';
import { CompleteVisitModal } from '@/features/site-visits/components/CompleteVisitModal';
import { VisitFormModal } from '@/features/site-visits/components/VisitFormModal';
import {
  useCancelVisit,
  useCompleteVisit,
  useConfirmVisit,
  useCreateVisit,
  useNoShowVisit,
  useRescheduleVisit,
  useSaveVisitFeedback,
  useUpdateVisit,
} from '@/features/site-visits/hooks/useSiteVisits';

/**
 * One place for every site-visit dialog (schedule, reschedule, cancel, complete, no-show), shared by the
 * Site visits page and the lead detail card. `open(kind, visit?)` shows one; render `dialogs` once per page.
 * Confirming a visit needs no form, so it runs immediately and reports through `onMessage`.
 */
export function useVisitDialogs({ owners, lead, onMessage }) {
  const [dialog, setDialog] = useState(null); // { kind, visit }
  const create = useCreateVisit();
  const confirm = useConfirmVisit();
  const reschedule = useRescheduleVisit();
  const cancel = useCancelVisit();
  const noShow = useNoShowVisit();
  const complete = useCompleteVisit();
  const update = useUpdateVisit();
  const saveFeedback = useSaveVisitFeedback();
  const close = () => setDialog(null);

  async function open(kind, visit) {
    if (kind === 'confirm') {
      try {
        await confirm.mutateAsync(visit.id);
        onMessage?.(`${visit.visitCode} confirmed.`);
      } catch (error) {
        onMessage?.(error.message, 'danger');
      }
      return;
    }
    setDialog({ kind, visit });
  }

  const dialogs = (
    <>
      {dialog?.kind === 'create' ? (
        <VisitFormModal
          lead={lead}
          owners={owners}
          onClose={close}
          onSubmit={async (body) => {
            const res = await create.mutateAsync(body);
            close();
            onMessage?.(`Visit ${res.data.visitCode} scheduled.`);
          }}
        />
      ) : null}
      {dialog?.kind === 'reschedule' ? (
        <VisitFormModal
          mode="reschedule"
          visit={dialog.visit}
          onClose={close}
          onSubmit={async (body) => {
            await reschedule.mutateAsync({ id: dialog.visit.id, body });
            close();
            onMessage?.('Visit rescheduled.');
          }}
        />
      ) : null}
      {dialog?.kind === 'edit' ? (
        <VisitFormModal
          mode="edit"
          visit={dialog.visit}
          owners={owners}
          onClose={close}
          onSubmit={async (body) => {
            await update.mutateAsync({ id: dialog.visit.id, body });
            close();
            onMessage?.('Visit updated.');
          }}
        />
      ) : null}
      {dialog?.kind === 'feedback' ? (
        <CompleteVisitModal
          mode="feedback"
          visit={dialog.visit}
          onClose={close}
          onSubmit={async (body) => {
            await saveFeedback.mutateAsync({ id: dialog.visit.id, body });
            close();
            onMessage?.('Feedback saved.');
          }}
        />
      ) : null}
      {dialog?.kind === 'cancel' ? (
        <ReasonModal
          title={`Cancel ${dialog.visit.visitCode}?`}
          description="A cancelled visit cannot be reopened. Schedule a new visit instead."
          submitText="Cancel visit"
          onClose={close}
          onSubmit={async (reason) => {
            await cancel.mutateAsync({ id: dialog.visit.id, reason });
            close();
            onMessage?.('Visit cancelled.');
          }}
        />
      ) : null}
      {dialog?.kind === 'complete' ? (
        <CompleteVisitModal
          visit={dialog.visit}
          onClose={close}
          onSubmit={async (body) => {
            const res = await complete.mutateAsync({ id: dialog.visit.id, body });
            close();
            onMessage?.(res.data.warning ?? 'Visit completed.', res.data.warning ? 'danger' : 'success');
          }}
        />
      ) : null}
      {dialog?.kind === 'no-show' ? (
        <Modal
          open
          title={`Mark ${dialog.visit.visitCode} as no-show?`}
          description="Use this when the customer did not come. It cannot be undone."
          onClose={close}
          onSubmit={async () => {
            try {
              await noShow.mutateAsync(dialog.visit.id);
              onMessage?.('Marked as no-show.');
            } catch (error) {
              onMessage?.(error.message, 'danger');
            }
            close();
          }}
          submitText="Mark no-show"
        />
      ) : null}
    </>
  );

  return { open, dialogs };
}
