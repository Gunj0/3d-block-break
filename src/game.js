import { LEVELS } from './levels.js';

// コートの内寸。x: ±HX、y: ±HY、z: BACK(奥の壁) 〜 0(パドル面)
export const HX = 5;
export const HY = 4;
export const BACK = -20;
export const R = 0.36;
export const BLOCK = { w: 2, h: 2, d: 1.5, gap: 0.12, front: -14 };

const LOST_Z = 4;
const MIN_DEPTH_RATIO = 0.5; // 横にばかり跳ねて進まなくなるのを防ぐ
const ITEM_TYPES = ['wide', 'multi', 'slow'];
const ITEM_SPEED = 6;
const ITEM_CHANCE = 0.2;
const EFFECT_SECONDS = 10;
const MAX_BALLS = 9;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 壁で折り返しながら進んだときの座標 */
function fold(p, limit) {
  const span = limit * 2;
  const m = (((p + limit) % (span * 2)) + span * 2) % (span * 2);
  return (m > span ? span * 2 - m : m) - limit;
}

/**
 * 状態: title → serve → play → (clear → serve …) → over
 * step() は、その間に起きた出来事の配列を返す。
 */
export class Game {
  constructor(random = Math.random) {
    this.random = random;
    this.state = 'title';
    this.paddle = { x: 0, y: 0, w: 2.6, h: 2 };
    this.reset();
  }

  reset() {
    this.score = 0;
    this.lives = 3;
    this.loadLevel(0);
  }

  start() {
    this.reset();
    this.state = 'serve';
  }

  nextLevel() {
    if (this.state !== 'clear') return;
    this.loadLevel(this.level + 1);
    this.state = 'serve';
  }

  loadLevel(level) {
    this.level = level;
    this.blocks = [];
    const layers = LEVELS[level % LEVELS.length];
    let id = 0;
    layers.forEach((rows, layer) => rows.forEach((row, r) => [...row].forEach((c, col) => {
      if (c === '.') return;
      this.blocks.push({
        id: id++, layer, hp: +c, maxHp: +c,
        x: (col - 2) * BLOCK.w,
        y: (1.5 - r) * BLOCK.h,
        z: BLOCK.front - (layer + 0.5) * BLOCK.d,
      });
    })));
    this.resetRally();
  }

  resetRally() {
    this.balls = [{ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }];
    this.items = [];
    this.wideTime = 0;
    this.slowTime = 0;
    this.combo = 0;
    this.speed = Math.min(20, 14 + this.level * 1.2);
    this.resizePaddle();
    this.holdBall();
  }

  resizePaddle() {
    const k = this.wideTime > 0 ? 1.45 : 1;
    this.paddle.w = 2.6 * k;
    this.paddle.h = 2 * k;
    this.movePaddle(this.paddle.x, this.paddle.y);
  }

  movePaddle(x, y) {
    const p = this.paddle;
    p.x = clamp(x, -HX + p.w / 2, HX - p.w / 2);
    p.y = clamp(y, -HY + p.h / 2, HY - p.h / 2);
    if (this.state === 'serve') this.holdBall();
  }

  holdBall() {
    Object.assign(this.balls[0], { x: this.paddle.x, y: this.paddle.y, z: -R });
  }

  launch() {
    if (this.state !== 'serve') return false;
    const a = this.random() * Math.PI * 2;
    this.setDirection(this.balls[0], Math.cos(a) * 0.25, Math.sin(a) * 0.25, -1);
    this.state = 'play';
    return true;
  }

  /** 速さを1に正規化する。奥行き方向の成分は一定以上を保つ */
  setDirection(b, x, y, z) {
    const len = Math.hypot(x, y, z);
    x /= len; y /= len; z /= len;
    if (Math.abs(z) < MIN_DEPTH_RATIO) {
      const k = Math.sqrt(1 - MIN_DEPTH_RATIO ** 2) / Math.hypot(x, y);
      x *= k; y *= k;
      z = (z < 0 ? -1 : 1) * MIN_DEPTH_RATIO;
    }
    b.vx = x; b.vy = y; b.vz = z;
  }

  step(dt) {
    if (this.state !== 'play') return [];
    const events = [];

    this.slowTime = Math.max(0, this.slowTime - dt);
    if (this.wideTime > 0) {
      this.wideTime = Math.max(0, this.wideTime - dt);
      if (this.wideTime === 0) this.resizePaddle();
    }

    const distance = this.speed * (this.slowTime > 0 ? 0.6 : 1) * dt;
    const steps = Math.max(1, Math.ceil(distance / 0.15));
    for (const b of [...this.balls]) {
      for (let i = 0; i < steps && !b.lost && this.state === 'play'; i++) {
        this.advanceBall(b, distance / steps, events);
      }
    }
    if (this.state === 'clear') return events;

    this.advanceItems(dt, events);

    this.balls = this.balls.filter((b) => !b.lost);
    if (this.balls.length === 0) {
      this.lives--;
      this.resetRally();
      this.state = this.lives > 0 ? 'serve' : 'over';
      if (this.state === 'serve') this.holdBall();
      events.push({ type: this.state === 'over' ? 'over' : 'miss' });
    }
    return events;
  }

