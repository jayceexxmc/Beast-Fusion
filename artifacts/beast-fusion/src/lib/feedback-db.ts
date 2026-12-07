import { requireDb } from './beast-db';

export type FeedbackCategory = 'account' | 'bug' | 'content' | 'feature' | 'other';
export type FeedbackStatus = 'open' | 'in_progress' | 'answered' | 'closed';
export type FeedbackReply = {
  id: string; author_name: string; author_role: 'player' | 'admin'; body: string; created_at: string;
};
export type FeedbackTicket = {
  id: string; subject: string; category: FeedbackCategory; status: FeedbackStatus;
  player_name: string; created_at: string; updated_at: string; version: number;
  last_message: string | null; last_author_role: 'player' | 'admin' | null;
  unread: boolean; reply_count: number;
};
export type FeedbackPage = { tickets: FeedbackTicket[]; total: number; page: number; page_size: number; is_admin: boolean };
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const listFeedback = (mode: 'mine' | 'all', filter: FeedbackStatus | 'all', page = 0) =>
  rpc<FeedbackPage>('bf_feedback_list', { p_mode: mode, p_filter: filter, p_page: page });
export const getFeedbackThread = (id: string) =>
  rpc<{ ticket: FeedbackTicket; replies: FeedbackReply[] }>('bf_feedback_thread', { p_ticket: id });
export const createFeedback = (ticket: {
  id: string; subject: string; category: FeedbackCategory; body: string;
}) => rpc<{ ticket: FeedbackTicket }>('bf_feedback_create', { p_payload: ticket });
export const replyToFeedback = (ticket: string, request: string, body: string) =>
  rpc<{ ticket: FeedbackTicket; reply: FeedbackReply }>('bf_feedback_reply', {
    p_ticket: ticket, p_request: request, p_body: body,
  });
export const markFeedbackRead = (ticket: string) =>
  rpc<{ ok: boolean }>('bf_feedback_read', { p_ticket: ticket });
export const setFeedbackStatus = (ticket: string, version: number, status: FeedbackStatus) =>
  rpc<{ ticket: FeedbackTicket }>('bf_feedback_status', {
    p_ticket: ticket, p_version: version, p_status: status,
  });
