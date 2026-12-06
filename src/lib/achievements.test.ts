import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAchievements } from './achievements';

const base = { history: [], totalAnswered: 0, currentStreak: 0, longestStreak: 0, topics: [] };
const get = (list: ReturnType<typeof computeAchievements>, id: string) => list.find(a => a.id === id)!;

test('sin actividad no hay logros desbloqueados', () => {
  assert.equal(computeAchievements(base).filter(a => a.unlocked).length, 0);
});

test('los logros por número desbloquean en el umbral y limitan el progreso', () => {
  const list = computeAchievements({ ...base, totalAnswered: 700, longestStreak: 7 });
  assert.equal(get(list, 'q-100').unlocked, true);
  assert.equal(get(list, 'q-500').unlocked, true);
  assert.equal(get(list, 'q-1000').unlocked, false);
  assert.deepEqual(get(list, 'q-1000').progress, { current: 700, goal: 1000 });
  assert.deepEqual(get(list, 'q-100').progress, { current: 100, goal: 100 });
  assert.equal(get(list, 'streak-7').unlocked, true);
  assert.equal(get(list, 'streak-14').unlocked, false);
});

test('logros de nota: aprobado, holgura y perfecto', () => {
  const list = computeAchievements({ ...base, history: [{ score: 50, pass_mark: 50 }, { score: 100, pass_mark: 50 }] });
  assert.equal(get(list, 'first-pass').unlocked, true);
  assert.equal(get(list, 'strong').unlocked, true);
  assert.equal(get(list, 'perfect').unlocked, true);
  const low = computeAchievements({ ...base, history: [{ score: 40, pass_mark: 50 }] });
  assert.equal(get(low, 'first-pass').unlocked, false);
});

test('dominar un tema exige 30 respuestas y 75 %', () => {
  assert.equal(get(computeAchievements({ ...base, topics: [{ accuracy: 80, answers: 29 }] }), 'topic-master').unlocked, false);
  assert.equal(get(computeAchievements({ ...base, topics: [{ accuracy: 80, answers: 30 }] }), 'topic-master').unlocked, true);
});
