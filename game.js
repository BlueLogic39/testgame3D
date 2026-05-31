import * as THREE from "./three.module.js";

const canvas = document.getElementById("game");
const ui = {
  level: document.getElementById("level"),
  hp: document.getElementById("hp"),
  time: document.getElementById("time"),
  kills: document.getElementById("kills"),
  xpFill: document.getElementById("xpFill"),
  build: document.getElementById("build"),
  start: document.getElementById("start"),
  startButton: document.getElementById("startButton"),
  levelUp: document.getElementById("levelUp"),
  choices: document.getElementById("choices"),
  gameOver: document.getElementById("gameOver"),
  endTitle: document.getElementById("endTitle"),
  endText: document.getElementById("endText"),
  restartButton: document.getElementById("restartButton"),
};

const WORLD = { half: 34 };
const keys = new Set();
const aim = new THREE.Vector3(0, 0, -8);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

let scene;
let camera;
let renderer;
let state;
let lastTime = 0;
let animationId = 0;

const materials = {
  player: new THREE.MeshStandardMaterial({ color: 0x57c4a7, roughness: 0.55 }),
  playerNose: new THREE.MeshStandardMaterial({ color: 0xf3f0e8, roughness: 0.35 }),
  enemy: new THREE.MeshStandardMaterial({ color: 0xd95f59, roughness: 0.7 }),
  boss: new THREE.MeshStandardMaterial({ color: 0x8b5cf6, roughness: 0.6, emissive: 0x1b0f38 }),
  arrow: new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 0.28, metalness: 0.15 }),
  gem: new THREE.MeshStandardMaterial({ color: 0x58d5b7, roughness: 0.2, emissive: 0x0d4739 }),
  ring: new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.75 }),
};

const upgrades = [
  { name: "矢の本数 +1", desc: "一度に放つ矢が増える。近距離の制圧力が上がる。", apply: (p) => (p.arrows += 1) },
  { name: "攻撃速度 +18%", desc: "矢を撃つ間隔が短くなる。迷ったらこれ。", apply: (p) => (p.fireRate *= 0.82) },
  { name: "ダメージ +25%", desc: "全ての矢の威力が増える。硬い敵に効く。", apply: (p) => (p.damage *= 1.25) },
  { name: "貫通 +1", desc: "矢が追加で敵を貫く。群れに強い。", apply: (p) => (p.pierce += 1) },
  { name: "移動速度 +15%", desc: "包囲されにくくなり、経験値回収も楽になる。", apply: (p) => (p.speed *= 1.15) },
  { name: "最大HP +25", desc: "最大HPが増え、少し回復する。", apply: (p) => { p.maxHp += 25; p.hp = Math.min(p.maxHp, p.hp + 25); } },
  { name: "吸血", desc: "敵を倒すたびにHPを少し回復する。", apply: (p) => (p.lifeSteal += 1.2) },
  { name: "爆裂矢", desc: "敵を倒した場所に小爆発が起きる。", apply: (p) => (p.explosion += 1) },
  { name: "磁力 +40%", desc: "経験値を吸い寄せる範囲が広がる。", apply: (p) => (p.magnet *= 1.4) },
];

initThree();
state = newState();
drawIntro();
updateUi();

function initThree() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101419);
  scene.fog = new THREE.Fog(0x101419, 42, 86);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;

  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 160);
  camera.position.set(0, 38, 34);
  camera.lookAt(0, 0, 0);

  const ambient = new THREE.HemisphereLight(0xdde9ff, 0x1b1713, 1.8);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-14, 32, 18);
  sun.castShadow = true;
  scene.add(sun);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD.half * 2, WORLD.half * 2, 20, 20),
    new THREE.MeshStandardMaterial({ color: 0x20262b, roughness: 0.9, metalness: 0.05 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(WORLD.half * 2, 28, 0x48606a, 0x29343a);
  grid.position.y = 0.03;
  scene.add(grid);

  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x384049, roughness: 0.8 });
  for (const wall of [
    [0, -WORLD.half, WORLD.half * 2, 0.6],
    [0, WORLD.half, WORLD.half * 2, 0.6],
    [-WORLD.half, 0, 0.6, WORLD.half * 2],
    [WORLD.half, 0, 0.6, WORLD.half * 2],
  ]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(wall[2], 1.1, wall[3]), wallMaterial);
    mesh.position.set(wall[0], 0.55, wall[1]);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    scene.add(mesh);
  }

  resize();
  window.addEventListener("resize", resize);
}

