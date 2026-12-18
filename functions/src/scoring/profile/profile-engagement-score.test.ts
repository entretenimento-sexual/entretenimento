import assert from 'node:assert/strict';
import test from 'node:test';
import { calculatePublicProfileEngagementScore } from './profile-engagement-score';

const empty = {
  mediaCount: 0,
  photosCount: 0,
  videosCount: 0,
  viewsCount: 0,
  uniqueViewersCount: 0,
  reactionsCount: 0,
};

test('empty profile preserves zero engagement', () => {
  assert.equal(calculatePublicProfileEngagementScore(empty), 0);
});

test('individual components preserve historical weights', () => {
  assert.equal(calculatePublicProfileEngagementScore({ ...empty, mediaCount: 10 }), 20);
  assert.equal(calculatePublicProfileEngagementScore({ ...empty, mediaCount: 1, videosCount: 4 }), 10);
  assert.equal(calculatePublicProfileEngagementScore({ ...empty, viewsCount: 9999 }), 32);
  assert.equal(calculatePublicProfileEngagementScore({ ...empty, uniqueViewersCount: 9999 }), 24);
  assert.equal(calculatePublicProfileEngagementScore({ ...empty, reactionsCount: 999 }), 16);
});

test('saturated counters retain the historical cap', () => {
  assert.equal(calculatePublicProfileEngagementScore({
    mediaCount: 100, photosCount: 96, videosCount: 4,
    viewsCount: 100000, uniqueViewersCount: 100000, reactionsCount: 10000,
  }), 100);
});

test('partial engagement retains rounding and logarithmic scales', () => {
  assert.equal(calculatePublicProfileEngagementScore({
    mediaCount: 5, photosCount: 3, videosCount: 2,
    viewsCount: 99, uniqueViewersCount: 9, reactionsCount: 9,
  }), 41);
});

test('first photo and first video produce public points without audience', () => {
  assert.equal(calculatePublicProfileEngagementScore({
    ...empty, mediaCount: 1, photosCount: 1,
  }), 2);
  assert.equal(calculatePublicProfileEngagementScore({
    ...empty, mediaCount: 1, videosCount: 1,
  }), 4);
});
