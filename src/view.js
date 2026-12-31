import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { HX, HY, BACK, R, BLOCK } from './game.js';

const CAMERA_Z = 11;
const MARGIN = 0.35;
const DEBRIS = 240;
const INK = 0x24140f;
const LAYER_COLORS = [0xf5b81c, 0xe8482b, 0x2468c9];
const HARD_COLORS = [0xa87400, 0x8f1f10, 0x123a7c];

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  for (let i = 0; i < 10; i++) {
    for (let j = 0; j < 4; j++) {
      const n = Math.sin(i * 12.9 + j * 78.2) * 0.5 + 0.5;
      const y = ((j + (i % 2) / 2) * 128) % 512;
      g.fillStyle = `hsl(${31 + n * 4} ${56 + n * 8}% ${62 + n * 9}%)`;
      g.fillRect(i * 51.2, y, 52, 128);
      g.fillRect(i * 51.2, y - 512, 52, 128);
      g.fillStyle = 'rgba(90,45,15,.35)';
      g.fillRect(i * 51.2, y, 51.2, 1.5);
    }
    g.fillStyle = 'rgba(90,45,15,.35)';
    g.fillRect(i * 51.2, 0, 1.5, 512);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 2);
  t.anisotropy = 8;
  return t;
}

/** 中央が空いた長方形の枠 */
function frameGeometry(w, h, t, depth) {
  const s = new THREE.Shape();
  s.moveTo(-w, -h); s.lineTo(w, -h); s.lineTo(w, h); s.lineTo(-w, h); s.closePath();
  const o = new THREE.Path();
  o.moveTo(-w + t, -h + t); o.lineTo(-w + t, h - t); o.lineTo(w - t, h - t); o.lineTo(w - t, -h + t); o.closePath();
  s.holes.push(o);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
}

