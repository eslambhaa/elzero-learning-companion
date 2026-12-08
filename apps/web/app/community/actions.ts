'use server';
import {
  changeCommunityAlias,
  joinCommunity,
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
