import { useCallback } from "react";
import type { EmailInboxItem } from "../lib/email-inbox";
import { useI18n, type Translate } from "../lib/i18n";
import {
  useCalendarAgenda,
  type CalendarAgendaController,
} from "./use-calendar-agenda";
import { useEmailInbox, type EmailInboxController } from "./use-email-inbox";

export function buildEmailDiscussPrompt(
  t: Translate,
  item: EmailInboxItem,
): string {
  return t(
    "Help me review and discuss this email: {subject} (from {sender})\n\n{preview}",
    {
      subject: item.subject,
      sender: item.sender,
      preview: item.body || item.preview,
    },
  );
}

export function buildEmailDraftReplyPrompt(
  t: Translate,
  item: EmailInboxItem,
): string {
  return t(
    "Help me draft a reply to this email: {subject} (from {sender})\n\n{preview}",
    {
      subject: item.subject,
      sender: item.sender,
      preview: item.body || item.preview,
    },
  );
}

export interface DrawerEmailController {
  emailInbox: EmailInboxController;
  calendarAgenda: CalendarAgendaController;
  discussEmail: (item: EmailInboxItem) => void;
  draftReplyEmail: (item: EmailInboxItem) => void;
}

export function useDrawerEmail({
  enabled,
  onSendPrompt,
}: {
  enabled: boolean;
  onSendPrompt?: (prompt: string) => void;
}): DrawerEmailController {
  const { t } = useI18n();
  const emailInbox = useEmailInbox({ enabled });
  const calendarAgenda = useCalendarAgenda({ enabled });

  const discussEmail = useCallback(
    (item: EmailInboxItem) => {
      onSendPrompt?.(buildEmailDiscussPrompt(t, item));
    },
    [onSendPrompt, t],
  );

  const draftReplyEmail = useCallback(
    (item: EmailInboxItem) => {
      onSendPrompt?.(buildEmailDraftReplyPrompt(t, item));
    },
    [onSendPrompt, t],
  );

  return { emailInbox, calendarAgenda, discussEmail, draftReplyEmail };
}
