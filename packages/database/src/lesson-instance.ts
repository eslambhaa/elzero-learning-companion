import { createHash } from 'node:crypto';

// #187 item 3: an opaque mark of one published lesson item. A lesson key can be
// reused by a new publication, so the lesson read hands this out and the
// completion write compares it, without the item id ever leaving the server.
export const lessonInstancePattern = /^[0-9a-f]{32}$/;

export function lessonInstance(itemId: string): string {
  return createHash('sha256')
    .update(`elzero-lesson-instance:${itemId}`)
    .digest('hex')
    .slice(0, 32);
}
