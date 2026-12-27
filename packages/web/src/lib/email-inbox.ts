export interface EmailInboxItem {
  id: string;
  sender: string;
  subject: string;
  preview: string;
  body?: string;
  time: string;
  to?: string;
  cc?: string;
  redacted?: boolean;
  redactionNotice?: string | null;
}
