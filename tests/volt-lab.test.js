const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const VL = require(path.join(root, 'volt-lab.js'));
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const labSrc = fs.readFileSync(path.join(root, 'volt-lab.js'), 'utf8');

const SEEDS = [1, 7, 42, 777, 2026, 65535, 999983, 424242, 31337, 5];

function freshSim(over) {
  const sim = VL.createSim(Object.assign({ seed: 5, empCadence: 0 }, over || {}));
  sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
  sim.state.dir = { x: 1, y: 0 };
  return sim;
}

/* ==================== SHA-256 ==================== */

for (const [msg, want] of VL.SHA256_KATS) {
  test(`sha256 known-answer vector ${JSON.stringify(msg.slice(0, 24))}`, () => {
    assert.strictEqual(VL.sha256Hex(msg), want);
    assert.strictEqual(VL.sha256Hex(msg), crypto.createHash('sha256').update(msg, 'utf8').digest('hex'));
  });
}

test('sha256 returns 64 lowercase hex chars', () => {
  assert.match(VL.sha256Hex('volt'), /^[0-9a-f]{64}$/);
});

test('sha256 agrees with node crypto on UTF-8 multibyte input', () => {
  const s = 'Volt surge 100%: caf\u00e9 \u00fcber \u03a9';
  assert.strictEqual(VL.sha256Hex(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'));
});

test('sha256 agrees with node crypto on a long input spanning many blocks', () => {
  const s = 'volt'.repeat(5000);
  assert.strictEqual(VL.sha256Hex(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'));
});

test('sha256 padding edge cases (55, 56, 63, 64, 65 bytes) match crypto', () => {
  for (const n of [55, 56, 63, 64, 65]) {
    const s = 'x'.repeat(n);
    assert.strictEqual(VL.sha256Hex(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'), `length ${n}`);
  }
});

test('sha256 coerces non-string input without throwing', () => {
  assert.strictEqual(VL.sha256Hex(12345), crypto.createHash('sha256').update('12345', 'utf8').digest('hex'));
  assert.match(VL.sha256Hex(null), /^[0-9a-f]{64}$/);
  assert.match(VL.sha256Hex(undefined), /^[0-9a-f]{64}$/);
});

/* ==================== Seeded PRNG ==================== */

for (const seed of SEEDS.slice(0, 5)) {
  test(`rng replays identical 64-draw stream for seed ${seed}`, () => {
    const a = VL.createRng(seed), b = VL.createRng(seed);
    for (let i = 0; i < 64; i++) assert.strictEqual(a(), b());
  });
}

test('rng different seeds diverge', () => {
  const a = VL.createRng(1), b = VL.createRng(2);
  let same = 0;
  for (let i = 0; i < 16; i++) if (a() === b()) same++;
  assert.ok(same < 16, 'streams identical');
});

for (const seed of [0, 3, 987654321]) {
  test(`rng stays in [0,1) over 1000 draws for seed ${seed}`, () => {
    const r = VL.createRng(seed);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      assert.ok(v >= 0 && v < 1, `draw ${v} out of range`);
    }
  });
}

test('rng.int() stays below bound and is integral', () => {
  const r = VL.createRng(11);
  for (let i = 0; i < 500; i++) {
    const v = r.int(7);
    assert.ok(Number.isInteger(v) && v >= 0 && v < 7, `int ${v}`);
  }
});

/* ==================== Normalizers (hostile inputs) ==================== */

const seedCases = [
  [42, 42], ['42', 42], ['-1', 0xFFFFFFFF], [-1, 0xFFFFFFFF], [4294967295, 4294967295],
  [4294967296, 0], [NaN, VL.DEFAULT_SEED], [Infinity, VL.DEFAULT_SEED], [-Infinity, VL.DEFAULT_SEED],
  [-0, 0], [3.9, 3], ['xyz', VL.DEFAULT_SEED], [null, VL.DEFAULT_SEED],
  [undefined, VL.DEFAULT_SEED], [{}, VL.DEFAULT_SEED], [[7], VL.DEFAULT_SEED], [true, VL.DEFAULT_SEED]
];
seedCases.forEach(([inp, want], i) => {
  test(`normalizeSeed case ${i}: ${JSON.stringify(String(inp))} -> ${want}`, () => {
    assert.strictEqual(VL.normalizeSeed(inp), want);
  });
});

test('normalizeSeed treats empty and whitespace-only strings as missing', () => {
  assert.strictEqual(VL.normalizeSeed(''), VL.DEFAULT_SEED);
  assert.strictEqual(VL.normalizeSeed('   '), VL.DEFAULT_SEED);
  assert.strictEqual(VL.normalizeSeed('\t\n'), VL.DEFAULT_SEED);
});

const tickCases = [
  [250, 250], [0, 1], [-5, 5], [99999, VL.MAX_TICKS], [3.9, 3], ['100', 100],
  [NaN, VL.DEFAULT_TICKS], [Infinity, VL.DEFAULT_TICKS], [null, VL.DEFAULT_TICKS],
  [{}, VL.DEFAULT_TICKS], [undefined, VL.DEFAULT_TICKS]
];
tickCases.forEach(([inp, want], i) => {
  test(`normalizeTicks case ${i}: ${JSON.stringify(String(inp))} -> ${want}`, () => {
    assert.strictEqual(VL.normalizeTicks(inp), want);
  });
});

const cadenceCases = [
  [0.45, 0.45], [0, 0], [1, 1], [-0.5, 0], [2, 1], ['0.9', 0.9],
  [NaN, VL.DEFAULT_EMP_CADENCE], [Infinity, VL.DEFAULT_EMP_CADENCE],
  [-Infinity, VL.DEFAULT_EMP_CADENCE],
  [null, VL.DEFAULT_EMP_CADENCE], [{}, VL.DEFAULT_EMP_CADENCE]
];
cadenceCases.forEach(([inp, want], i) => {
  test(`normalizeEmpCadence case ${i}: ${JSON.stringify(String(inp))} -> ${want}`, () => {
    assert.strictEqual(VL.normalizeEmpCadence(inp), want);
  });
});

const gridCases = [
  ['standard', 'standard'], ['compact', 'compact'], ['wide', 'wide'],
  ['HACK', 'standard'], ['STANDARD', 'standard'], ['', 'standard'],
  [42, 'standard'], [null, 'standard'], [{ id: 'wide' }, 'standard']
];
gridCases.forEach(([inp, want], i) => {
  test(`normalizeGridId case ${i}: ${JSON.stringify(String(inp))} -> ${want}`, () => {
    assert.strictEqual(VL.normalizeGridId(inp), want);
  });
});

const policyCases = VL.POLICY_IDS.map(id => [id, id]).concat([
  ['HACK', VL.POLICY_IDS[0]], ['', VL.POLICY_IDS[0]], [null, VL.POLICY_IDS[0]],
  [42, VL.POLICY_IDS[0]], [undefined, VL.POLICY_IDS[0]]
]);
policyCases.forEach(([inp, want], i) => {
  test(`normalizePolicyId case ${i}: ${JSON.stringify(String(inp))} -> ${want}`, () => {
    assert.strictEqual(VL.normalizePolicyId(inp), want);
  });
});

/* ==================== Board simulator ==================== */

for (const grid of VL.GRID_PRESETS) {
  test(`createSim on ${grid.id}: sane initial state`, () => {
    const sim = VL.createSim({ seed: 9, grid: grid.id });
    const s = sim.state;
    assert.strictEqual(s.gw, grid.w);
    assert.strictEqual(s.gh, grid.h);
    assert.strictEqual(s.snake.length, 4);
    assert.strictEqual(s.orbs.length, 4);
    assert.strictEqual(s.charge, 65);
    assert.strictEqual(s.score, 0);
    assert.strictEqual(s.tick, 0);
    assert.strictEqual(s.polarity, 1);
    assert.strictEqual(s.dead, false);
    assert.deepStrictEqual(s.portals, [{ x: 5, y: 5 }, { x: grid.w - 6, y: grid.h - 6 }]);
    const cx = grid.w >> 1, cy = grid.h >> 1;
    assert.deepStrictEqual(s.snake[0], { x: cx, y: cy });
  });
}

for (const seed of SEEDS) {
  test(`orb spawns stay in margins, off snake and portals (seed ${seed})`, () => {
    const sim = VL.createSim({ seed });
    for (const o of sim.state.orbs) {
      assert.ok(o.x >= 1 && o.x <= sim.state.gw - 2, `orb x ${o.x}`);
      assert.ok(o.y >= 1 && o.y <= sim.state.gh - 2, `orb y ${o.y}`);
      assert.ok(!sim.state.snake.some(s => s.x === o.x && s.y === o.y), 'orb in snake');
      assert.ok(!sim.state.portals.some(p => p.x === o.x && p.y === o.y), 'orb on portal');
      assert.ok([1, -1].includes(o.polarity), 'orb polarity');
      assert.ok(VL.ORB_VALUES.includes(o.value), 'orb value');
    }
  });
}

test('step advances tick, moves head, keeps length without capture', () => {
  const sim = freshSim();
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.tick, 1);
  assert.deepStrictEqual(sim.state.snake[0], { x: 11, y: 10 });
  assert.strictEqual(sim.state.snake.length, 4);
});

const wrapCases = [
  [{ x: 31, y: 7 }, 'right', { x: 0, y: 7 }],
  [{ x: 0, y: 7 }, 'left', { x: 31, y: 7 }],
  [{ x: 9, y: 0 }, 'up', { x: 9, y: 21 }],
  [{ x: 9, y: 21 }, 'down', { x: 9, y: 0 }]
];
for (const [head, dir, want] of wrapCases) {
  test(`toroidal wrap: ${dir} from ${head.x},${head.y} -> ${want.x},${want.y}`, () => {
    const sim = freshSim();
    const tail = dir === 'right' || dir === 'left'
      ? [{ x: head.x, y: head.y + 1 }, { x: head.x, y: head.y + 2 }, { x: head.x, y: head.y + 3 }]
      : [{ x: head.x + 1, y: head.y }, { x: head.x + 2, y: head.y }, { x: head.x + 3, y: head.y }];
    sim.state.snake = [head, ...tail];
    sim.state.dir = VL.DIRS[dir];
    sim.step({ dir });
    assert.deepStrictEqual(sim.state.snake[0], want);
  });
}

test('reverse direction input is rejected', () => {
  const sim = freshSim();
  sim.step({ dir: 'left' });
  assert.deepStrictEqual(sim.state.snake[0], { x: 11, y: 10 });
  assert.strictEqual(sim.state.dir.x, 1);
});

test('same direction input is a no-op for the turn', () => {
  const sim = freshSim();
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.dir.x, 1);
});

test('flip toggles polarity and counts a flip', () => {
  const sim = freshSim();
  sim.step({ flip: true });
  assert.strictEqual(sim.state.polarity, -1);
  assert.strictEqual(sim.state.flips, 1);
  sim.step({ flip: true });
  assert.strictEqual(sim.state.polarity, 1);
});

test('dead sim ignores further steps', () => {
  const sim = freshSim();
  sim.state.dead = true;
  const t = sim.state.tick;
  sim.step({ dir: 'right', dash: true, flip: true });
  assert.strictEqual(sim.state.tick, t);
  assert.strictEqual(sim.state.polarity, 1);
});

/* ---------- portals ---------- */

test('portal hop teleports, pays +5, preserves momentum and polarity', () => {
  const sim = freshSim();
  sim.state.snake = [{ x: 4, y: 5 }, { x: 3, y: 5 }, { x: 2, y: 5 }, { x: 1, y: 5 }];
  sim.state.polarity = -1;
  sim.step({ dir: 'right' });
  assert.deepStrictEqual(sim.state.snake[0], { x: sim.state.gw - 5, y: sim.state.gh - 6 });
  assert.strictEqual(sim.state.score, 5);
  assert.strictEqual(sim.state.portalHops, 1);
  assert.strictEqual(sim.state.polarity, -1);
  assert.strictEqual(sim.state.dir.x, 1);
});

test('portal pair is symmetric: entering B exits past A', () => {
  const sim = freshSim();
  const b = { x: sim.state.gw - 6, y: sim.state.gh - 6 };
  sim.state.snake = [{ x: b.x - 1, y: b.y }, { x: b.x - 2, y: b.y }, { x: b.x - 3, y: b.y }, { x: b.x - 4, y: b.y }];
  sim.step({ dir: 'right' });
  assert.deepStrictEqual(sim.state.snake[0], { x: 6, y: 5 });
  assert.strictEqual(sim.state.portalHops, 1);
});

test('landingCell mirrors portal resolution exactly', () => {
  const view = {
    head: { x: 4, y: 5 }, gw: 32, gh: 22,
    portals: [{ x: 5, y: 5 }, { x: 26, y: 16 }]
  };
  assert.deepStrictEqual(VL.landingCell(view, VL.DIRS.right), { x: 27, y: 16 });
  assert.deepStrictEqual(VL.landingCell(view, VL.DIRS.left), { x: 3, y: 5 });
});

/* ---------- magnetic pull ---------- */

const pullCases = [
  [{ x: 13, y: 10 }, { x: 12, y: 10 }, 'same row pull'],
  [{ x: 11, y: 7 }, { x: 11, y: 8 }, 'same column pull'],
  [{ x: 13, y: 9 }, { x: 12, y: 10 }, 'diagonal pull moves both axes'],
  [{ x: 14, y: 10 }, { x: 13, y: 10 }, 'edge of range pulls one tile'],
  [{ x: 15, y: 10 }, { x: 15, y: 10 }, 'distance 4 out of range stays']
];
for (const [orb, want, label] of pullCases) {
  test(`magnetic pull: ${label}`, () => {
    const sim = freshSim();
    sim.state.polarity = 1;
    sim.state.orbs = [{ x: orb.x, y: orb.y, polarity: -1, value: 10 }];
    sim.step({ dir: 'right' });
    assert.deepStrictEqual([sim.state.orbs[0].x, sim.state.orbs[0].y], [want.x, want.y]);
  });
}

test('same-polarity orb inside radius is not pulled', () => {
  const sim = freshSim();
  sim.state.polarity = 1;
  sim.state.orbs = [{ x: 12, y: 10, polarity: 1, value: 10 }];
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.orbs[0].x, 12);
});

test('pulled orb never lands on a relay cell', () => {
  const sim = freshSim();
  sim.state.snake = [{ x: 6, y: 5 }, { x: 6, y: 6 }, { x: 6, y: 7 }, { x: 6, y: 8 }];
  sim.state.polarity = 1;
  sim.state.orbs = [{ x: 4, y: 5, polarity: -1, value: 10 }];
  sim.step({ dir: 'right' });
  assert.deepStrictEqual([sim.state.orbs[0].x, sim.state.orbs[0].y], [4, 5]);
});

test('pulled orb never stacks on another orb', () => {
  const sim = freshSim();
  sim.state.polarity = 1;
  sim.state.orbs = [
    { x: 13, y: 11, polarity: -1, value: 10 },
    { x: 12, y: 10, polarity: 1, value: 10 }
  ];
  sim.step({ dir: 'right' });
  assert.deepStrictEqual([sim.state.orbs[0].x, sim.state.orbs[0].y], [13, 11]);
  assert.deepStrictEqual([sim.state.orbs[1].x, sim.state.orbs[1].y], [12, 10]);
});

test('pulled orb never enters the non-head snake body', () => {
  const sim = freshSim();
  sim.state.snake = [{ x: 10, y: 10 }, { x: 11, y: 10 }, { x: 12, y: 10 }, { x: 12, y: 11 }];
  sim.state.dir = { x: 0, y: -1 };
  sim.state.polarity = 1;
  sim.state.orbs = [{ x: 10, y: 11, polarity: -1, value: 10 }];
  sim.step({ dir: 'up' });
  assert.deepStrictEqual([sim.state.orbs[0].x, sim.state.orbs[0].y], [10, 11]);
});

test('orb pulled onto the head cell is captured the same step', () => {
  const sim = freshSim();
  sim.state.polarity = 1;
  sim.state.orbs = [{ x: 12, y: 9, polarity: -1, value: 25 }];
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.captures, 1);
  assert.strictEqual(sim.state.score, 50);
});

test('magnetic pull crosses the toroidal edge instead of stopping at the seam', () => {
  const sim = freshSim();
  sim.state.snake = [{ x: 31, y: 10 }, { x: 30, y: 10 }, { x: 29, y: 10 }, { x: 28, y: 10 }];
  sim.state.dir = { x: 0, y: 1 };
  sim.state.polarity = 1;
  sim.state.orbs = [{ x: 0, y: 13, polarity: -1, value: 10 }];
  sim.step({ dir: 'down' });
  assert.deepStrictEqual([sim.state.orbs[0].x, sim.state.orbs[0].y], [31, 12]);
});

test('matching EMP contact is measured across the toroidal edge', () => {
  const sim = freshSim({ empCadence: 0 });
  sim.state.snake = [{ x: 31, y: 10 }, { x: 30, y: 10 }, { x: 29, y: 10 }, { x: 28, y: 10 }];
  sim.state.dir = { x: 0, y: 1 };
  sim.state.polarity = 1;
  sim.state.orbs = [];
  sim.state.rings = [{ x: 1, y: 11, r: 1.6, maxR: 4.8, polarity: 1 }];
  sim.step({ dir: 'down' });
  assert.strictEqual(sim.state.empAbsorbed, 1);
  assert.strictEqual(sim.state.rings.length, 0);
});

/* ---------- captures ---------- */

for (const v of VL.ORB_VALUES) {
  test(`opposite-polarity capture of value ${v} pays ${v * 2}`, () => {
    const sim = freshSim();
    sim.state.polarity = 1;
    sim.state.orbs = [{ x: 11, y: 10, polarity: -1, value: v }];
    sim.step({ dir: 'right' });
    assert.strictEqual(sim.state.score, v * 2);
    assert.strictEqual(sim.state.bonusCaptures, 1);
    assert.strictEqual(sim.state.captures, 1);
  });
  test(`same-polarity capture of value ${v} pays face ${v}`, () => {
    const sim = freshSim();
    sim.state.polarity = 1;
    sim.state.orbs = [{ x: 11, y: 10, polarity: 1, value: v }];
    sim.step({ dir: 'right' });
    assert.strictEqual(sim.state.score, v);
    assert.strictEqual(sim.state.bonusCaptures, 0);
  });
}

test('capture adds +22 charge capped at 100', () => {
  const sim = freshSim();
  sim.state.charge = 50;
  sim.state.orbs = [{ x: 11, y: 10, polarity: -1, value: 10 }];
  sim.step({ dir: 'right' });
  const want = Math.min(100, 50 + 4.5 / 8.5 + 22);
  assert.ok(Math.abs(sim.state.charge - want) < 1e-9, `charge ${sim.state.charge}`);
});

test('capture charge caps at exactly 100', () => {
  const sim = freshSim();
  sim.state.charge = 95;
  sim.state.orbs = [{ x: 11, y: 10, polarity: -1, value: 10 }];
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.charge, 100);
});

