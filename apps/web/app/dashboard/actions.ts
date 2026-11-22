'use server';
import { getReleaseComparison, getReleaseHistory } from '../api-client';
export async function history(before: string | null) {
  return getReleaseHistory(before);
}
export async function comparison(prior: string, current: string) {
  return getReleaseComparison(prior, current);
}