export class View {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.shadowMap.enabled = true;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 60);
    this.camera.position.z = CAMERA_Z;
    this.eye = { x: 0, y: 0 };
    this.shake = 0;
    this.flash = 0;
    this.time = 0;

    this.buildCourt();
    this.buildPaddle();
    this.buildBlocks();
    this.buildBalls();
    this.buildItems();
    this.buildDebris();
  }

  buildCourt() {
    const { scene } = this;
    const depth = -BACK;
    scene.add(new THREE.HemisphereLight(0xffffff, 0xffe9cf, 2.7));
    const sun = new THREE.DirectionalLight(0xfff3df, 1.6);
    sun.position.set(3, 14, 0);
    sun.target.position.set(0, 0, -11);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 13, bottom: -13, near: 1, far: 40 });
    sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);

    const plaster = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.95 });
    const plane = (w, h, mat, pos, rx = 0, ry = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(...pos);
      m.rotation.set(rx, ry, 0);
      m.receiveShadow = true;
      scene.add(m);
    };
    const side = plaster(0xfff4e4);
    plane(HX * 2, depth, new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.6 }), [0, -HY, BACK / 2], -Math.PI / 2);
    plane(HX * 2, depth, plaster(0xffead0), [0, HY, BACK / 2], Math.PI / 2);
    plane(depth, HY * 2, side, [-HX, 0, BACK / 2], 0, Math.PI / 2);
    plane(depth, HY * 2, side, [HX, 0, BACK / 2], 0, -Math.PI / 2);
    plane(HX * 2, HY * 2, plaster(0xffe2c2), [0, 0, BACK]);

    // スカッシュコート風の赤い線。遠近の目安にもなる
    const red = new THREE.MeshBasicMaterial({ color: 0xd0341c });
    for (const z of [-5, -10]) {
      const line = new THREE.Mesh(frameGeometry(HX - 0.005, HY - 0.005, 0.03, 0.09), red);
      line.position.z = z;
      scene.add(line);
    }
    const rim = new THREE.Mesh(frameGeometry(HX + 0.2, HY + 0.2, 0.2, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    scene.add(rim);
  }

  buildPaddle() {
    this.paddle = new THREE.Group();
    this.glass = new THREE.MeshBasicMaterial({ color: 0x2468c9, transparent: true, opacity: 0.2, depthWrite: false });
    this.paddle.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.glass));
    this.rimMaterial = new THREE.MeshStandardMaterial({ color: 0x174a99, roughness: 0.4 });
    this.scene.add(this.paddle);
  }

  resizePaddle(w, h) {
    if (this.paddleW === w) return;
    this.paddleW = w;
    this.paddleRim?.geometry.dispose();
    this.paddleRim?.removeFromParent();
    this.paddleRim = new THREE.Mesh(frameGeometry(w / 2, h / 2, 0.12, 0.15), this.rimMaterial);
    this.paddle.children[0].scale.set(w / 2, h / 2, 1);
    this.paddle.add(this.paddleRim);
  }

  buildBlocks() {
    const { w, h, d, gap } = BLOCK;
    this.blockGeometry = new RoundedBoxGeometry(w - gap, h - gap, d - gap, 3, 0.13);
    this.bandGeometry = frameGeometry((w - gap) / 2 - 0.16, (h - gap) / 2 - 0.16, 0.13, 0.05);
    this.bandMaterial = new THREE.MeshStandardMaterial({ color: 0xf3f0ea, roughness: 0.35 });
    const mat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
    this.soft = LAYER_COLORS.map(mat);
    this.hard = HARD_COLORS.map(mat);
    this.blocks = new Map();
  }

  syncBlocks(blocks) {
    // 面が変わると別の配列になるので、その時だけ作り直す
    if (this.blockSource !== blocks) {
      this.blockSource = blocks;
      for (const m of this.blocks.values()) m.removeFromParent();
      this.blocks.clear();
      for (const k of blocks) {
        const m = new THREE.Mesh(this.blockGeometry, (k.maxHp > 1 ? this.hard : this.soft)[k.layer]);
        m.position.set(k.x, k.y, k.z);
        m.castShadow = m.receiveShadow = true;
        if (k.maxHp > 1) {
          const band = new THREE.Mesh(this.bandGeometry, this.bandMaterial);
          band.position.z = (BLOCK.d - BLOCK.gap) / 2 - 0.01;
          m.add(band);
        }
        this.scene.add(m);
        this.blocks.set(k.id, m);
      }
    }
  }

  buildBalls() {
    const ball = new THREE.SphereGeometry(R, 32, 20);
    const ink = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.35 });
    const outline = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide });
    const guide = new THREE.MeshBasicMaterial({ color: INK });
    const rect = frameGeometry(HX - 0.01, HY - 0.01, 0.07, 0.07);
    const ring = new THREE.RingGeometry(R * 0.85, R * 1.15, 40);
    this.ballParts = Array.from({ length: 9 }, () => {
      const mesh = new THREE.Mesh(ball, ink);
      mesh.castShadow = true;
      const halo = new THREE.Mesh(ball, outline);
      halo.scale.setScalar(1.14);
      mesh.add(halo);
      const frame = new THREE.Mesh(rect, guide);
      const mark = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xd0341c, transparent: true, depthTest: false }));
      mark.renderOrder = 2;
      this.scene.add(mesh, frame, mark);
      return { mesh, frame, mark };
    });
  }

  syncBalls(game) {
    const visible = game.state !== 'clear' && game.state !== 'over' && game.state !== 'title';
    this.ballParts.forEach(({ mesh, frame, mark }, i) => {
      const b = visible ? game.balls[i] : null;
      mesh.visible = frame.visible = mark.visible = false;
      if (!b) return;
      mesh.visible = true;
      mesh.position.set(b.x, b.y, b.z);
      frame.visible = b.z < -R;
      frame.position.z = b.z;
      const p = game.state === 'play' && game.landing(b);
      if (!p) return;
      const near = 1 - b.z / BACK;
      mark.visible = true;
      mark.position.set(p.x, p.y, 0);
      mark.material.opacity = 0.25 + near * 0.75;
      mark.scale.setScalar(2 - near);
    });
  }

  buildItems() {
    const mat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.4 });
    const wide = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.9, 0.22, 3, 0.1), mat(0x2f80ed));
    const multi = new THREE.Group();
    const small = new THREE.SphereGeometry(0.3, 20, 14);
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(small, mat(INK));
      s.position.set(Math.cos(i * 2.094) * 0.36, Math.sin(i * 2.094) * 0.36, 0);
      multi.add(s);
    }
    const slow = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.15, 14, 32), mat(0x1f9d63));
    this.itemModels = { wide, multi, slow };
    this.items = new Map();
  }

  syncItems(items, dt) {
    for (const [it, m] of this.items) {
      if (!items.includes(it)) { m.removeFromParent(); this.items.delete(it); }
    }
    for (const it of items) {
      let m = this.items.get(it);
      if (!m) {
        m = this.itemModels[it.kind].clone();
        m.traverse((o) => { o.castShadow = true; });
        this.scene.add(m);
        this.items.set(it, m);
      }
      m.position.set(it.x, it.y, it.z);
      m.rotation.z += dt * 1.5;
      m.rotation.y = Math.sin(this.time * 3) * 0.5;
    }
  }

  buildDebris() {
    this.debris = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.6 }), DEBRIS);
    this.debris.frustumCulled = false;
    this.bits = Array.from({ length: DEBRIS }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: 0 }));
    this.nextBit = 0;
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    // 最初の描画前に色バッファを用意しておく
    for (let i = 0; i < DEBRIS; i++) this.debris.setColorAt(i, this.color);
    this.scene.add(this.debris);
  }

  burst(k) {
    this.color.setHex((k.maxHp > 1 ? HARD_COLORS : LAYER_COLORS)[k.layer]);
    const rnd = (n) => (Math.random() - 0.5) * n;
    for (let i = 0; i < 16; i++) {
      const bit = this.bits[this.nextBit];
      bit.life = 0.9;
      bit.p.set(k.x + rnd(1.6), k.y + rnd(1.6), k.z + rnd(1.2));
      bit.v.set(rnd(9), rnd(9) + 2, rnd(6) + 4);
      bit.r = rnd(12);
      this.debris.setColorAt(this.nextBit, this.color);
      this.nextBit = (this.nextBit + 1) % DEBRIS;
    }
    this.debris.instanceColor.needsUpdate = true;
  }

  syncDebris(dt) {
    this.bits.forEach((b, i) => {
      b.life = Math.max(0, b.life - dt);
      b.v.y -= 18 * dt;
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < -HY + 0.1) { b.p.y = -HY + 0.1; b.v.y *= -0.4; }
      this.dummy.position.copy(b.p);
      this.dummy.rotation.set(b.life * b.r, b.life * b.r, 0);
      this.dummy.scale.setScalar(Math.min(1, b.life * 2) * 0.32);
      this.dummy.updateMatrix();
      this.debris.setMatrixAt(i, this.dummy.matrix);
    });
    this.debris.instanceMatrix.needsUpdate = true;
  }

  handle(e) {
    if (e.type === 'break') this.burst(e.block);
    if (e.type === 'crack') {
      const m = this.blocks.get(e.block.id);
      m.material = this.soft[e.block.layer];
      m.clear();
    }
    if (e.type === 'break') {
      this.blocks.get(e.block.id)?.removeFromParent();
      this.blocks.delete(e.block.id);
    }
    if (e.type === 'paddle') this.flash = 1;
    if (e.type === 'miss' || e.type === 'over') this.shake = 1;
  }

  resize(width, height) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    // カメラ位置は固定し、コートの開口部が必ず収まる画角にする
    this.halfH = Math.max(HY + MARGIN, (HX + MARGIN) / aspect);
    this.halfW = this.halfH * aspect;
    this.camera.aspect = aspect;
    this.camera.fov = THREE.MathUtils.radToDeg(Math.atan(this.halfH / CAMERA_Z)) * 2;
  }

  /** 画面座標(-1〜1)をパドル面の座標にする */
  toCourt(nx, ny) { return { x: nx * this.halfW, y: ny * this.halfH }; }

  updateCamera(paddle, dt) {
    const still = reducedMotion.matches;
    const k = 1 - Math.exp(-dt * 6);
    this.eye.x += ((still ? 0 : paddle.x * 0.3) - this.eye.x) * k;
    this.eye.y += ((still ? 0 : paddle.y * 0.3) - this.eye.y) * k;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const s = still ? 0 : this.shake * 0.25;
    const { camera } = this;
    camera.position.x = this.eye.x + Math.sin(this.time * 70) * s;
    camera.position.y = this.eye.y + Math.cos(this.time * 60) * s;
    camera.updateProjectionMatrix();
    // 視点が動いても開口部が画面上で動かないよう投影をずらす。
    // 窓を覗くような視差が付き、奥行きが分かりやすくなる
    camera.projectionMatrix.elements[8] = -this.eye.x / this.halfW;
    camera.projectionMatrix.elements[9] = -this.eye.y / this.halfH;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  render(game, dt) {
    this.time += dt;
    const p = game.paddle;
    this.resizePaddle(p.w, p.h);
    this.paddle.position.set(p.x, p.y, 0);
    this.flash = Math.max(0, this.flash - dt * 5);
    this.glass.opacity = 0.2 + this.flash * 0.45;
    this.syncBlocks(game.blocks);
    this.syncBalls(game);
    this.syncItems(game.items, dt);
    this.syncDebris(dt);
    this.updateCamera(p, dt);
    this.renderer.render(this.scene, this.camera);
  }
}