test('eaten orb is replaced keeping population at 4', () => {
  const sim = VL.createSim({ seed: 6, empCadence: 0 });
  const o = sim.state.orbs[0];
  sim.state.snake = [{ x: o.x - 1, y: o.y }, { x: o.x - 2, y: o.y }, { x: o.x - 3, y: o.y }, { x: o.x - 4, y: o.y }];
  sim.state.polarity = o.polarity;
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.orbs.length, 4);
  assert.strictEqual(sim.state.captures, 1);
});

test('empCadence 1 always spawns a surge after a capture; 0 never does', () => {
  const on = freshSim({ empCadence: 1 });
  on.state.orbs = [{ x: 11, y: 10, polarity: -1, value: 10 }];
  on.step({ dir: 'right' });
  assert.strictEqual(on.state.rings.length, 1);
  const off = freshSim({ empCadence: 0 });
  off.state.orbs = [{ x: 11, y: 10, polarity: -1, value: 10 }];
  off.step({ dir: 'right' });
  assert.strictEqual(off.state.rings.length, 0);
});

for (const seed of SEEDS.slice(0, 8)) {
  test(`EMP surge spawns in bounds at least 6 tiles from head (seed ${seed})`, () => {
    const sim = VL.createSim({ seed, empCadence: 1 });
    const o = sim.state.orbs[0];
    sim.state.snake = [{ x: o.x - 1, y: o.y }, { x: o.x - 2, y: o.y }, { x: o.x - 3, y: o.y }, { x: o.x - 4, y: o.y }];
    sim.state.polarity = o.polarity;
    sim.step({ dir: 'right' });
    assert.strictEqual(sim.state.rings.length, 1);
    const r = sim.state.rings[0];
    const h = sim.state.snake[0];
    assert.ok(r.x >= 4 && r.x <= sim.state.gw - 5, `ring x ${r.x}`);
    assert.ok(r.y >= 4 && r.y <= sim.state.gh - 5, `ring y ${r.y}`);
    assert.ok(Math.abs(r.x - h.x) + Math.abs(r.y - h.y) >= 6, 'spawn too close to head');
    assert.ok(Math.abs(r.r - (0.4 + 3.4 / 8.5)) < 1e-9, `ring grew to ${r.r}`);
    assert.strictEqual(r.maxR, 4.8);
  });
}