function newState() {
  const player = {
    x: 0, z: 0, radius: 1.05, hp: 100, maxHp: 100, level: 1, xp: 0, xpNext: 18,
    speed: 9.4, damage: 16, arrows: 1, fireRate: 0.45, fireTimer: 0,
    pierce: 0, magnet: 4.6, lifeSteal: 0, explosion: 0, upgrades: [],
    mesh: makePlayerMesh(),
  };
  scene.add(player.mesh);
  return {
    running: false,
    paused: false,
    won: false,
    elapsed: 0,
    spawnTimer: 0,
    bossSpawned: false,
    player,
    enemies: [],
    arrows: [],
    gems: [],
    effects: [],
    kills: 0,
  };
}

function resetSceneEntities() {
  for (const group of [state.enemies, state.arrows, state.gems, state.effects]) {
    for (const item of group) scene.remove(item.mesh);
  }
  scene.remove(state.player.mesh);
}

function makePlayerMesh() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.72, 1.05, 6, 12), materials.player);
  body.position.y = 1.05;
  body.castShadow = true;
  group.add(body);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.1, 18), materials.playerNose);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.12, -0.94);
  nose.castShadow = true;
  group.add(nose);
  return group;
}

function makeEnemyMesh(enemy) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(enemy.radius, enemy.boss ? 24 : 16, enemy.boss ? 16 : 10),
    enemy.boss ? materials.boss : materials.enemy
  );
  mesh.position.set(enemy.x, enemy.radius, enemy.z);
  mesh.castShadow = true;
  return mesh;
}

function makeArrowMesh() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.25, 8), materials.arrow);
  body.rotation.x = Math.PI / 2;
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 12), materials.arrow);
  head.rotation.x = Math.PI / 2;
  head.position.z = -0.85;
  group.add(body, head);
  return group;
}

function makeGemMesh() {
  const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.34), materials.gem);
  mesh.castShadow = true;
  return mesh;
}

function startGame() {
  cancelAnimationFrame(animationId);
  if (state) resetSceneEntities();
  state = newState();
  state.running = true;
  lastTime = performance.now();
  ui.start.classList.add("hidden");
  ui.levelUp.classList.add("hidden");
  ui.gameOver.classList.add("hidden");
  updateUi();
  animationId = requestAnimationFrame(loop);
}

function loop(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;
  if (state.running && !state.paused) update(dt);
  render();
  animationId = requestAnimationFrame(loop);
}

function update(dt) {
  state.elapsed += dt;
  updatePlayer(dt);
  updateCamera();
  spawnEnemies(dt);
  updateArrows(dt);
  updateEnemies(dt);
  updateGems(dt);
  updateEffects(dt);
  checkWin();
  updateUi();
}

function updatePlayer(dt) {
  const p = state.player;
  let dx = 0;
  let dz = 0;
  if (keys.has("KeyW") || keys.has("ArrowUp")) dz -= 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) dz += 1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) dx -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) dx += 1;
  const len = Math.hypot(dx, dz) || 1;
  p.x = clamp(p.x + (dx / len) * p.speed * dt, -WORLD.half + 1.2, WORLD.half - 1.2);
  p.z = clamp(p.z + (dz / len) * p.speed * dt, -WORLD.half + 1.2, WORLD.half - 1.2);
  p.mesh.position.set(p.x, 0, p.z);

  const angle = Math.atan2(aim.x - p.x, aim.z - p.z);
  p.mesh.rotation.y = angle;
  p.mesh.children[0].position.y = 1.05 + Math.sin(state.elapsed * 8) * 0.05;

  p.fireTimer -= dt;
  if (p.fireTimer <= 0) {
    shoot();
    p.fireTimer = p.fireRate;
  }
}

function updateCamera() {
  const p = state.player;
  camera.position.x += (p.x - camera.position.x) * 0.08;
  camera.position.z += (p.z + 34 - camera.position.z) * 0.08;
  camera.lookAt(p.x, 0, p.z);
}

function shoot() {
  const p = state.player;
  const base = Math.atan2(aim.x - p.x, aim.z - p.z);
  const spread = Math.min(0.72, 0.14 * (p.arrows - 1));
  for (let i = 0; i < p.arrows; i += 1) {
    const offset = p.arrows === 1 ? 0 : -spread / 2 + (spread * i) / (p.arrows - 1);
    const angle = base + offset;
    const arrow = {
      x: p.x + Math.sin(angle) * 1.15,
      z: p.z + Math.cos(angle) * 1.15,
      vx: Math.sin(angle) * 24,
      vz: Math.cos(angle) * 24,
      radius: 0.25,
      life: 1.65,
      damage: p.damage,
      pierce: p.pierce,
      hit: new Set(),
      mesh: makeArrowMesh(),
    };
    arrow.mesh.rotation.y = angle;
    arrow.mesh.position.set(arrow.x, 1.1, arrow.z);
    scene.add(arrow.mesh);
    state.arrows.push(arrow);
  }
}

