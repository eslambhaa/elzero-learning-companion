'use server';
import {
  aliasSchema,
  reportReasons,
  type MemberSearchResponse,
  type ReportReason,
} from '@elzero/shared';
import {
  answerFriendRequest,
  blockMember,
  cancelFriendRequest,
  changeCommunityAlias,
  findCommunityMember,
  joinCommunity,
  removeFriend,
  reportMember,
  sendFriendRequest,
  unblockMember,
  withdrawCommunity,
} from '../api-client';

// The API decides the learner from the session token, checks the 50% gate
// and the alias rules; these only forward the learner's explicit choices.
const errorOf = (result: { ok: boolean; error?: string }) =>
  result.ok ? null : (result.error ?? 'failed');

export async function joinAction(alias: unknown) {
  if (typeof alias !== 'string') return 'invalid_alias';
  return errorOf(await joinCommunity(alias));
}
export async function aliasAction(alias: unknown) {
  if (typeof alias !== 'string') return 'invalid_alias';
  return errorOf(await changeCommunityAlias(alias));
}
export async function withdrawAction() {
  return errorOf(await withdrawCommunity());
}

// Friends, blocks and reports (#34). An alias that is not well formed cannot
// belong to anyone, so a search answers it like an unknown alias.
const aliasOf = (value: unknown) => {
  const parsed = aliasSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};
const requestIdOf = (value: unknown) =>
  typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value : null;

export async function findMemberAction(
  alias: unknown,
): Promise<{ member: MemberSearchResponse | null } | { error: string }> {
  const target = aliasOf(alias);
  if (!target) return { member: null };
  const result = await findCommunityMember(target);
  if (result.ok) return { member: result.data };
  if (result.error === 'member_not_found') return { member: null };
  return { error: result.error };
}
export async function requestFriendAction(alias: unknown) {
  const target = aliasOf(alias);
  if (!target) return 'member_not_found';
  return errorOf(await sendFriendRequest(target));
}
export async function acceptRequestAction(id: unknown) {
  const request = requestIdOf(id);
  if (!request) return 'request_not_found';
  return errorOf(await answerFriendRequest(request, true));
}
export async function declineRequestAction(id: unknown) {
  const request = requestIdOf(id);
  if (!request) return 'request_not_found';
  return errorOf(await answerFriendRequest(request, false));
}
export async function cancelRequestAction(id: unknown) {
  const request = requestIdOf(id);
  if (!request) return 'request_not_found';
  return errorOf(await cancelFriendRequest(request));
}
export async function removeFriendAction(alias: unknown) {
  const target = aliasOf(alias);
  if (!target) return 'member_not_found';
  return errorOf(await removeFriend(target));
}
export async function blockAction(alias: unknown) {
  const target = aliasOf(alias);
  if (!target) return 'member_not_found';
  return errorOf(await blockMember(target));
}
export async function unblockAction(alias: unknown) {
  const target = aliasOf(alias);
  if (!target) return 'member_not_found';
  return errorOf(await unblockMember(target));
}
export async function reportAction(
  alias: unknown,
  reason: unknown,
  details: unknown,
) {
  const target = aliasOf(alias);
  if (!target) return 'member_not_found';
  if (!reportReasons.includes(reason as ReportReason)) return 'failed';
  const note = typeof details === 'string' ? details.trim() : '';
  return errorOf(
    await reportMember(target, reason as ReportReason, note || undefined),
  );
}
