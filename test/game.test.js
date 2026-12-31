import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, HX, HY, BACK, R } from '../src/game.js';
import { LEVELS } from '../src/levels.js';

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function playing(random = () => 0.99) {
  const g = new Game(random);
  g.start();
  g.launch();
  return g;
}

test('面の配置はすべて 4行5列', () => {
  for (const level of LEVELS) for (const layer of level) {
    assert.equal(layer.length, 4);
    for (const row of layer) assert.match(row, /^[.12]{5}$/);
  }
});

test('ミスすると残りが減り、3回で終了する', () => {
  const g = new Game();
  g.start();
  for (const [lives, state] of [[2, 'serve'], [1, 'serve'], [0, 'over']]) {
    g.movePaddle(-9, -9);
    g.launch();
    Object.assign(g.balls[0], { x: 4, y: 3, z: -1, vx: 0, vy: 0, vz: 1 });
    for (let i = 0; i < 60 && g.state === 'play'; i++) g.step(1 / 60);
    assert.equal(g.lives, lives);
    assert.equal(g.state, state);
  }
});

test('パドルの当たった側へ跳ね返る', () => {
  const g = playing();
  g.movePaddle(0, 0);
  Object.assign(g.balls[0], { x: 1, y: -0.7, z: -0.5, vx: 0, vy: 0, vz: 1 });
  const events = g.step(1 / 60);
  assert.ok(events.some((e) => e.type === 'paddle'));
  const b = g.balls[0];
  assert.ok(b.vz < 0 && b.vx > 0 && b.vy < 0);
});

test('硬いブロックは2回で壊れ、連続破壊で得点が増える', () => {
  const g = playing();
  const [a, b] = g.blocks;
  a.hp = a.maxHp = 2;
  const events = [];
  g.damage(a, events);
  assert.equal(g.score, 0);
  g.damage(a, events);
  g.damage(b, events);
  assert.equal(g.score, 30);
  assert.deepEqual(events.map((e) => e.type), ['crack', 'break', 'break']);
});

test('アイテムの効果', () => {
  const g = playing();
  g.balls[0].z = -5;
  g.applyItem('multi');
  assert.equal(g.balls.length, 3);
  const w = g.paddle.w;
  g.applyItem('wide');
  assert.ok(g.paddle.w > w);
  g.wideTime = 0.001;
  g.step(1 / 60);
  assert.equal(g.paddle.w, w);
});

test('着地点の予測が実際の軌道と一致する', () => {
  const g = playing();
  g.blocks = [{ ...g.blocks[0], x: 99 }];
  const b = g.balls[0];
  Object.assign(b, { x: 2, y: 1, z: -13 });
  g.setDirection(b, 0.6, -0.5, 0.6);
  const p = g.landing(b);
  while (b.z < -R) g.advanceBall(b, 0.01, []);
  assert.ok(Math.hypot(b.x - p.x, b.y - p.y) < 0.1);
});

test('全面をクリアでき、ボールはコートの外に出ない', () => {
  const random = seeded(7);
  const g = new Game(random);
  g.start();
  for (let level = 0; level < LEVELS.length; level++) {
    assert.equal(g.level, level);
    g.launch();
    let aim = [0, 0];
    let t = 0;
    for (; g.state === 'play' && t < 600; t += 1 / 60) {
      const b = g.balls.filter((o) => o.vz > 0 && o.z <= -R).sort((p, q) => q.z - p.z)[0];
      if (b) {
        const p = g.landing(b);
        g.movePaddle(p.x + aim[0] * g.paddle.w * 0.45, p.y + aim[1] * g.paddle.h * 0.45);
      }
      const events = g.step(1 / 60);
      if (events.some((e) => e.type === 'paddle')) aim = [random() * 2 - 1, random() * 2 - 1];
      for (const o of g.balls) {
        if (o.z > -R) continue;
        assert.ok(Math.abs(o.x) <= HX && Math.abs(o.y) <= HY && o.z >= BACK);
        assert.ok(Math.abs(Math.hypot(o.vx, o.vy, o.vz) - 1) < 1e-6);
      }
      if (g.state === 'serve') g.launch();
    }
    assert.equal(g.state, 'clear', `${level + 1}面を${Math.round(t)}秒で終えられない`);
    console.log(`${level + 1}面: ${Math.round(t)}秒`);
    g.nextLevel();
  }
});