/* ---------- EMP contact ---------- */

test('matching surge pays +20 and +15 charge', () => {
  const sim = freshSim();
  sim.state.polarity = 1;
  sim.state.charge = 50;
  sim.state.rings = [{ x: 12, y: 10, r: 0.6, maxR: 4.8, polarity: 1 }];
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.score, 20);
  assert.strictEqual(sim.state.empAbsorbed, 1);
  assert.strictEqual(sim.state.rings.length, 0);
});

test('mismatched surge burns a tail segment but run continues', () => {
  const sim = freshSim();
  sim.state.polarity = 1;
  sim.state.rings = [{ x: 12, y: 10, r: 0.6, maxR: 4.8, polarity: -1 }];
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.snake.length, 3);
  assert.strictEqual(sim.state.empHits, 1);
  assert.strictEqual(sim.state.dead, false);
});

test('mismatched surge at length 3 faults the board', () => {
  const sim = freshSim();
  sim.state.snake = sim.state.snake.slice(0, 3);
  sim.state.polarity = 1;
  sim.state.rings = [{ x: 12, y: 10, r: 0.6, maxR: 4.8, polarity: -1 }];
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.dead, true);
});

test('ring past max radius expires without contact', () => {
  const sim = freshSim();
  sim.state.rings = [{ x: 20, y: 15, r: 4.7, maxR: 4.8, polarity: -1 }];
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.rings.length, 0);
  assert.strictEqual(sim.state.empAbsorbed + sim.state.empHits, 0);
});