  advanceBall(b, d, events) {
    const prevZ = b.z;
    b.x += b.vx * d;
    b.y += b.vy * d;
    b.z += b.vz * d;

    // パドル面を過ぎた球は枠の外へ飛んでいくだけ
    if (prevZ > -R) {
      if (b.z > LOST_Z) b.lost = true;
      return;
    }

    let wall = false;
    if (Math.abs(b.x) > HX - R) {
      b.x = Math.sign(b.x) * (HX - R);
      b.vx = -Math.sign(b.x) * Math.abs(b.vx);
      wall = true;
    }
    if (Math.abs(b.y) > HY - R) {
      b.y = Math.sign(b.y) * (HY - R);
      b.vy = -Math.sign(b.y) * Math.abs(b.vy);
      wall = true;
    }
    if (b.z < BACK + R) {
      b.z = BACK + R;
      b.vz = Math.abs(b.vz);
      wall = true;
    }
    if (wall) events.push({ type: 'wall', x: b.x, y: b.y, z: b.z });

    if (b.vz > 0 && b.z >= -R) this.hitPaddle(b, events);
    else this.hitBlocks(b, events);
  }

  touchesPaddle(o) {
    const p = this.paddle;
    return Math.abs(o.x - p.x) <= p.w / 2 + R * 0.7 && Math.abs(o.y - p.y) <= p.h / 2 + R * 0.7;
  }

  hitPaddle(b, events) {
    if (!this.touchesPaddle(b)) return;
    const p = this.paddle;
    const ox = clamp((b.x - p.x) / (p.w / 2), -1, 1);
    const oy = clamp((b.y - p.y) / (p.h / 2), -1, 1);
    b.z = -R - 1e-6;
    this.setDirection(b, ox * 0.75 + b.vx * 0.35, oy * 0.75 + b.vy * 0.35, -1);
    this.speed = Math.min(27, this.speed + 0.2);
    this.combo = 0;
    events.push({ type: 'paddle', x: b.x, y: b.y, z: b.z });
  }

  hitBlocks(b, events) {
    if (b.z - R > BLOCK.front) return;
    const hw = (BLOCK.w - BLOCK.gap) / 2;
    const hh = (BLOCK.h - BLOCK.gap) / 2;
    const hd = (BLOCK.d - BLOCK.gap) / 2;

    // 同時に触れた中で最も近い1個だけを処理する
    let hit = null;
    let best = R;
    for (const k of this.blocks) {
      const dx = b.x - clamp(b.x, k.x - hw, k.x + hw);
      const dy = b.y - clamp(b.y, k.y - hh, k.y + hh);
      const dz = b.z - clamp(b.z, k.z - hd, k.z + hd);
      const dist = Math.hypot(dx, dy, dz);
      if (dist < best) { best = dist; hit = { k, dx, dy, dz }; }
    }
    if (!hit) return;

    // 接触が最も深い軸で跳ね返す
    const { k, dx, dy, dz } = hit;
    const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
    if (az >= ax && az >= ay) {
      const s = Math.sign(dz) || -Math.sign(b.vz);
      b.vz = s * Math.abs(b.vz);
      b.z = k.z + s * (hd + R);
    } else if (ax >= ay) {
      const s = Math.sign(dx);
      b.vx = s * Math.abs(b.vx);
      b.x = clamp(k.x + s * (hw + R), -HX + R, HX - R);
    } else {
      const s = Math.sign(dy);
      b.vy = s * Math.abs(b.vy);
      b.y = clamp(k.y + s * (hh + R), -HY + R, HY - R);
    }
    this.damage(k, events);
  }

  damage(k, events) {
    if (--k.hp > 0) {
      events.push({ type: 'crack', block: k });
      return;
    }
    this.blocks.splice(this.blocks.indexOf(k), 1);
    this.combo++;
    const points = this.combo * 10;
    this.score += points;
    events.push({ type: 'break', block: k, points, combo: this.combo });

    if (this.blocks.length === 0) {
      this.state = 'clear';
      this.items = [];
      events.push({ type: 'clear' });
    } else if (this.random() < ITEM_CHANCE) {
      const kind = ITEM_TYPES[Math.floor(this.random() * ITEM_TYPES.length)];
      this.items.push({ kind, x: k.x, y: k.y, z: k.z });
    }
  }

  advanceItems(dt, events) {
    this.items = this.items.filter((it) => {
      const prevZ = it.z;
      it.z += ITEM_SPEED * dt;
      if (prevZ < 0 && it.z >= 0 && this.touchesPaddle(it)) {
        this.applyItem(it.kind);
        events.push({ type: 'item', kind: it.kind });
        return false;
      }
      return it.z < LOST_Z;
    });
  }

  applyItem(kind) {
    if (kind === 'wide') {
      this.wideTime = EFFECT_SECONDS;
      this.resizePaddle();
    } else if (kind === 'slow') {
      this.slowTime = EFFECT_SECONDS;
    } else {
      for (const b of this.balls.filter((o) => !o.lost && o.z <= -R)) {
        for (const s of [-1, 1]) {
          if (this.balls.length >= MAX_BALLS) return;
          const nb = { ...b };
          this.setDirection(nb, b.vx + s * 0.35, b.vy - s * 0.25, b.vz);
          this.balls.push(nb);
        }
      }
    }
  }

  /** 手前に向かう球がパドル面に届く位置。向かっていなければ null */
  landing(b) {
    if (b.vz <= 0 || b.z > -R) return null;
    const t = (-R - b.z) / b.vz;
    return { x: fold(b.x + b.vx * t, HX - R), y: fold(b.y + b.vy * t, HY - R) };
  }
}