function spawnEnemies(dt) {
  state.spawnTimer -= dt;
  if (state.spawnTimer > 0) return;
  const pressure = Math.min(1.4, state.elapsed / 105);
  state.spawnTimer = Math.max(0.18, 0.72 - pressure * 0.34);
  const count = state.elapsed > 85 ? 4 : state.elapsed > 40 ? 2 : 1;
  for (let i = 0; i < count; i += 1) addEnemy(false);
  if (state.elapsed > 150 && !state.bossSpawned) {
    state.bossSpawned = true;
    addEnemy(true);
  }
}

function addEnemy(boss) {
  const edge = Math.floor(Math.random() * 4);
  const pos = [
    { x: -WORLD.half, z: randomEdge() },
    { x: WORLD.half, z: randomEdge() },
    { x: randomEdge(), z: -WORLD.half },
    { x: randomEdge(), z: WORLD.half },
  ][edge];
  const scale = 1 + state.elapsed / 155;
  const enemy = {
    x: pos.x,
    z: pos.z,
    radius: boss ? 1.9 : 0.72 + Math.random() * 0.28,
    hp: boss ? 980 : 28 * scale,
    maxHp: boss ? 980 : 28 * scale,
    speed: boss ? 2.4 : 2.8 + Math.random() * 1.7 + state.elapsed * 0.01,
    damage: boss ? 22 : 9,
    touchTimer: 0,
    xp: boss ? 90 : 5 + Math.floor(scale * 2),
    boss,
  };
  enemy.mesh = makeEnemyMesh(enemy);
  scene.add(enemy.mesh);
  state.enemies.push(enemy);
}

function updateArrows(dt) {
  for (const arrow of state.arrows) {
    arrow.x += arrow.vx * dt;
    arrow.z += arrow.vz * dt;
    arrow.life -= dt;
    arrow.mesh.position.set(arrow.x, 1.1, arrow.z);

    for (const enemy of state.enemies) {
      if (arrow.hit.has(enemy)) continue;
      if (distance(arrow, enemy) < arrow.radius + enemy.radius) {
        enemy.hp -= arrow.damage;
        arrow.hit.add(enemy);
        addRing(enemy.x, enemy.z, 0.8, 0xf2c14e);
        if (arrow.pierce <= 0) {
          arrow.life = 0;
          break;
        }
        arrow.pierce -= 1;
      }
    }
  }
  removeDead(state.arrows, (a) => a.life <= 0 || Math.abs(a.x) > WORLD.half + 4 || Math.abs(a.z) > WORLD.half + 4);
}

function updateEnemies(dt) {
  const p = state.player;
  for (const enemy of state.enemies) {
    const angle = Math.atan2(p.x - enemy.x, p.z - enemy.z);
    enemy.x += Math.sin(angle) * enemy.speed * dt;
    enemy.z += Math.cos(angle) * enemy.speed * dt;
    enemy.touchTimer -= dt;
    enemy.mesh.position.set(enemy.x, enemy.radius, enemy.z);
    enemy.mesh.rotation.y += dt * (enemy.boss ? 1.2 : 2.6);

    if (distance(enemy, p) < enemy.radius + p.radius && enemy.touchTimer <= 0) {
      p.hp -= enemy.damage;
      enemy.touchTimer = 0.55;
      addRing(p.x, p.z, 1.6, 0xd95f59);
      if (p.hp <= 0) endGame(false);
    }
  }

  const dead = state.enemies.filter((enemy) => enemy.hp <= 0);
  for (const enemy of dead) {
    state.kills += 1;
    dropGem(enemy.x, enemy.z, enemy.xp);
    p.hp = Math.min(p.maxHp, p.hp + p.lifeSteal);
    addRing(enemy.x, enemy.z, enemy.boss ? 3.2 : 1.4, enemy.boss ? 0x57c4a7 : 0xf2c14e);
    if (p.explosion > 0) explode(enemy.x, enemy.z, 3.2 + p.explosion * 0.55, p.damage * (0.65 + p.explosion * 0.1));
  }
  removeDead(state.enemies, (enemy) => enemy.hp <= 0);
}

function explode(x, z, radius, damage) {
  addRing(x, z, radius, 0xe8784f);
  for (const enemy of state.enemies) {
    if (distance({ x, z }, enemy) < radius + enemy.radius) enemy.hp -= damage;
  }
}