test('ring outside the 0.55 contact window does not trigger', () => {
  const sim = freshSim();
  sim.state.polarity = 1;
  sim.state.rings = [{ x: 14, y: 10, r: 0.2, maxR: 4.8, polarity: 1 }];
  sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.empAbsorbed, 0);
  assert.strictEqual(sim.state.rings.length, 1);
});

/* ---------- overclock dash ---------- */

test('dash drains 26 per second equivalent per tick', () => {
  const sim = freshSim();
  sim.state.charge = 60;
  sim.step({ dir: 'right', dash: true });
  assert.ok(Math.abs(sim.state.charge - (60 - 26 / 8.5)) < 1e-9, `charge ${sim.state.charge}`);
});

test('dash yields 1.75x grid steps through the accumulator', () => {
  const sim = freshSim();
  sim.state.orbs = [];
  sim.state.charge = 100;
  for (let i = 0; i < 4; i++) sim.step({ dir: 'right', dash: true });
  assert.strictEqual(sim.state.snake[0].x, 17, 'expected 7 grid steps over 4 dash ticks');
  assert.strictEqual(sim.state.overclockTicks, 4);
  assert.ok(sim.state.traces.size >= 6, `traces ${sim.state.traces.size}`);
});

test('no-dash run covers exactly 4 cells in 4 ticks', () => {
  const sim = freshSim();
  sim.state.orbs = [];
  for (let i = 0; i < 4; i++) sim.step({ dir: 'right' });
  assert.strictEqual(sim.state.snake[0].x, 14);
});

test('dash locks out at minimum charge until released', () => {
  const sim = freshSim();
  sim.state.charge = 6;
  sim.state.orbs = [];
  sim.step({ dash: true });
  assert.strictEqual(sim.state.dashing, true, 'dash should still be engaged above minimum');
  for (let i = 0; i < 10; i++) sim.step({ dash: true });
  assert.strictEqual(sim.state.dashing, false);
  assert.strictEqual(sim.state.dashLock, true);
  sim.step({ dash: false });
  assert.strictEqual(sim.state.dashLock, false);
});

test('charge stays inside [0,100] through a long mixed run', () => {
  for (const seed of SEEDS.slice(0, 5)) {
    const sim = VL.createSim({ seed });
    for (let i = 0; i < 200 && !sim.state.dead; i++) {
      sim.step({ dir: 'right', dash: i % 3 === 0, flip: i % 7 === 0 });
      assert.ok(sim.state.charge >= 0 && sim.state.charge <= 100, `seed ${seed} charge ${sim.state.charge}`);
    }
  }
});

test('dash lays conductive copper trace cells', () => {
  const sim = freshSim();
  sim.state.orbs = [];
  sim.state.charge = 100;
  sim.step({ dir: 'right', dash: true });
  assert.ok(sim.state.traces.size >= 1);
  const seg = Array.from(sim.state.traces)[0].split(',').map(Number);
  assert.strictEqual(seg.length, 4);
});

/* ---------- collision ---------- */

test('running into the body faults the circuit', () => {
  const sim = freshSim();
  sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }];
  sim.state.dir = { x: 0, y: -1 };
  sim.step({ dir: 'up' });
  assert.strictEqual(sim.state.dead, true);
});

test('tail tip is exempt: it vacates the same step', () => {
  const sim = freshSim();
  sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 9, y: 9 }, { x: 10, y: 9 }];
  sim.state.dir = { x: 0, y: -1 };
  sim.step({ dir: 'up' });
  assert.strictEqual(sim.state.dead, false);
});

/* ==================== Determinism ==================== */

for (const seed of [0, 1, 2, 3, 7, 11, 42, 99, 123, 256, 500, 777, 1000, 2026, 4096,
  65535, 99991, 123457, 424242, 31337, 8888, 17, 23, 31, 47, 53, 61, 71, 83, 97]) {
  test(`episode replay is byte-identical for seed ${seed}`, () => {
    const cfg = { seed, policy: 'polarity-hunter', ticks: 120, empCadence: 0.45 };
    const a = VL.runEpisode(cfg);
    const b = VL.runEpisode(cfg);
    assert.strictEqual(VL.canonicalJson(a), VL.canonicalJson(b));
  });
}

for (const policy of VL.POLICY_IDS) {
  test(`policy ${policy} replays identically over 150 ticks`, () => {
    const a = VL.runEpisode({ seed: 77, policy, ticks: 150 });
    const b = VL.runEpisode({ seed: 77, policy, ticks: 150 });
    assert.strictEqual(VL.canonicalJson(a), VL.canonicalJson(b));
  });
}

test('different seeds produce different episodes', () => {
  const a = VL.runEpisode({ seed: 1, policy: 'naive-greedy', ticks: 120 });
  const b = VL.runEpisode({ seed: 2, policy: 'naive-greedy', ticks: 120 });
  assert.notStrictEqual(VL.canonicalJson(a), VL.canonicalJson(b));
});

test('different grids produce different episodes', () => {
  const a = VL.runEpisode({ seed: 1, policy: 'naive-greedy', ticks: 120, grid: 'standard' });
  const b = VL.runEpisode({ seed: 1, policy: 'naive-greedy', ticks: 120, grid: 'wide' });
  assert.notStrictEqual(VL.canonicalJson(a), VL.canonicalJson(b));
});

test('runMatrix replays identically end to end', () => {
  const cfg = { seeds: [3, 4, 5], ticks: 100 };
  assert.strictEqual(VL.canonicalJson(VL.runMatrix(cfg)), VL.canonicalJson(VL.runMatrix(cfg)));
});

/* ==================== Bot policies ==================== */

for (const p of VL.POLICIES) {
  test(`policy ${p.id} emits a well-formed move`, () => {
    const sim = VL.createSim({ seed: 11 });
    const move = p.decide(sim.snapshot());
    assert.ok(move && typeof move === 'object');
    if (move.dir != null) assert.ok(VL.DIR_NAMES.includes(move.dir), `bad dir ${move.dir}`);
    if (move.flip !== undefined) assert.strictEqual(typeof move.flip, 'boolean');
    if (move.dash !== undefined) assert.strictEqual(typeof move.dash, 'boolean');
  });
}

for (const seed of [3, 13, 101, 555]) {
  for (const p of VL.POLICIES) {
    test(`policy ${p.id} survives decide() on seed ${seed} for 80 ticks`, () => {
      const sim = VL.createSim({ seed });
      for (let i = 0; i < 80 && !sim.state.dead; i++) {
        sim.step(p.decide(sim.snapshot()));
      }
      assert.ok(sim.state.tick > 0);
      assert.ok(Number.isFinite(sim.state.score));
      assert.ok(sim.state.charge >= 0 && sim.state.charge <= 100);
    });
  }
}

test('polarity-hunter flips when its target orb matches its charge', () => {
  const sim = VL.createSim({ seed: 5 });
  sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
  sim.state.polarity = 1;
  sim.state.orbs = [{ x: 13, y: 10, polarity: 1, value: 10 }];
  const move = VL.getPolicyById('polarity-hunter').decide(sim.snapshot());
  assert.strictEqual(move.flip, true);
});

test('polarity-hunter does not flip toward an opposite-charge target', () => {
  const sim = VL.createSim({ seed: 5 });
  sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
  sim.state.polarity = 1;
  sim.state.orbs = [{ x: 13, y: 10, polarity: -1, value: 10 }];
  const move = VL.getPolicyById('polarity-hunter').decide(sim.snapshot());
  assert.strictEqual(move.flip, false);
});

