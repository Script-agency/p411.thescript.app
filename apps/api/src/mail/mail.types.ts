export const MAIL_TYPES = ['email_verification', 'password_reset', 'room_invitation'] as const;

export type MailType = (typeof MAIL_TYPES)[number];

export const MAIL_DELIVERY_STATUSES = ['queued', 'retrying', 'sent', 'failed'] as const;

export type MailDeliveryStatus = (typeof MAIL_DELIVERY_STATUSES)[number];

export interface VerificationEmailPayload {
  to: string;
  displayName: string;
  token: string;
}

export interface PasswordResetEmailPayload {
  to: string;
  displayName: string;
  token: string;
}

export interface RoomInvitationEmailPayload {
  to: string;
  displayName: string;
  token: string;
  roomName?: string;
  inviterName?: string;
}
