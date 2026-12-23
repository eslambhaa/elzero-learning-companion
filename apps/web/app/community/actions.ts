'use server';
import {
  aliasSchema,
  friendChallengeKeys,
  reportReasons,
  type FriendChallengesResponse,
  type FriendsResponse,
  type MemberSearchResponse,
  type ReportReason,
} from '@elzero/shared';
import {
  acceptFriendChallenge,
  answerFriendRequest,
  blockMember,
  cancelFriendChallenge,
  cancelFriendRequest,
  changeCommunityAlias,
  declineFriendChallenge,
  findCommunityMember,
  getFriendChallenges,
  getFriends,
  joinCommunity,
  publishShowcase,
  removeFriend,
  reportMember,
  reportShowcaseEntry,
  sendFriendChallenge,
  sendFriendRequest,
  unblockMember,
  unpublishShowcase,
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
// A fresh read of the lists after a request, answer or cancel; null when it
// fails (the view then reloads the page).
export async function loadFriendsAction(): Promise<FriendsResponse | null> {
  const result = await getFriends();
  return result.ok && result.data ? result.data : null;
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
  return errorOf(
    await reportMember(target, reason as ReportReason, noteOf(details)),
  );
}
// Pasted text often holds tabs and invisible characters, which the API
// refuses: a tab becomes a space, and other control characters (except line
// breaks) and format characters (bidi, zero-width) are dropped.
function noteOf(details: unknown) {
  const note =
    typeof details === 'string'
      ? details
          .replace(/\t/g, ' ')
          .replace(/(?![\n\r])[\p{Cc}\p{Cf}]/gu, '')
          .trim()
      : '';
  return note || undefined;
}

// Project showcase (#124). The API checks that the submission is the
// learner's own passed project, and any hold or removal by a moderator; a
// malformed id cannot name anything, so it is answered without a request.
const uuidOf = (value: unknown) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : null;
export async function publishShowcaseAction(submissionId: unknown) {
  const id = uuidOf(submissionId);
  if (!id) return 'showcase_not_eligible';
  return errorOf(await publishShowcase(id));
}
// Works in any state, also while suspended (owner Q3).
export async function unpublishShowcaseAction(entryId: unknown) {
  const id = uuidOf(entryId);
  if (!id) return 'showcase_entry_not_found';
  return errorOf(await unpublishShowcase(id));
}
export async function reportShowcaseAction(
  entryId: unknown,
  reason: unknown,
  details: unknown,
) {
  const id = uuidOf(entryId);
  if (!id) return 'showcase_entry_not_found';
  if (!reportReasons.includes(reason as ReportReason)) return 'failed';
  return errorOf(
    await reportShowcaseEntry(id, reason as ReportReason, noteOf(details)),
  );
}

// Friend challenges (#123). Only the friend's alias and a known challenge key
// are sent; a challenge id that is not well formed cannot exist, so it is
// answered like an unknown one, with no request.
const challengeIdOf = (value: unknown) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;
// A fresh read of the challenges after an action; null when it fails (the
// view then reloads the page).
export async function loadChallengesAction(): Promise<FriendChallengesResponse | null> {
  const result = await getFriendChallenges();
  return result.ok && result.data ? result.data : null;
}
export async function challengeAction(alias: unknown, key: unknown) {
  const target = aliasOf(alias);
  if (!target) return 'member_not_found';
  if (typeof key !== 'string' || !friendChallengeKeys.includes(key))
    return 'failed';
  return errorOf(await sendFriendChallenge(target, key));
}
export async function acceptChallengeAction(id: unknown) {
  const challenge = challengeIdOf(id);
  if (!challenge) return 'challenge_not_found';
  return errorOf(await acceptFriendChallenge(challenge));
}
export async function declineChallengeAction(id: unknown) {
  const challenge = challengeIdOf(id);
  if (!challenge) return 'challenge_not_found';
  return errorOf(await declineFriendChallenge(challenge));
}
export async function cancelChallengeAction(id: unknown) {
  const challenge = challengeIdOf(id);
  if (!challenge) return 'challenge_not_found';
  return errorOf(await cancelFriendChallenge(challenge));
}