test('emp-absorber flips to match the nearest surge ring', () => {
  const sim = VL.createSim({ seed: 5 });
  sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
  sim.state.polarity = 1;
  sim.state.rings = [{ x: 15, y: 10, r: 1, maxR: 4.8, polarity: -1 }];
  const move = VL.getPolicyById('emp-absorber').decide(sim.snapshot());
  assert.strictEqual(move.flip, true);
});

test('emp-absorber absorbs more surges than naive-greedy over a run', () => {
  const a = VL.runEpisode({ seed: 31, policy: 'emp-absorber', ticks: 250, empCadence: 0.9 });
  const b = VL.runEpisode({ seed: 31, policy: 'naive-greedy', ticks: 250, empCadence: 0.9 });
  assert.ok(a.empAbsorbed >= b.empAbsorbed, `absorber ${a.empAbsorbed} < greedy ${b.empAbsorbed}`);
});

test('overclock-combo only dashes with charge and distance', () => {
  const sim = VL.createSim({ seed: 5 });
  sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
  sim.state.charge = 90;
  sim.state.orbs = [{ x: 25, y: 10, polarity: -1, value: 10 }];
  let move = VL.getPolicyById('overclock-combo').decide(sim.snapshot());
  assert.strictEqual(move.dash, true);
  sim.state.charge = 20;
  move = VL.getPolicyById('overclock-combo').decide(sim.snapshot());
  assert.strictEqual(move.dash, false);
  sim.state.charge = 90;
  sim.state.orbs = [{ x: 12, y: 10, polarity: -1, value: 10 }];
  move = VL.getPolicyById('overclock-combo').decide(sim.snapshot());
  assert.strictEqual(move.dash, false);
});

test('portal-router heads for a relay when the trip is shorter', () => {
  const sim = VL.createSim({ seed: 5 });
  sim.state.snake = [{ x: 4, y: 6 }, { x: 4, y: 7 }, { x: 4, y: 8 }, { x: 4, y: 9 }];
  sim.state.orbs = [{ x: 25, y: 15, polarity: -1, value: 10 }];
  const view = sim.snapshot();
  const move = VL.getPolicyById('portal-router').decide(view);
  const land = VL.landingCell(view, VL.DIRS[move.dir]);
  const toPortal = VL.wrapDist(land.x, land.y, 5, 5, view.gw, view.gh);
  const direct = VL.wrapDist(view.head.x, view.head.y, 25, 15, view.gw, view.gh);
  const via = VL.wrapDist(view.head.x, view.head.y, 5, 5, view.gw, view.gh);
  assert.ok(via < direct, 'fixture should favor portal route');
  assert.ok(toPortal <= via, `move ${move.dir} does not approach portal`);
});

test('safeDirs never offers a reversal or a body hit', () => {
  const sim = VL.createSim({ seed: 5 });
  const view = sim.snapshot();
  const dirs = VL.safeDirs(view);
  for (const c of dirs) {
    assert.notDeepStrictEqual(c.d, { x: -view.dir.x, y: -view.dir.y });
    assert.ok(!view.snake.slice(0, -1).some(s => s.x === c.land.x && s.y === c.land.y));
  }
  assert.ok(dirs.length >= 1 && dirs.length <= 3);
});

test('dirAway picks the direction that maximizes distance from a threat', () => {
  const view = {
    head: { x: 10, y: 10 }, dir: { x: 1, y: 0 }, gw: 32, gh: 22,
    snake: [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }],
    portals: [{ x: 5, y: 5 }, { x: 26, y: 16 }]
  };
  const away = VL.dirAway(view, { x: 12, y: 10 });
  assert.strictEqual(away, 'up');
});

test('wrapDist accounts for toroidal edges', () => {
  assert.strictEqual(VL.wrapDist(0, 0, 1, 0, 32, 22), 1);
  assert.strictEqual(VL.wrapDist(0, 0, 31, 0, 32, 22), 1);
  assert.strictEqual(VL.wrapDist(0, 0, 31, 21, 32, 22), 2);
});

/* ==================== Comparator matrix ==================== */

for (const seeds of [[1], [2, 3], [5, 6, 7, 8]]) {
  test(`runMatrix emits seeds x policies rows (${seeds.length} seeds)`, () => {
    const m = VL.runMatrix({ seeds, ticks: 40 });
    assert.strictEqual(m.ok, true);
    assert.strictEqual(m.rows.length, seeds.length * VL.POLICIES.length);
    assert.strictEqual(m.summary.length, VL.POLICIES.length);
    assert.strictEqual(m.config.ticks, 40);
  });
}

for (const pid of VL.POLICY_IDS) {
  test(`summary row for ${pid} carries every metric`, () => {
    const m = VL.runMatrix({ seeds: [9, 10], ticks: 60 });
    const s = m.summary.find(r => r.policy === pid);
    assert.ok(s, 'missing summary row');
    for (const k of ['meanScore', 'bestScore', 'meanTicks', 'aliveRate', 'captures',
      'bonusCaptures', 'bonusRate', 'empAbsorbed', 'empHits', 'portalHops',
      'traceCells', 'overclockTicks', 'series', 'episodes']) {
      assert.ok(k in s, `missing ${k}`);
    }
    assert.strictEqual(s.episodes, 2);
    assert.strictEqual(s.series.length, 61);
    assert.ok(s.bonusRate >= 0 && s.bonusRate <= 1);
    assert.ok(s.aliveRate >= 0 && s.aliveRate <= 1);
    assert.ok(s.bestScore >= s.meanScore);
  });
}

test('matrix rows carry episode metrics without the trail payload', () => {
  const m = VL.runMatrix({ seeds: [4], ticks: 30 });
  for (const r of m.rows) {
    for (const k of ['policy', 'seed', 'grid', 'empCadence', 'ticks', 'alive', 'score',
      'captures', 'bonusCaptures', 'bonusRate', 'empAbsorbed', 'empHits',
      'portalHops', 'traceCells', 'overclockTicks', 'flips', 'finalLength', 'finalCharge']) {
      assert.ok(k in r, `row missing ${k}`);
    }
    assert.strictEqual(r.trail, undefined);
    assert.ok(r.ticks <= 30 && r.ticks >= 0);
  }
});

test('episode trail is monotonic and ends at final score', () => {
  const ep = VL.runEpisode({ seed: 12, policy: 'naive-greedy', ticks: 100, trail: true });
  for (let i = 1; i < ep.trail.length; i++) assert.ok(ep.trail[i] >= ep.trail[i - 1]);
  assert.strictEqual(ep.trail[ep.trail.length - 1], ep.score);
});

test('runMatrix fails closed when every policy id is invalid', () => {
  const m = VL.runMatrix({ seeds: [1], policyIds: ['HACK', 'NOPE'], ticks: 10 });
  assert.strictEqual(m.ok, false);
  assert.strictEqual(m.reason, 'NO_VALID_POLICIES');
});

test('runMatrix filters mixed valid and invalid policy ids', () => {
  const m = VL.runMatrix({ seeds: [1], policyIds: ['naive-greedy', 'HACK'], ticks: 10 });
  assert.strictEqual(m.ok, true);
  assert.deepStrictEqual(m.config.policies, ['naive-greedy']);
});

test('runMatrix clamps hostile seed fanout to the documented maximum', () => {
  const seeds = Array.from({ length: VL.MAX_MATRIX_SEEDS + 9 }, (_, i) => i);
  const m = VL.runMatrix({ seeds, ticks: 1 });
  assert.strictEqual(m.ok, true);
  assert.strictEqual(m.config.seeds.length, VL.MAX_MATRIX_SEEDS);
  assert.strictEqual(m.rows.length, VL.MAX_MATRIX_SEEDS * VL.POLICY_IDS.length);
});

