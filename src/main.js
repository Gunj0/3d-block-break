import { Game } from './game.js';
import { View } from './view.js';
import { playSound, setMuted, unlockSound } from './sound.js';

const $ = (id) => document.getElementById(id);
const canvas = $('court');
const ITEM_NAMES = { wide: 'パドル拡大', multi: 'ボール追加', slow: 'スロー' };
const BEST_KEY = '3d-block-break:best';
const KEY_SPEED = 13;

const game = new Game();
let view;
try {
  view = new View(canvas);
} catch (err) {
  $('note').textContent = 'WebGLを使えないため起動できません。ブラウザのハードウェアアクセラレーションを有効にしてください。';
  throw err;
}

let best = 0;
try { best = Number(localStorage.getItem(BEST_KEY)) || 0; } catch { /* 保存できない環境 */ }
let paused = false;
let muted = false;
let toastTimer = 0;
const keys = new Set();

function saveBest() {
  if (game.score <= best) return;
  best = game.score;
  try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* 保存できない環境 */ }
}

// ---- 画面表示 ----

function text(id, value) {
  const el = $(id);
  if (el.textContent !== value) el.textContent = value;
}

function updateHud() {
  text('score', String(game.score));
  text('best', String(Math.max(best, game.score)));
  text('level', String(game.level + 1));
  text('lives', String(game.lives));
  text('hint', game.state === 'serve' ? 'クリック、タップ、スペースで発射' : '');
  $('pause').disabled = game.state !== 'play' && game.state !== 'serve';
}

function showPanel(title, note, button) {
  $('title').textContent = title;
  $('note').textContent = note;
  $('go').textContent = button;
  $('go').hidden = false;
  $('guide').hidden = game.state !== 'title';
  $('panel').hidden = false;
  $('go').focus({ preventScroll: true });
}

function hidePanel() {
  $('panel').hidden = true;
  document.activeElement?.blur();
}

function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('on');
  toastTimer = 1.1;
}

// ---- 進行 ----

function setPaused(value) {
  if (value === paused || (game.state !== 'play' && game.state !== 'serve')) return;
  paused = value;
  keys.clear();
  if (paused) showPanel('一時停止中', `${game.level + 1}面、${game.score}点`, '再開');
  else hidePanel();
  $('pause').textContent = paused ? '再開' : '一時停止';
}

function proceed() {
  unlockSound();
  if (paused) return setPaused(false);
  if (game.state === 'clear') game.nextLevel();
  else if (game.state === 'title' || game.state === 'over') game.start();
  hidePanel();
}

function toggleMute() {
  muted = !muted;
  setMuted(muted);
  $('mute').textContent = muted ? '音を出す' : '消音';
}

function handle(e) {
  view.handle(e);
  playSound(e);
  if (e.type === 'break' && e.combo >= 3) toast(`${e.combo}連続 +${e.points}`);
  if (e.type === 'item') toast(ITEM_NAMES[e.kind]);
  if (e.type === 'miss') toast(`残り${game.lives}球`);
  if (e.type === 'clear') {
    saveBest();
    showPanel(`${game.level + 1}面クリア`, `${game.score}点。次はボールが少し速くなります。`, '次の面へ');
  }
  if (e.type === 'over') {
    const record = game.score > best;
    saveBest();
    showPanel('ゲームオーバー', record ? `${game.score}点。最高記録を更新しました。` : `${game.score}点。最高記録は${best}点です。`, 'もう一度');
  }
}

// ---- 入力 ----

$('go').addEventListener('click', proceed);
$('pause').addEventListener('click', () => { setPaused(!paused); if (!paused) $('pause').blur(); });
$('mute').addEventListener('click', () => { toggleMute(); $('mute').blur(); });

let drag = null;
const stage = $('stage');

stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#panel') || paused) return;
  unlockSound();
  if (e.pointerType === 'mouse') {
    if (e.button === 0) game.launch();
  } else if (!drag) {
    // 指でパドルが隠れないよう、触れた位置ではなく動かした量で操作する
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: game.paddle.x, py: game.paddle.y, moved: false };
    stage.setPointerCapture(e.pointerId);
  }
});

window.addEventListener('pointermove', (e) => {
  if (paused || !view.halfW) return;
  const box = canvas.getBoundingClientRect();
  if (e.pointerType === 'mouse') {
    const p = view.toCourt(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
    game.movePaddle(p.x, p.y);
  } else if (drag?.id === e.pointerId) {
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 10) drag.moved = true;
    const scale = ((view.halfW * 2) / box.width) * 1.4;
    game.movePaddle(drag.px + dx * scale, drag.py - dy * scale);
  }
});

function endDrag(e) {
  if (drag?.id !== e.pointerId) return;
  if (e.type === 'pointerup' && !drag.moved && !paused) game.launch();
  drag = null;
}
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);

const DIRECTIONS = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
  ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1],
};

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (DIRECTIONS[e.code]) {
    keys.add(e.code);
    e.preventDefault();
  } else if (e.repeat) {
    // 押しっぱなしで切り替えが繰り返されるのを防ぐ
  } else if (e.code === 'Space' && !e.target.closest?.('button')) {
    e.preventDefault();
    unlockSound();
    if (!paused) game.launch();
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    setPaused(!paused);
  } else if (e.code === 'KeyM') {
    toggleMute();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => { keys.clear(); setPaused(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

// ---- ループ ----

new ResizeObserver(() => {
  if (stage.clientWidth && stage.clientHeight) view.resize(stage.clientWidth, stage.clientHeight);
}).observe(stage);

function movePaddleByKeys(dt) {
  let x = 0, y = 0;
  for (const k of keys) { x += DIRECTIONS[k][0]; y += DIRECTIONS[k][1]; }
  if (x || y) game.movePaddle(game.paddle.x + x * KEY_SPEED * dt, game.paddle.y + y * KEY_SPEED * dt);
}

let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (!view.halfW) return;
  if (!paused) {
    movePaddleByKeys(dt);
    // 描画側のブロック一覧を先に揃えてから出来事を反映する
    view.syncBlocks(game.blocks);
    for (const e of game.step(dt)) handle(e);
    if (toastTimer > 0 && (toastTimer -= dt) <= 0) $('toast').classList.remove('on');
  }
  updateHud();
  view.render(game, paused ? 0 : dt);
}

showPanel('3Dブロック崩し', 'ボールを打ち返して、コートの奥のブロックを全部崩そう。', 'はじめる');
requestAnimationFrame(loop);