function dropGem(x, z, value) {
  const gem = { x, z, value, radius: 0.42, wobble: Math.random() * Math.PI * 2, mesh: makeGemMesh() };
  gem.mesh.position.set(x, 0.55, z);
  scene.add(gem.mesh);
  state.gems.push(gem);
}

function updateGems(dt) {
  const p = state.player;
  for (const gem of state.gems) {
    const d = distance(gem, p);
    if (d < p.magnet) {
      const angle = Math.atan2(p.x - gem.x, p.z - gem.z);
      const speed = 7 + (1 - d / p.magnet) * 16;
      gem.x += Math.sin(angle) * speed * dt;
      gem.z += Math.cos(angle) * speed * dt;
    }
    gem.mesh.position.set(gem.x, 0.55 + Math.sin(state.elapsed * 5 + gem.wobble) * 0.18, gem.z);
    gem.mesh.rotation.y += dt * 2.8;
    gem.mesh.rotation.x += dt * 1.4;
    if (d < p.radius + gem.radius) {
      p.xp += gem.value;
      gem.collected = true;
      while (p.xp >= p.xpNext) {
        p.xp -= p.xpNext;
        p.level += 1;
        p.xpNext = Math.floor(p.xpNext * 1.28 + 7);
        openLevelUp();
      }
    }
  }
  removeDead(state.gems, (gem) => gem.collected);
}

function addRing(x, z, radius, color) {
  const material = materials.ring.clone();
  material.color.setHex(color);
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.035, 8, 48), material);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, 0.12, z);
  scene.add(mesh);
  state.effects.push({ mesh, life: 0.28, start: 0.28 });
}

function updateEffects(dt) {
  for (const effect of state.effects) {
    effect.life -= dt;
    const t = 1 - effect.life / effect.start;
    effect.mesh.scale.setScalar(1 + t * 0.8);
    effect.mesh.material.opacity = Math.max(0, 0.75 * (1 - t));
  }
  removeDead(state.effects, (effect) => effect.life <= 0);
}

function removeDead(list, predicate) {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (predicate(list[i])) {
      scene.remove(list[i].mesh);
      list.splice(i, 1);
    }
  }
}

function openLevelUp() {
  state.paused = true;
  ui.choices.innerHTML = "";
  for (const up of shuffle(upgrades).slice(0, 3)) {
    const button = document.createElement("button");
    button.className = "choice";
    button.type = "button";
    button.innerHTML = `<strong>${up.name}</strong><span>${up.desc}</span>`;
    button.addEventListener("click", () => {
      up.apply(state.player);
      state.player.upgrades.push(up.name);
      ui.levelUp.classList.add("hidden");
      state.paused = false;
      updateUi();
      lastTime = performance.now();
    });
    ui.choices.appendChild(button);
  }
  ui.levelUp.classList.remove("hidden");
}

function checkWin() {
  if (state.elapsed >= 180 && state.bossSpawned && !state.enemies.some((enemy) => enemy.boss)) {
    endGame(true);
  }
}

function endGame(won) {
  state.running = false;
  state.won = won;
  ui.endTitle.textContent = won ? "Clear!" : "Game Over";
  ui.endText.textContent = `${formatTime(state.elapsed)} 生存 / ${state.kills}体撃破 / レベル${state.player.level}`;
  ui.gameOver.classList.remove("hidden");
}

function drawIntro() {
  render();
}

function render() {
  renderer.render(scene, camera);
}

function updateUi() {
  const p = state.player;
  ui.level.textContent = p.level;
  ui.hp.textContent = `${Math.max(0, Math.ceil(p.hp))}/${p.maxHp}`;
  ui.time.textContent = formatTime(state.elapsed);
  ui.kills.textContent = state.kills;
  ui.xpFill.style.width = `${Math.min(100, (p.xp / p.xpNext) * 100)}%`;
  const recent = p.upgrades.length ? p.upgrades.slice(-5).join(" / ") : "強化なし";
  ui.build.textContent = `武器: ${p.arrows}本 / 威力${Math.round(p.damage)} / 貫通${p.pierce} / ${recent}`;
}

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const width = Math.max(320, Math.floor(rect.width));
  const height = Math.max(220, Math.floor(rect.height));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function updateAim(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  raycaster.ray.intersectPlane(groundPlane, aim);
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function randomEdge() {
  return -WORLD.half + Math.random() * WORLD.half * 2;
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

window.addEventListener("keydown", (event) => {
  keys.add(event.code);
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
});
window.addEventListener("keyup", (event) => keys.delete(event.code));
canvas.addEventListener("mousemove", updateAim);
canvas.addEventListener("pointerdown", updateAim);
ui.startButton.addEventListener("click", startGame);
ui.restartButton.addEventListener("click", startGame);