/* ==================== Canonical JSON + digest + brief ==================== */

test('canonicalJson sorts keys and drops functions and undefined', () => {
  const out = VL.canonicalJson({ b: 1, a: 2, f: () => {}, u: undefined });
  assert.strictEqual(out, '{"a":2,"b":1}');
});

test('canonicalJson covers blocked prototype keys', () => {
  const obj = JSON.parse('{"a":1,"__proto__":{"x":1},"constructor":{"y":2}}');
  assert.strictEqual(VL.canonicalJson(obj), '{"__proto__":{"x":1},"a":1,"constructor":{"y":2}}');
});

test('canonicalJson survives circular references', () => {
  const a = { x: 1 };
  a.self = a;
  assert.strictEqual(VL.canonicalJson(a), '{"self":null,"x":1}');
});

test('canonicalJson maps non-finite numbers to null', () => {
  assert.strictEqual(VL.canonicalJson({ a: NaN, b: Infinity, c: -Infinity, d: 3 }), '{"a":null,"b":null,"c":null,"d":3}');
});

test('buildAuditBrief stamps a 64-hex digest over a real matrix', () => {
  const brief = VL.buildAuditBrief(VL.runMatrix({ seeds: [1, 2], ticks: 60 }));
  assert.match(brief.auditDigest, /^[0-9a-f]{64}$/);
  assert.strictEqual(brief.format, VL.BRIEF_FORMAT);
  assert.strictEqual(brief.summary.length, VL.POLICIES.length);
});

test('same matrix yields the identical digest', () => {
  const mk = () => VL.buildAuditBrief(VL.runMatrix({ seeds: [3], ticks: 50 }));
  assert.strictEqual(mk().auditDigest, mk().auditDigest);
});

test('brief cache returns the same frozen object for the same state key', () => {
  const m1 = VL.runMatrix({ seeds: [3], ticks: 50 });
  const m2 = VL.runMatrix({ seeds: [3], ticks: 50 });
  const a = VL.buildAuditBrief(m1);
  const b = VL.buildAuditBrief(m2);
  assert.strictEqual(a, b);
  assert.ok(Object.isFrozen(a));
  assert.ok(Object.isFrozen(a.config));
  assert.ok(Object.isFrozen(a.summary));
});

test('brief cache evicts oldest entries once the cap is exceeded', () => {
  const seed = 612000;
  const first = VL.buildAuditBrief(VL.runMatrix({ seeds: [seed], ticks: 1 }));
  for (let i = 1; i <= VL.MAX_BRIEF_CACHE + 3; i++) {
    VL.buildAuditBrief(VL.runMatrix({ seeds: [seed + i], ticks: 1 }));
  }
  const again = VL.buildAuditBrief(VL.runMatrix({ seeds: [seed], ticks: 1 }));
  assert.notStrictEqual(again, first);
  assert.strictEqual(VL.verifyAuditBrief(again).ok, true);
});

test('brief payload embeds determinism proof over the episode rows', () => {
  const m = VL.runMatrix({ seeds: [3], ticks: 40 });
  const brief = VL.buildAuditBrief(m);
  const want = VL.sha256Hex(VL.canonicalJson(m.rows));
  assert.strictEqual(brief.determinism.episodesDigest, want);
});

test('verifyAuditBrief accepts the stamped brief', () => {
  const brief = VL.buildAuditBrief(VL.runMatrix({ seeds: [8], ticks: 40 }));
  const r = VL.verifyAuditBrief(brief);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.reason, 'OK');
});

test('verifyAuditBrief rejects malformed input shapes', () => {
  for (const bad of [null, undefined, 42, 'x', [], ['a']]) {
    const r = VL.verifyAuditBrief(bad);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'MALFORMED_BRIEF');
  }
});

test('verifyAuditBrief rejects missing and malformed digests', () => {
  const brief = VL.buildAuditBrief(VL.runMatrix({ seeds: [8], ticks: 30 }));
  const noDigest = VL.tamperAuditBrief(brief);
  delete noDigest.auditDigest;
  assert.strictEqual(VL.verifyAuditBrief(noDigest).reason, 'MISSING_DIGEST');
  const badHex = JSON.parse(JSON.stringify(brief));
  badHex.auditDigest = 'zzzz';
  assert.strictEqual(VL.verifyAuditBrief(badHex).reason, 'MISSING_DIGEST');
});

test('verifyAuditBrief flags a tampered score', () => {
  const brief = VL.buildAuditBrief(VL.runMatrix({ seeds: [8], ticks: 40 }));
  const t = VL.tamperAuditBrief(brief);
  const r = VL.verifyAuditBrief(t);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'DIGEST_MISMATCH');
  assert.strictEqual(r.expectedDigest.length, 64);
});

test('tamperAuditBrief mutates exactly one score point', () => {
  const brief = VL.buildAuditBrief(VL.runMatrix({ seeds: [8], ticks: 40 }));
  const t = VL.tamperAuditBrief(brief);
  assert.strictEqual(t.rows[0].score, brief.rows[0].score + 1);
  assert.strictEqual(t.auditDigest, brief.auditDigest);
});

test('tamperAuditBrief falls back to tool-field edit when rows are absent', () => {
  const brief = { format: 'X', tool: 'snek-volt-lab', auditDigest: 'a'.repeat(64) };
  const t = VL.tamperAuditBrief(brief);
  assert.strictEqual(t.tool, 'snek-volt-lab ');
});

test('deepFreeze makes the brief immutable', () => {
  const brief = VL.buildAuditBrief(VL.runMatrix({ seeds: [8], ticks: 30 }));
  assert.throws(() => { 'use strict'; brief.tool = 'hax'; }, TypeError);
});

test('deepFreeze survives circular references without recursion overflow', () => {
  const a = { x: 1 };
  a.self = a;
  const frozen = VL.deepFreeze(a);
  assert.strictEqual(frozen, a);
  assert.ok(Object.isFrozen(a));
});

test('buildAuditBrief canonicalizes circular matrix input without freezing the source', () => {
  const m = VL.runMatrix({ seeds: [8], ticks: 30 });
  m.rows[0].self = m.rows[0];
  const brief = VL.buildAuditBrief(m);
  assert.match(brief.auditDigest, /^[0-9a-f]{64}$/);
  assert.strictEqual(VL.verifyAuditBrief(brief).ok, true);
  assert.strictEqual(brief.rows[0].self, null);
  assert.ok(!Object.isFrozen(m.rows[0]), 'source matrix row was frozen as a side effect');
});

/* ==================== Exports ==================== */

const exportBrief = () => VL.buildAuditBrief(VL.runMatrix({ seeds: [21, 22], ticks: 50 }));

test('JSON export parses and carries the digest field', () => {
  const brief = exportBrief();
  const parsed = JSON.parse(VL.exportJsonBrief(brief));
  assert.strictEqual(parsed.auditDigest, brief.auditDigest);
  assert.strictEqual(parsed.format, VL.BRIEF_FORMAT);
});

test('CSV export stamps the same digest in the provenance header', () => {
  const brief = exportBrief();
  const csv = VL.exportCsvBrief(brief);
  assert.ok(csv.includes('# sha256 ' + brief.auditDigest));
  assert.ok(csv.startsWith('# snek-volt audited telemetry brief'));
  assert.ok(csv.includes('emp-cadence'));
});

test('CSV export emits one summary row per policy', () => {
  const brief = exportBrief();
  const csv = VL.exportCsvBrief(brief);
  const lines = csv.trim().split('\n').filter(l => !l.startsWith('#'));
  assert.strictEqual(lines.length, VL.POLICIES.length + 1);
  for (const pid of VL.POLICY_IDS) assert.ok(csv.includes(pid), `missing ${pid}`);
});

