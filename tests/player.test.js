// 玩家（src/game/player.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { STATE } from '../src/game/judge.js';
import { Player } from '../src/game/player.js';

/** 假的輸入來源：read() 回傳固定的值 */
function fakeInput(value) {
  return { value, read() { return this.value; } };
}
const blowOn = { breath: 100, pitch: 0.5, active: true };
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('update 記錄亮區段並更新狀態', () => {
  const notes = [{ start: 1, end: 2, pitch: 0.5 }];
  const p = new Player(0, fakeInput(blowOn));
  p.reset(1);
  p.update(notes, 0.95, 1.05, CONFIG);
  assert.equal(p.state, STATE.HIT);
  assert.equal(p.lit[0].length, 1);
  assert.ok(near(p.lit[0][0][0], 1) && near(p.lit[0][0][1], 1.05));
  assert.deepEqual(p.last, blowOn);
});

test('long gap credits at most maxDt', () => {
  const notes = [{ start: 0, end: 10, pitch: 0.5 }];
  const p = new Player(0, fakeInput(blowOn));
  p.reset(1);
  p.update(notes, 0, 5, CONFIG);
  assert.equal(p.lit[0].length, 1);
  assert.ok(near(p.lit[0][0][0], 4.9) && near(p.lit[0][0][1], 5));
});

test('reset clears previous game', () => {
  const notes = [{ start: 0, end: 1, pitch: 0.5 }];
  const p = new Player(0, fakeInput(blowOn));
  p.reset(1);
  p.update(notes, 0, 0.05, CONFIG);
  p.reset(1);
  assert.deepEqual(p.lit, [[]]);
  assert.equal(p.state, STATE.IDLE);
  assert.equal(p.hitRate(notes), 0);
});

test('setInput 之後改讀新的輸入來源', () => {
  const notes = [{ start: 0, end: 1, pitch: 0.5 }];
  const p = new Player(1, fakeInput(blowOn));
  p.reset(1);
  p.setInput(fakeInput({ ...blowOn, breath: 0 }));
  p.update(notes, 0, 0.05, CONFIG);
  assert.equal(p.state, STATE.MISS);
});

test('hitRate 照亮的長度計算', () => {
  const notes = [{ start: 0, end: 1, pitch: 0.5 }];
  const p = new Player(0, fakeInput(blowOn));
  p.reset(1);
  p.update(notes, 0, 0.05, CONFIG);
  assert.ok(near(p.hitRate(notes), 0.05));
});
