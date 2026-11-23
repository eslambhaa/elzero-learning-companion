'use server';
import { getLessonNote, saveLessonNote } from '../../api-client';

// The notes panel saves and reloads through these; the API decides the owner
// from the session token and validates the body.
export async function saveNote(key: string, body: unknown) {
  return saveLessonNote(key, body);
}
export async function reloadNote(key: string) {
  return getLessonNote(key);
}