test('Markdown export stamps the digest in the footer', () => {
  const brief = exportBrief();
  const md = VL.exportMarkdownBrief(brief);
  assert.ok(md.includes('sha256: ' + brief.auditDigest));
  assert.ok(md.includes('| Policy |'));
  assert.ok(md.includes('emp-absorber'));
});

test('on-page, JSON, CSV and Markdown digests are identical', () => {
  const brief = exportBrief();
  const d = brief.auditDigest;
  assert.ok(VL.exportJsonBrief(brief).includes(d));
  assert.ok(VL.exportCsvBrief(brief).includes(d));
  assert.ok(VL.exportMarkdownBrief(brief).includes(d));
});

const csvCases = [
  ['=CMD()', "'=CMD()"], ['+SUM(A1)', "'+SUM(A1)"], ['-10+1', "'-10+1"], ['@x', "'@x"],
  ['\t=1+1', "'\t=1+1"], ['\r=1', '"\'\r=1"'], ['plain', 'plain'], ['a,b', '"a,b"'],
  ['she said "hi"', '"she said ""hi"""'], ['line\nbreak', '"line\nbreak"'],
  ['', ''], [null, ''], [undefined, ''], [123, '123'], ['  =x', "'  =x"],
  ['=cmd() and, more', '"\'=cmd() and, more"']
];
csvCases.forEach(([inp, want], i) => {
  test(`csvEscapeCell case ${i}: ${JSON.stringify(inp)} -> ${JSON.stringify(want)}`, () => {
    assert.strictEqual(VL.csvEscapeCell(inp), want);
  });
});

/* ==================== #sv= bookmark codec ==================== */

for (const p of VL.POLICY_IDS) {
  for (const g of VL.GRID_IDS) {
    for (const e of [0, 0.45, 0.9]) {
      test(`#sv= round-trips policy=${p} grid=${g} emp=${e}`, () => {
        const src = { v: 1, s: 4242, p, e, g };
        const h = VL.encodeBookmarkHash(src);
        assert.ok(typeof h === 'string' && h.startsWith('#sv='), `encode ${h}`);
        const d = VL.decodeBookmarkHash(h);
        assert.strictEqual(d.ok, true, d.reason);
        assert.deepStrictEqual(d.state, { v: 1, s: 4242, p, e, g });
      });
    }
  }
}

for (const s of [0, 1, 4294967295, 123456789]) {
  test(`#sv= round-trips seed ${s}`, () => {
    const d = VL.decodeBookmarkHash(VL.encodeBookmarkHash({ v: 1, s }));
    assert.strictEqual(d.ok, true);
    assert.strictEqual(d.state.s, s >>> 0);
  });
}

test('#sv= decode fills defaults for optional fields', () => {
  const d = VL.decodeBookmarkHash(VL.encodeBookmarkHash({ v: 1, s: 7 }));
  assert.strictEqual(d.state.p, VL.POLICY_IDS[0]);
  assert.strictEqual(d.state.e, VL.DEFAULT_EMP_CADENCE);
  assert.strictEqual(d.state.g, 'standard');
});

test('#sv= decodes from a full URL string, not just a bare hash', () => {
  const h = VL.encodeBookmarkHash({ v: 1, s: 9, p: 'portal-router' });
  const d = VL.decodeBookmarkHash('https://aariv.me/snek-volt/' + h);
  assert.strictEqual(d.ok, true);
  assert.strictEqual(d.state.p, 'portal-router');
});

const hostileHashPayloads = [
  '{"v":1,"s":7,"__proto__":{"x":1}}',
  '{"v":1,"s":7,"constructor":{"x":1}}',
  '{"v":1,"s":7,"prototype":{"x":1}}',
  '{"v":2,"s":7}', '{"v":0,"s":7}', '{"v":"1","s":7}',
  '{"s":7}', '{"v":1}', '{"v":1,"s":-1}', '{"v":1,"s":1.5}',
  '{"v":1,"s":"abc"}', '{"v":1,"s":4294967296}',
  '{"v":1,"s":7,"e":-0.1}', '{"v":1,"s":7,"e":1.1}', '{"v":1,"s":7,"e":"x"}', '{"v":1,"s":7,"e":null}',
  '{"v":1,"s":7,"g":"HACK"}', '{"v":1,"s":7,"g":32}', '{"v":1,"s":7,"g":null}',
  '{"v":1,"s":7,"p":"HACK"}', '{"v":1,"s":7,"p":42}', '{"v":1,"s":7,"p":null}',
  'not json', '[1,2,3]', '"str"', '42', 'null', 'true', '{"v":1,"s":7',
  '{"v":1,"s":7,}', '{v:1,s:7}'
];
hostileHashPayloads.forEach((raw, i) => {
  test(`#sv= rejects hostile payload ${i}: ${raw.slice(0, 34)}`, () => {
    const res = VL.decodeBookmarkHash('#sv=' + VL.b64urlEncodeText(raw));
    assert.strictEqual(res.ok, false, `accepted ${raw}`);
  });
});

const hostileHashInputs = ['#sv=', '#sv=!!!', '#sv=AAAA', '#sv=A', '#', '', '   ',
  '#sv=' + 'A'.repeat(5000), null, undefined, 42, {}, [], NaN, 'sv='];
hostileHashInputs.forEach((inp, i) => {
  test(`#sv= rejects garbage input ${i}: ${JSON.stringify(String(inp && inp.slice ? inp.slice(0, 24) : inp))}`, () => {
    const res = VL.decodeBookmarkHash(inp);
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.state, null);
  });
});

test('#sv= encode returns null for unencodable states', () => {
  for (const bad of [null, {}, { v: 2, s: 1 }, { v: 1, s: -1 }, { v: 1, s: 'x' }, 'str', 5]) {
    assert.strictEqual(VL.encodeBookmarkHash(bad), null, `encoded ${JSON.stringify(bad)}`);
  }
});

test('#sv= normalization ignores unknown extra keys', () => {
  const d = VL.decodeBookmarkHash(VL.encodeBookmarkHash({ v: 1, s: 7, extra: { deep: [1, 2] }, z: 'ok' }));
  assert.strictEqual(d.ok, true);
  assert.strictEqual(d.state.s, 7);
  assert.ok(!('extra' in d.state) && !('z' in d.state), 'extra keys leaked into state');
});

test('#sv= seed requires a real number, not a numeric-looking or boolean value', () => {
  for (const s of ['7', true, false]) {
    assert.strictEqual(VL.normalizeBookmarkState({ v: 1, s }), null, `accepted ${typeof s}`);
    assert.strictEqual(VL.encodeBookmarkHash({ v: 1, s }), null, `encoded ${typeof s}`);
  }
});

test('#sv= rejects trailing characters after the token', () => {
  const h = VL.encodeBookmarkHash({ v: 1, s: 9, p: 'portal-router' });
  for (const suffix of ['!!!', '&x=1', '/extra']) {
    const d = VL.decodeBookmarkHash(h + suffix);
    assert.strictEqual(d.ok, false, `accepted suffix ${suffix}`);
    assert.strictEqual(d.state, null);
  }
});

test('b64url text codec round-trips arbitrary utf8', () => {
  for (const s of ['a', 'sv state', 'caf\u00e9', '\u00fcber-volt', 'line\nbreak']) {
    assert.strictEqual(VL.b64urlDecodeText(VL.b64urlEncodeText(s)), s, `round-trip ${JSON.stringify(s)}`);
  }
});

test('b64url decoder rejects malformed tokens', () => {
  for (const t of ['', '!!!', 'A', null, 5, 'A'.repeat(5000), 'ab=c']) {
    assert.strictEqual(VL.b64urlDecodeText(t), null, `accepted ${String(t).slice(0, 20)}`);
  }
});

