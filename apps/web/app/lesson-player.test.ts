import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lessonHref,
  localizedTitle,
  playerView,
  watchUrl,
} from './lesson-player';

const ok = {
  hasVideo: true,
  scriptFailed: false,
  timedOut: false,
  playerError: false,
  offline: false,
};

test('the player is chosen when nothing has failed', () => {
  assert.equal(playerView(ok), 'player');
});

test('unavailable is chosen without a video, on script failure, timeout, player error or offline', () => {
  for (const change of [
    { hasVideo: false },
    { scriptFailed: true },
    { timedOut: true },
    { playerError: true },
    { offline: true },
  ]) {
    assert.equal(playerView({ ...ok, ...change }), 'unavailable');
  }
});

test('the watch link uses the 1-based index', () => {
  assert.equal(
    watchUrl('PLabc_def-123', 7),
    'https://www.youtube.com/watch?list=PLabc_def-123&index=7',
  );
});

test('lesson links point to the learn route', () => {
  assert.equal(lessonHref('html.lesson-07'), '/learn/html.lesson-07');
});

test('titles fall back to the other language', () => {
  const both = { titleAr: 'عربي', titleEn: 'English' };
  assert.equal(localizedTitle(both, 'ar'), 'عربي');
  assert.equal(localizedTitle(both, 'en'), 'English');
  assert.equal(
    localizedTitle({ titleAr: null, titleEn: 'English' }, 'ar'),
    'English',
  );
  assert.equal(
    localizedTitle({ titleAr: 'عربي', titleEn: null }, 'en'),
    'عربي',
  );
});