test('b64url decoder requires canonical zero padding bits', () => {
  assert.strictEqual(VL.b64urlDecodeText('AA'), '\0');
  assert.strictEqual(VL.b64urlDecodeText('AAA'), '\0\0');
  assert.strictEqual(VL.b64urlDecodeText('AB'), null);
  assert.strictEqual(VL.b64urlDecodeText('AAB'), null);
  assert.strictEqual(VL.b64urlDecodeText('AAC'), null);
});

/* ==================== In-page self-test battery ==================== */

const selfTestReport = VL.runLabSelfTests();

test('in-page self-test battery reports at least 16 checks', () => {
  assert.ok(selfTestReport.total >= 16, `total ${selfTestReport.total}`);
});

test('in-page self-test battery is fully green', () => {
  assert.strictEqual(selfTestReport.ok, true, JSON.stringify(selfTestReport.results.filter(r => !r.ok)));
});

for (const r of selfTestReport.results) {
  test(`self-test ${r.id} passes`, () => {
    assert.strictEqual(r.ok, true, r.detail);
    assert.ok(r.name.length > 4);
  });
}

/* ==================== Hostile sweep across the public API ==================== */

test('createSim survives hostile configs', () => {
  for (const bad of [null, undefined, 42, 'x', [], { seed: NaN }, { seed: 'x' },
    { grid: 'HACK' }, { empCadence: NaN }, { empCadence: 'x' }, { seed: {}, grid: [] }]) {
    const sim = VL.createSim(bad);
    assert.strictEqual(sim.state.snake.length, 4, `broke on ${JSON.stringify(bad)}`);
    assert.ok(sim.state.charge >= 0 && sim.state.charge <= 100);
  }
});

test('sim.step survives hostile inputs', () => {
  const sim = freshSim();
  for (const bad of [null, undefined, 42, 'x', [], { dir: 'diagonal' }, { dir: { x: 2, y: 2 } },
    { dir: { x: 0.5, y: 0.5 } }, { dir: { x: 'a', y: 0 } }, { flip: 'yes' }, { dash: 1 }]) {
    sim.step(bad);
  }
  assert.ok(sim.state.tick >= 1);
  assert.ok(Number.isFinite(sim.state.score));
  assert.ok(sim.state.charge >= 0 && sim.state.charge <= 100);
});

test('sim.step string dir "diagonal" is ignored, object dir must be unit vector', () => {
  const sim = freshSim();
  sim.step({ dir: 'diagonal' });
  assert.deepStrictEqual(sim.state.snake[0], { x: 11, y: 10 });
  sim.step({ dir: { x: 1, y: 1 } });
  assert.strictEqual(sim.state.dir.x, 1);
  assert.strictEqual(sim.state.dir.y, 0);
});

test('runEpisode survives hostile options', () => {
  for (const bad of [null, { seed: NaN }, { ticks: -5 }, { ticks: 'x' }, { policy: 'HACK' },
    { grid: 'HACK' }, { empCadence: 'x' }]) {
    const ep = VL.runEpisode(bad);
    assert.ok(Number.isFinite(ep.score), `broke on ${JSON.stringify(bad)}`);
    assert.ok(ep.ticks >= 0);
  }
});

test('runMatrix survives hostile options', () => {
  for (const bad of [null, { seeds: 'x' }, { seeds: [NaN, 'z'] }, { ticks: -1 }, { grid: 42 }]) {
    const m = VL.runMatrix(bad);
    assert.strictEqual(m.ok, true, `broke on ${JSON.stringify(bad)}`);
    assert.ok(m.rows.length > 0);
  }
});

test('verifyAuditBrief on hostile digest fields never throws', () => {
  for (const bad of [{ auditDigest: 42 }, { auditDigest: '' }, { auditDigest: null },
    { auditDigest: 'g'.repeat(64) }, { auditDigest: 'A'.repeat(64) }]) {
    const r = VL.verifyAuditBrief(bad);
    assert.strictEqual(r.ok, false, `accepted ${JSON.stringify(bad)}`);
  }
});

test('exports degrade cleanly on garbage briefs', () => {
  assert.strictEqual(VL.exportJsonBrief(null), 'null');
  assert.strictEqual(VL.exportCsvBrief(null), '');
  assert.strictEqual(VL.exportCsvBrief(42), '');
  assert.strictEqual(VL.exportMarkdownBrief(null), '');
  assert.strictEqual(VL.exportMarkdownBrief([1, 2]), '');
});

/* ==================== Integration with the page ==================== */

test('index.html loads volt-lab.js', () => {
  assert.match(html, /<script\s+src="volt-lab\.js"><\/script>/);
});

test('index.html hosts the lab section with all required controls', () => {
  for (const id of ['lab', 'lab-seed', 'lab-grid', 'lab-emp', 'lab-run', 'lab-digest',
    'lab-table', 'lab-tbody', 'lab-chart', 'lab-field', 'lab-exp-json', 'lab-exp-csv',
    'lab-exp-md', 'lab-share', 'lab-verify', 'lab-tamper', 'lab-status',
    'lab-selftest', 'lab-testcount', 'lab-testlist']) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
});

test('index.html wires the lab: hash codec, matrix, brief, self-tests', () => {
  for (const needle of ['decodeBookmarkHash', 'encodeBookmarkHash', 'runMatrix',
    'buildAuditBrief', 'verifyAuditBrief', 'tamperAuditBrief', 'runLabSelfTests',
    'exportJsonBrief', 'exportCsvBrief', 'exportMarkdownBrief']) {
    assert.ok(html.includes(needle), `missing ${needle} call`);
  }
});

test('game keyboard handler guards text fields', () => {
  assert.match(html, /tgt\.tagName === "INPUT" \|\| tgt\.tagName === "TEXTAREA" \|\| tgt\.tagName === "SELECT"/);
});

test('inline scripts in index.html still parse', () => {
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(blocks.length >= 2, 'expected game + lab script blocks');
  for (const b of blocks) new Function(b);
});

test('index.html keeps zero external script or resource references', () => {
  const refs = [...html.matchAll(/(?:src|href)\s*=\s*"(https?:)?\/\/[^"]*"/g)];
  assert.strictEqual(refs.length, 0, `external refs: ${refs.map(m => m[0]).join(', ')}`);
});

test('volt-lab.js and index.html contain no em or en dashes', () => {
  const dash = /[\u2013\u2014]/;
  assert.ok(!dash.test(labSrc), 'em/en dash in volt-lab.js');
  assert.ok(!dash.test(html), 'em/en dash in index.html');
});

test('volt-lab.js is a valid CommonJS module and UMD global', () => {
  assert.strictEqual(typeof VL, 'object');
  assert.strictEqual(typeof VL.runLabSelfTests, 'function');
  assert.ok(labSrc.includes('root.VoltLab = factory()'));
  assert.ok(labSrc.includes('module.exports = factory()'));
});

test('game constants in the lab match the web build in index.html', () => {
  assert.match(html, /const GW = 32, GH = 22/);
  assert.strictEqual(VL.getGridPreset('standard').w, 32);
  assert.strictEqual(VL.getGridPreset('standard').h, 22);
  assert.match(html, /DASH_RATE = 1\.75/);
  assert.strictEqual(VL.DASH_RATE, 1.75);
  assert.match(html, /DASH_DRAIN = 26, CHARGE_REGEN = 4\.5, DASH_MIN = 2/);
  assert.strictEqual(VL.DASH_DRAIN, 26);
  assert.strictEqual(VL.CHARGE_REGEN, 4.5);
  assert.strictEqual(VL.DASH_MIN, 2);
});
