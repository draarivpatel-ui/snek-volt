'use strict';

/*
 * Snek Volt Circuit Dynamics and Bot-Policy Telemetry Lab.
 * Pure JS, zero dependencies, UMD (browser global VoltLab + CommonJS).
 *
 * The board simulator mirrors the web build in index.html step for step:
 * toroidal grid, polarity reversal, 3-tile opposite-charge magnetic pull
 * with a 2x voltage multiplier, 0..100% overclock charge at 1.75x grid
 * speed, paired phase-relay portals that preserve momentum and polarity,
 * and expanding EMP rings that pay +20 on a polarity match or cost a tail
 * segment on a mismatch. One tick equals one grid step at the 16 MHz
 * reference clock (8.5 steps per second), so dt = 1/8.5 per tick.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.VoltLab = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  /* ---------- Lab constants ---------- */

  const LAB_VERSION = 1;
  const BRIEF_FORMAT = 'SNEKVOLT_LAB_BRIEF_V1';
  const BRIEF_DISCLOSURE = 'Deterministic local simulation of the Snek Volt circuit board. No live gameplay input and no network calls are involved.';
  const BOOKMARK_PREFIX = 'sv=';
  const BOOKMARK_VERSION = 1;
  const B64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const B64URL_RE = /^[A-Za-z0-9_-]+$/;
  const BLOCKED_STATE_KEYS = ['__proto__', 'prototype', 'constructor'];

  /* Board rules mirrored from index.html (16 MHz reference clock). */
  const CLOCK_RATE = 8.5;
  const TICK_DT = 1 / CLOCK_RATE;
  const DASH_RATE = 1.75;
  const DASH_DRAIN = 26;
  const CHARGE_REGEN = 4.5;
  const DASH_MIN = 2;
  const CHARGE_START = 65;
  const CHARGE_MAX = 100;
  const ORB_CHARGE = 22;
  const EMP_CHARGE = 15;
  const EMP_BONUS = 20;
  const PORTAL_BONUS = 5;
  const MAGNET_RADIUS = 3;
  const ORB_VALUES = [10, 15, 25];
  const ORB_TRIES = 300;
  const EMP_TRIES = 30;
  const EMP_MIN_DIST = 6;
  const EMP_R0 = 0.4;
  const EMP_MAX_R = 4.8;
  const EMP_GROWTH = 3.4;
  const EMP_HIT_WINDOW = 0.55;
  const DEFAULT_SEED = 7;
  const DEFAULT_TICKS = 250;
  const MAX_TICKS = 5000;
  const MAX_MATRIX_SEEDS = 64;
  const MAX_BRIEF_CACHE = 32;
  const DEFAULT_EMP_CADENCE = 0.45;

  const GRID_PRESETS = Object.freeze([
    { id: 'standard', label: 'Standard 32 x 22', w: 32, h: 22 },
    { id: 'compact', label: 'Compact 20 x 14', w: 20, h: 14 },
    { id: 'wide', label: 'Wide 44 x 26', w: 44, h: 26 }
  ]);
  const GRID_IDS = Object.freeze(GRID_PRESETS.map((g) => g.id));

  const DIRS = Object.freeze({
    up: Object.freeze({ x: 0, y: -1 }),
    down: Object.freeze({ x: 0, y: 1 }),
    left: Object.freeze({ x: -1, y: 0 }),
    right: Object.freeze({ x: 1, y: 0 })
  });
  const DIR_NAMES = Object.freeze(Object.keys(DIRS));

  /* ---------- Pure JS SHA-256 (FIPS 180-4) ---------- */

  const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  function utf8Bytes(str) {
    const s = String(str);
    const out = [];
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length &&
        s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) < 0xe000) {
        const c2 = s.charCodeAt(++i);
        const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        out.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      } else if (c >= 0xd800 && c < 0xe000) {
        out.push(0xef, 0xbf, 0xbd);
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 8) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return out;
  }

  function sha256Hex(input) {
    const bytes = utf8Bytes(input);
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) {
      bytes.push(0x00);
    }
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    bytes.push(
      (hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff,
      (lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff
    );

    const H = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);
    const W = new Uint32Array(64);

    for (let offset = 0; offset < bytes.length; offset += 64) {
      for (let i = 0; i < 16; i++) {
        const j = offset + i * 4;
        W[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
      }
      for (let i = 16; i < 64; i++) {
        const s0 = (rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3)) >>> 0;
        const s1 = (rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10)) >>> 0;
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }

      let a = H[0], b = H[1], c = H[2], d = H[3];
      let e = H[4], f = H[5], g = H[6], h = H[7];

      for (let i = 0; i < 64; i++) {
        const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        const ch = ((e & f) ^ ((~e) & g)) >>> 0;
        const temp1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
        const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        const temp2 = (S0 + maj) >>> 0;

        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }

      H[0] = (H[0] + a) >>> 0;
      H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0;
      H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0;
      H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0;
      H[7] = (H[7] + h) >>> 0;
    }

    let hex = '';
    for (let i = 0; i < 8; i++) {
      hex += H[i].toString(16).padStart(8, '0');
    }
    return hex;
  }

  /* ---------- Deterministic seeded PRNG (mulberry32) ---------- */

  function createRng(seed) {
    let a = normalizeSeed(seed);
    const next = function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.int = function (n) {
      return Math.floor(next() * n);
    };
    return next;
  }

  /* ---------- Config normalization (hostile-input safe) ---------- */

  function normalizeSeed(v, dflt) {
    const fallback = dflt === undefined ? DEFAULT_SEED : dflt;
    if (typeof v !== 'number' && typeof v !== 'string') return fallback;
    if (typeof v === 'string' && v.trim() === '') return fallback;
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return n >>> 0;
  }

  function numeric(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '') return Number(v);
    return NaN;
  }

  function normalizeTicks(v, dflt) {
    const fallback = dflt === undefined ? DEFAULT_TICKS : dflt;
    const n = numeric(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(1, Math.min(MAX_TICKS, Math.floor(Math.abs(n))));
  }

  function normalizeEmpCadence(v, dflt) {
    const fallback = dflt === undefined ? DEFAULT_EMP_CADENCE : dflt;
    const n = numeric(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1, n));
  }

  function getGridPreset(id) {
    return GRID_PRESETS.find((g) => g.id === id) || null;
  }

  function normalizeGridId(v, dflt) {
    const fallback = dflt === undefined ? 'standard' : dflt;
    if (typeof v !== 'string') return fallback;
    return getGridPreset(v) ? v : fallback;
  }

  function getPolicyById(id) {
    return POLICIES.find((p) => p.id === id) || null;
  }

  function normalizePolicyId(v, dflt) {
    const fallback = dflt === undefined ? POLICIES[0].id : dflt;
    if (typeof v !== 'string') return fallback;
    return getPolicyById(v) ? v : fallback;
  }

  function normalizeSimConfig(cfg) {
    const c = (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) ? cfg : {};
    const grid = getGridPreset(normalizeGridId(c.grid, 'standard'));
    return {
      seed: normalizeSeed(c.seed),
      grid,
      empCadence: normalizeEmpCadence(c.empCadence)
    };
  }

  /* ---------- Deterministic seeded board simulator ---------- */

  function cellKey(x, y) { return x + ',' + y; }

  function torusAxisDelta(from, to, size) {
    let delta = to - from;
    const half = size / 2;
    if (delta > half) delta -= size;
    else if (delta < -half) delta += size;
    return delta;
  }

  function torusManhattan(ax, ay, bx, by, gw, gh) {
    return Math.abs(torusAxisDelta(ax, bx, gw)) + Math.abs(torusAxisDelta(ay, by, gh));
  }

  function createSim(cfg) {
    const conf = normalizeSimConfig(cfg);
    const gw = conf.grid.w;
    const gh = conf.grid.h;
    const rng = createRng(conf.seed);
    const cx = gw >> 1, cy = gh >> 1;
    const portals = [{ x: 5, y: 5 }, { x: gw - 6, y: gh - 6 }];

    const state = {
      gw, gh,
      seed: conf.seed,
      gridId: conf.grid.id,
      empCadence: conf.empCadence,
      tick: 0,
      dead: false,
      snake: [{ x: cx, y: cy }, { x: cx - 1, y: cy }, { x: cx - 2, y: cy }, { x: cx - 3, y: cy }],
      dir: { x: 1, y: 0 },
      polarity: 1,
      score: 0,
      charge: CHARGE_START,
      dashing: false,
      dashLock: false,
      orbs: [],
      rings: [],
      traces: new Set(),
      accum: 0,
      portals,
      captures: 0,
      bonusCaptures: 0,
      empAbsorbed: 0,
      empHits: 0,
      portalHops: 0,
      overclockTicks: 0,
      flips: 0
    };

    function isFree(x, y) {
      return !state.snake.some((s) => s.x === x && s.y === y)
        && !portals.some((p) => p.x === x && p.y === y)
        && !state.orbs.some((o) => o.x === x && o.y === y);
    }

    function spawnOrb() {
      for (let n = 0; n < ORB_TRIES; n++) {
        const x = 1 + rng.int(gw - 2);
        const y = 1 + rng.int(gh - 2);
        if (isFree(x, y)) {
          state.orbs.push({ x, y, polarity: rng() < 0.5 ? 1 : -1, value: ORB_VALUES[rng.int(3)] });
          return;
        }
      }
    }

    function spawnEmp() {
      const head = state.snake[0];
      for (let n = 0; n < EMP_TRIES; n++) {
        const x = 4 + rng.int(gw - 8);
        const y = 4 + rng.int(gh - 8);
        if (torusManhattan(x, y, head.x, head.y, gw, gh) >= EMP_MIN_DIST) {
          state.rings.push({ x, y, r: EMP_R0, maxR: EMP_MAX_R, polarity: rng() < 0.5 ? 1 : -1 });
          return;
        }
      }
    }

    function addTrace(x1, y1, x2, y2) {
      const adjacent = Math.abs(x1 - x2) + Math.abs(y1 - y2) === 1;
      const seg = adjacent ? [x1, y1, x2, y2] : [x1, y1, x1, y1];
      state.traces.add(seg.join(','));
    }

    function pullOrbs(hx, hy) {
      for (const o of state.orbs) {
        const dx = torusAxisDelta(o.x, hx, gw);
        const dy = torusAxisDelta(o.y, hy, gh);
        const d = Math.abs(dx) + Math.abs(dy);
        if (d <= MAGNET_RADIUS && d > 0 && o.polarity !== state.polarity) {
          const nx = (o.x + Math.sign(dx) + gw) % gw;
          const ny = (o.y + Math.sign(dy) + gh) % gh;
          const portalHit = portals.some((p) => p.x === nx && p.y === ny);
          const orbHit = state.orbs.some((other) => other !== o && other.x === nx && other.y === ny);
          const bodyHit = state.snake.slice(1).some((s) => s.x === nx && s.y === ny);
          if (!portalHit && !orbHit && !bodyHit) {
            o.x = nx;
            o.y = ny;
          }
        }
      }
    }

    function updateRings(dt) {
      const h = state.snake[0];
      for (const ring of state.rings.slice()) {
        ring.r += dt * EMP_GROWTH;
        const d = Math.hypot(torusAxisDelta(ring.x, h.x, gw), torusAxisDelta(ring.y, h.y, gh));
        if (Math.abs(d - ring.r) < EMP_HIT_WINDOW) {
          state.rings.splice(state.rings.indexOf(ring), 1);
          if (ring.polarity === state.polarity) {
            state.score += EMP_BONUS;
            state.charge = Math.min(CHARGE_MAX, state.charge + EMP_CHARGE);
            state.empAbsorbed += 1;
          } else {
            state.empHits += 1;
            if (state.snake.length > 3) {
              state.snake.pop();
            } else {
              state.dead = true;
              return;
            }
          }
        } else if (ring.r >= ring.maxR) {
          state.rings.splice(state.rings.indexOf(ring), 1);
        }
      }
    }

    function normalizeInput(input) {
      const inp = (input && typeof input === 'object') ? input : {};
      let dirVec = null;
      if (typeof inp.dir === 'string' && DIRS[inp.dir]) {
        dirVec = DIRS[inp.dir];
      } else if (inp.dir && typeof inp.dir === 'object' &&
        Number.isSafeInteger(inp.dir.x) && Number.isSafeInteger(inp.dir.y) &&
        Math.abs(inp.dir.x) + Math.abs(inp.dir.y) === 1) {
        dirVec = { x: inp.dir.x, y: inp.dir.y };
      }
      return { dir: dirVec, flip: inp.flip === true, dash: inp.dash === true };
    }

    /* One grid step. Mirrors index.html step(): portal teleport, slice(0,-1)
       body collision, trace laying while dashing, magnetic pull, then capture. */
    function gridStep() {
      const head = state.snake[0];
      let nx = (head.x + state.dir.x + gw) % gw;
      let ny = (head.y + state.dir.y + gh) % gh;

      const pi = portals.findIndex((p) => p.x === nx && p.y === ny);
      if (pi !== -1) {
        const out = portals[1 - pi];
        nx = (out.x + state.dir.x + gw) % gw;
        ny = (out.y + state.dir.y + gh) % gh;
        state.score += PORTAL_BONUS;
        state.portalHops += 1;
      }

      if (state.snake.slice(0, -1).some((s) => s.x === nx && s.y === ny)) {
        state.dead = true;
        return;
      }

      if (state.dashing) addTrace(head.x, head.y, nx, ny);
      state.snake.unshift({ x: nx, y: ny });
      pullOrbs(nx, ny);

      const idx = state.orbs.findIndex((o) => o.x === nx && o.y === ny);
      if (idx !== -1) {
        const o = state.orbs[idx];
        const bonus = o.polarity !== state.polarity;
        state.score += o.value * (bonus ? 2 : 1);
        state.charge = Math.min(CHARGE_MAX, state.charge + ORB_CHARGE);
        state.captures += 1;
        if (bonus) state.bonusCaptures += 1;
        state.orbs.splice(idx, 1);
        spawnOrb();
        if (rng() < state.empCadence) spawnEmp();
      } else {
        state.snake.pop();
      }
    }

    /* One tick = one animation frame at the 16 MHz reference clock
       (dt = 1/8.5 s). Charge drains or regen once per frame, then the step
       accumulator runs rate * (dashing ? 1.75 : 1) grid steps, then EMP
       rings expand. Mirrors the frame loop in index.html. */
    function step(input) {
      if (state.dead) return state;
      state.tick += 1;
      const inp = normalizeInput(input);

      if (inp.flip) {
        state.polarity *= -1;
        state.flips += 1;
      }
      if (inp.dir && !(inp.dir.x === -state.dir.x && inp.dir.y === -state.dir.y) &&
        !(inp.dir.x === state.dir.x && inp.dir.y === state.dir.y)) {
        state.dir = { x: inp.dir.x, y: inp.dir.y };
      }

      const wantDash = inp.dash;
      if (!wantDash) state.dashLock = false;
      state.dashing = wantDash && !state.dashLock && state.charge > DASH_MIN;
      if (state.dashing) {
        state.charge = Math.max(0, state.charge - DASH_DRAIN * TICK_DT);
        if (state.charge <= DASH_MIN) {
          state.dashLock = true;
          state.dashing = false;
        }
        state.overclockTicks += 1;
      } else {
        state.charge = Math.min(CHARGE_MAX, state.charge + CHARGE_REGEN * TICK_DT);
      }

      state.accum += state.dashing ? DASH_RATE : 1;
      while (state.accum >= 1 && !state.dead) {
        state.accum -= 1;
        gridStep();
      }

      if (!state.dead) updateRings(TICK_DT);
      return state;
    }

    function snapshot() {
      return {
        tick: state.tick,
        gw, gh,
        dead: state.dead,
        head: { x: state.snake[0].x, y: state.snake[0].y },
        dir: { x: state.dir.x, y: state.dir.y },
        polarity: state.polarity,
        score: state.score,
        charge: state.charge,
        dashing: state.dashing,
        snake: state.snake.map((s) => ({ x: s.x, y: s.y })),
        orbs: state.orbs.map((o) => ({ x: o.x, y: o.y, polarity: o.polarity, value: o.value })),
        rings: state.rings.map((r) => ({ x: r.x, y: r.y, r: r.r, maxR: r.maxR, polarity: r.polarity })),
        portals: portals.map((p) => ({ x: p.x, y: p.y })),
        captures: state.captures,
        bonusCaptures: state.bonusCaptures,
        empAbsorbed: state.empAbsorbed,
        empHits: state.empHits,
        portalHops: state.portalHops,
        overclockTicks: state.overclockTicks,
        flips: state.flips,
        traceCells: state.traces.size
      };
    }

    for (let i = 0; i < 4; i++) spawnOrb();

    return { config: conf, state, step, snapshot };
  }

  /* ---------- Bot policy helpers ---------- */

  function wrapDist(ax, ay, bx, by, gw, gh) {
    const dx = Math.min(Math.abs(ax - bx), gw - Math.abs(ax - bx));
    const dy = Math.min(Math.abs(ay - by), gh - Math.abs(ay - by));
    return dx + dy;
  }

  /* Computes where the head lands after one move in direction d, including
     portal teleport, exactly as index.html resolves it. */
  function landingCell(view, d) {
    let nx = (view.head.x + d.x + view.gw) % view.gw;
    let ny = (view.head.y + d.y + view.gh) % view.gh;
    const pi = view.portals.findIndex((p) => p.x === nx && p.y === ny);
    if (pi !== -1) {
      const out = view.portals[1 - pi];
      nx = (out.x + d.x + view.gw) % view.gw;
      ny = (out.y + d.y + view.gh) % view.gh;
    }
    return { x: nx, y: ny };
  }

  /* Candidate directions: never reverse, and never land inside the body
     (the tail tip is exempt because it vacates this tick). */
  function safeDirs(view) {
    const body = new Set(view.snake.slice(0, -1).map((s) => cellKey(s.x, s.y)));
    const out = [];
    for (const name of DIR_NAMES) {
      const d = DIRS[name];
      if (d.x === -view.dir.x && d.y === -view.dir.y) continue;
      const land = landingCell(view, d);
      if (body.has(cellKey(land.x, land.y))) continue;
      out.push({ name, d, land });
    }
    return out;
  }

  function nearestOrb(view, pred) {
    let best = null;
    let bestD = Infinity;
    for (const o of view.orbs) {
      if (pred && !pred(o)) continue;
      const d = wrapDist(view.head.x, view.head.y, o.x, o.y, view.gw, view.gh);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best ? { orb: best, dist: bestD } : null;
  }

  function dirTowards(view, target) {
    const cands = safeDirs(view);
    if (!cands.length) return null;
    let best = cands[0];
    let bestD = Infinity;
    for (const c of cands) {
      const d = wrapDist(c.land.x, c.land.y, target.x, target.y, view.gw, view.gh);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best.name;
  }

  function dirAway(view, threat) {
    const cands = safeDirs(view);
    if (!cands.length) return null;
    let best = cands[0];
    let bestD = -Infinity;
    for (const c of cands) {
      const d = wrapDist(c.land.x, c.land.y, threat.x, threat.y, view.gw, view.gh);
      if (d > bestD) {
        bestD = d;
        best = c;
      }
    }
    return best.name;
  }

  /* ---------- The five bot policies ---------- */

  const POLICIES = Object.freeze([
    {
      id: 'naive-greedy',
      label: 'Naive Greedy',
      detail: 'Steers at the nearest capacitor orb and never flips or dashes.',
      decide(view) {
        const t = nearestOrb(view);
        return { dir: t ? dirTowards(view, t.orb) : null, flip: false, dash: false };
      }
    },
    {
      id: 'polarity-hunter',
      label: 'Polarity Hunter',
      detail: 'Prefers opposite-charge orbs and flips so captures pay double voltage.',
      decide(view) {
        const opp = nearestOrb(view, (o) => o.polarity !== view.polarity);
        const any = nearestOrb(view);
        const target = (opp && any && opp.dist <= any.dist + 2) ? opp : any;
        if (!target) return { dir: null, flip: false, dash: false };
        const flip = target.orb.polarity === view.polarity && target.dist <= 5;
        return { dir: dirTowards(view, target.orb), flip, dash: false };
      }
    },
    {
      id: 'emp-absorber',
      label: 'EMP Absorber',
      detail: 'Matches charge to incoming surge rings and steers into them for the absorb bonus.',
      decide(view) {
        if (view.rings.length) {
          let ring = view.rings[0];
          let bestD = Infinity;
          for (const r of view.rings) {
            const d = wrapDist(view.head.x, view.head.y, r.x, r.y, view.gw, view.gh);
            if (d < bestD) { bestD = d; ring = r; }
          }
          if (ring.polarity !== view.polarity) {
            return { dir: dirTowards(view, ring), flip: true, dash: false };
          }
          const cands = safeDirs(view);
          let name = null;
          let bestErr = Infinity;
          for (const c of cands) {
            const d = Math.hypot(c.land.x - ring.x, c.land.y - ring.y);
            const err = Math.abs(d - ring.r);
            if (err < bestErr) { bestErr = err; name = c.name; }
          }
          return { dir: name, flip: false, dash: false };
        }
        const t = nearestOrb(view);
        return { dir: t ? dirTowards(view, t.orb) : null, flip: false, dash: false };
      }
    },
    {
      id: 'portal-router',
      label: 'Portal Router',
      detail: 'Routes through the relay pair whenever a teleport shortens the trip.',
      decide(view) {
        const t = nearestOrb(view);
        if (!t) return { dir: null, flip: false, dash: false };
        const direct = t.dist;
        let viaBest = Infinity;
        let viaPortal = null;
        for (let i = 0; i < 2; i++) {
          const pin = view.portals[i];
          const pout = view.portals[1 - i];
          const toIn = wrapDist(view.head.x, view.head.y, pin.x, pin.y, view.gw, view.gh);
          for (const name of DIR_NAMES) {
            const d = DIRS[name];
            const exit = { x: (pout.x + d.x + view.gw) % view.gw, y: (pout.y + d.y + view.gh) % view.gh };
            const rest = wrapDist(exit.x, exit.y, t.orb.x, t.orb.y, view.gw, view.gh);
            const total = toIn + 1 + rest;
            if (total < viaBest) {
              viaBest = total;
              viaPortal = pin;
            }
          }
        }
        const target = (viaPortal && viaBest < direct) ? viaPortal : t.orb;
        return { dir: dirTowards(view, target), flip: false, dash: false };
      }
    },
    {
      id: 'overclock-combo',
      label: 'Overclock Combo',
      detail: 'Polarity hunts like the hunter and burns charge on long hauls.',
      decide(view) {
        const opp = nearestOrb(view, (o) => o.polarity !== view.polarity);
        const any = nearestOrb(view);
        const target = (opp && any && opp.dist <= any.dist + 2) ? opp : any;
        if (!target) return { dir: null, flip: false, dash: false };
        const flip = target.orb.polarity === view.polarity && target.dist <= 4;
        const dash = view.charge > 45 && target.dist > 6;
        return { dir: dirTowards(view, target.orb), flip, dash };
      }
    }
  ]);
  const POLICY_IDS = Object.freeze(POLICIES.map((p) => p.id));

  /* ---------- Episodes and the policy comparator ---------- */

  function runEpisode(opts) {
    const o = (opts && typeof opts === 'object') ? opts : {};
    const conf = normalizeSimConfig(o);
    const ticks = normalizeTicks(o.ticks);
    const policy = getPolicyById(o.policy) || POLICIES[0];
    const sim = createSim(conf);
    const trail = [0];
    for (let i = 0; i < ticks; i++) {
      if (sim.state.dead) break;
      const view = sim.snapshot();
      let move;
      try {
        move = policy.decide(view);
      } catch (err) {
        move = null;
      }
      sim.step(move);
      trail.push(sim.state.score);
    }
    const st = sim.state;
    return {
      policy: policy.id,
      seed: conf.seed,
      grid: conf.grid.id,
      empCadence: conf.empCadence,
      ticksPlanned: ticks,
      ticks: st.tick,
      alive: !st.dead,
      score: st.score,
      captures: st.captures,
      bonusCaptures: st.bonusCaptures,
      bonusRate: st.captures ? st.bonusCaptures / st.captures : 0,
      empAbsorbed: st.empAbsorbed,
      empHits: st.empHits,
      portalHops: st.portalHops,
      traceCells: st.traces.size,
      overclockTicks: st.overclockTicks,
      flips: st.flips,
      finalLength: st.snake.length,
      finalCharge: Math.round(st.charge * 100) / 100,
      trail: o.trail === true ? trail : undefined
    };
  }

  function padTrail(trail, len) {
    const out = trail.slice();
    const last = out.length ? out[out.length - 1] : 0;
    while (out.length < len) out.push(last);
    return out;
  }

  function meanOf(nums) {
    if (!nums.length) return 0;
    let s = 0;
    for (const n of nums) s += n;
    return s / nums.length;
  }

  function round4(n) {
    return Math.round(n * 10000) / 10000;
  }

  function summarizePolicy(policyId, rows, ticks) {
    const eps = rows.filter((r) => r.policy === policyId);
    const n = Math.max(1, eps.length);
    const captures = eps.reduce((s, r) => s + r.captures, 0);
    const bonus = eps.reduce((s, r) => s + r.bonusCaptures, 0);
    const trails = eps.map((r) => padTrail(r.trail || [0], ticks + 1));
    const series = [];
    for (let i = 0; i <= ticks; i++) {
      series.push(round4(meanOf(trails.map((t) => t[i]))));
    }
    return {
      policy: policyId,
      episodes: eps.length,
      meanScore: round4(meanOf(eps.map((r) => r.score))),
      bestScore: eps.length ? Math.max.apply(null, eps.map((r) => r.score)) : 0,
      meanTicks: round4(meanOf(eps.map((r) => r.ticks))),
      aliveRate: round4(meanOf(eps.map((r) => (r.alive ? 1 : 0)))),
      captures,
      bonusCaptures: bonus,
      bonusRate: captures ? round4(bonus / captures) : 0,
      empAbsorbed: eps.reduce((s, r) => s + r.empAbsorbed, 0),
      empHits: eps.reduce((s, r) => s + r.empHits, 0),
      portalHops: eps.reduce((s, r) => s + r.portalHops, 0),
      traceCells: eps.reduce((s, r) => s + r.traceCells, 0),
      overclockTicks: eps.reduce((s, r) => s + r.overclockTicks, 0),
      series
    };
  }

  function runMatrix(opts) {
    const o = (opts && typeof opts === 'object') ? opts : {};
    const conf = normalizeSimConfig(o);
    const ticks = normalizeTicks(o.ticks);
    const rawSeeds = Array.isArray(o.seeds) && o.seeds.length ? o.seeds.slice(0, MAX_MATRIX_SEEDS) : [conf.seed];
    const seeds = rawSeeds.map((s) => normalizeSeed(s));
    const policies = (Array.isArray(o.policyIds) && o.policyIds.length)
      ? o.policyIds.map((p) => normalizePolicyId(p, null)).filter(Boolean)
      : POLICY_IDS.slice();
    if (!policies.length) {
      return { ok: false, reason: 'NO_VALID_POLICIES' };
    }
    const rows = [];
    for (const pid of policies) {
      for (const seed of seeds) {
        rows.push(runEpisode({
          seed, policy: pid, ticks,
          grid: conf.grid.id, empCadence: conf.empCadence,
          trail: true
        }));
      }
    }
    const summary = policies.map((pid) => summarizePolicy(pid, rows, ticks));
    const series = {};
    for (const s of summary) series[s.policy] = s.series;
    const outRows = rows.map((r) => {
      const c = Object.assign({}, r);
      delete c.trail;
      return c;
    });
    return {
      ok: true,
      config: {
        seeds, policies, ticks,
        grid: conf.grid.id,
        empCadence: conf.empCadence
      },
      rows: outRows,
      summary,
      series
    };
  }

  /* ---------- Canonical JSON, digest, audited telemetry brief ---------- */

  const MAX_CANON_DEPTH = 80;

  function canonicalize(value, seen, depth) {
    const d = depth || 0;
    if (d > MAX_CANON_DEPTH) return null;
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') return value;
    if (typeof value === 'object') {
      const visited = seen || new Set();
      if (visited.has(value)) return null;
      visited.add(value);
      let out;
      if (Array.isArray(value)) {
        out = value.map((v) => canonicalize(v, visited, d + 1));
      } else {
        out = Object.create(null);
        const keys = Object.keys(value).sort();
        for (const k of keys) {
          if (!Object.prototype.hasOwnProperty.call(value, k)) continue;
          const v = value[k];
          if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
          out[k] = canonicalize(v, visited, d + 1);
        }
      }
      visited.delete(value);
      return out;
    }
    return null;
  }

  function canonicalJson(value) {
    return JSON.stringify(canonicalize(value));
  }

  function deepFreeze(value, seen) {
    if (!value || typeof value !== 'object') return value;
    const visited = seen || new Set();
    if (visited.has(value)) return value;
    visited.add(value);
    for (const k of Object.keys(value)) {
      if (Object.prototype.hasOwnProperty.call(value, k)) deepFreeze(value[k], visited);
    }
    return Object.freeze(value);
  }

  function stripDigest(brief) {
    const out = Object.create(null);
    for (const k of Object.keys(brief)) {
      if (k !== 'auditDigest' && Object.prototype.hasOwnProperty.call(brief, k)) {
        out[k] = brief[k];
      }
    }
    return out;
  }

  function digestOfPayload(payloadSansDigest) {
    return sha256Hex(BRIEF_FORMAT + '|' + canonicalJson(payloadSansDigest));
  }

  function buildBriefPayload(matrix) {
    const m = (matrix && typeof matrix === 'object' && matrix.ok === true) ? matrix : null;
    const cfg = m && m.config && typeof m.config === 'object' ? m.config : {};
    const summary = m && Array.isArray(m.summary) ? m.summary : [];
    const rows = m && Array.isArray(m.rows) ? m.rows : [];
    const series = m && m.series && typeof m.series === 'object' ? m.series : {};
    return canonicalize({
      format: BRIEF_FORMAT,
      tool: 'snek-volt-lab',
      labVersion: LAB_VERSION,
      config: {
        seeds: Array.isArray(cfg.seeds) ? cfg.seeds.slice() : [],
        policies: Array.isArray(cfg.policies) ? cfg.policies.slice() : [],
        ticks: Number.isSafeInteger(cfg.ticks) ? cfg.ticks : DEFAULT_TICKS,
        grid: typeof cfg.grid === 'string' ? cfg.grid : 'standard',
        empCadence: Number.isFinite(cfg.empCadence) ? cfg.empCadence : DEFAULT_EMP_CADENCE
      },
      summary,
      rows,
      series,
      determinism: {
        episodesDigest: sha256Hex(canonicalJson(rows)),
        engine: 'mulberry32 seeded board simulator',
        tickDt: TICK_DT
      },
      disclosure: BRIEF_DISCLOSURE
    });
  }

  const briefCache = new Map();

  /* One canonical digest-stamped payload per state key: the on-page
     fingerprint, JSON export, CSV header and Markdown footer all reuse the
     same frozen object, so the digest can never drift between surfaces. */
  function buildAuditBrief(matrix) {
    const payload = buildBriefPayload(matrix);
    const key = canonicalJson(payload);
    if (briefCache.has(key)) {
      return briefCache.get(key);
    }
    const stamped = deepFreeze(Object.assign({}, payload, {
      auditDigest: sha256Hex(BRIEF_FORMAT + '|' + key)
    }));
    briefCache.set(key, stamped);
    if (briefCache.size > MAX_BRIEF_CACHE) {
      briefCache.delete(briefCache.keys().next().value);
    }
    return stamped;
  }

  function verifyAuditBrief(brief) {
    if (!brief || typeof brief !== 'object' || Array.isArray(brief)) {
      return { ok: false, reason: 'MALFORMED_BRIEF', expectedDigest: null, actualDigest: null };
    }
    if (typeof brief.auditDigest !== 'string' || !/^[0-9a-f]{64}$/.test(brief.auditDigest)) {
      return {
        ok: false,
        reason: 'MISSING_DIGEST',
        expectedDigest: null,
        actualDigest: typeof brief.auditDigest === 'string' ? brief.auditDigest : null
      };
    }
    const expected = digestOfPayload(stripDigest(brief));
    return {
      ok: expected === brief.auditDigest,
      reason: expected === brief.auditDigest ? 'OK' : 'DIGEST_MISMATCH',
      expectedDigest: expected,
      actualDigest: brief.auditDigest
    };
  }

  function tamperAuditBrief(brief) {
    if (!brief || typeof brief !== 'object' || Array.isArray(brief)) return brief;
    let clone;
    try {
      clone = JSON.parse(JSON.stringify(brief));
    } catch (e) {
      return brief;
    }
    if (!clone || typeof clone !== 'object' || Array.isArray(clone)) return brief;
    if (Array.isArray(clone.rows) && clone.rows.length > 0 &&
      clone.rows[0] && typeof clone.rows[0] === 'object' &&
      Number.isSafeInteger(clone.rows[0].score)) {
      clone.rows[0].score += 1;
    } else {
      clone.tool = String(clone.tool || '') + ' ';
    }
    return clone;
  }

  /* ---------- Formula-safe CSV and export formats ---------- */

  function csvEscapeCell(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
    let s = String(value);
    const lead = (s.match(/^[\s\p{Cc}\p{Cf}\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe00-\ufe0f\ufeff]*/u) || [''])[0];
    const rest = s.slice(lead.length);
    const formulaStart = lead.length > 0 || /^[=+\-@]/.test(rest);
    const needsQuote = /[",\n\r]/.test(s);
    if (formulaStart) s = "'" + s;
    if (needsQuote) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportJsonBrief(stamped) {
    if (!stamped || typeof stamped !== 'object') return 'null';
    return JSON.stringify(stamped, null, 2);
  }

  const CSV_COLUMNS = [
    'policy', 'episodes', 'mean_score', 'best_score', 'mean_ticks', 'alive_rate',
    'captures', 'bonus_captures', 'bonus_rate', 'emp_absorbed', 'emp_hits',
    'portal_hops', 'trace_cells', 'overclock_ticks'
  ];

  function exportCsvBrief(stamped) {
    if (!stamped || typeof stamped !== 'object') return '';
    const lines = [];
    lines.push('# snek-volt audited telemetry brief');
    lines.push('# format ' + stamped.format);
    lines.push('# sha256 ' + stamped.auditDigest);
    const cfg = stamped.config || {};
    lines.push('# grid ' + String(cfg.grid || 'standard') +
      ' emp-cadence ' + String(cfg.empCadence) +
      ' ticks ' + String(cfg.ticks) +
      ' seeds ' + (Array.isArray(cfg.seeds) ? cfg.seeds.join('+') : ''));
    lines.push('# ' + stamped.disclosure);
    lines.push(CSV_COLUMNS.join(','));
    for (const r of (stamped.summary || [])) {
      lines.push([
        r.policy, r.episodes, r.meanScore, r.bestScore, r.meanTicks, r.aliveRate,
        r.captures, r.bonusCaptures, r.bonusRate, r.empAbsorbed, r.empHits,
        r.portalHops, r.traceCells, r.overclockTicks
      ].map(csvEscapeCell).join(','));
    }
    return lines.join('\n') + '\n';
  }

  function exportMarkdownBrief(stamped) {
    if (!stamped || typeof stamped !== 'object' || Array.isArray(stamped)) return '';
    const cfg = stamped.config || {};
    const lines = [];
    lines.push('# Snek Volt Audited Telemetry Brief');
    lines.push('');
    lines.push('Grid: ' + String(cfg.grid || 'standard') +
      '. EMP cadence: ' + String(cfg.empCadence) +
      '. Ticks per episode: ' + String(cfg.ticks) +
      '. Seeds: ' + (Array.isArray(cfg.seeds) ? cfg.seeds.join(', ') : 'n/a') + '.');
    lines.push('');
    lines.push('| Policy | Mean score | Best | Mean ticks | Alive | Captures | 2x rate | EMP absorbed | Portal hops | Trace cells |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const r of (Array.isArray(stamped.summary) ? stamped.summary : [])) {
      lines.push('| ' + r.policy +
        ' | ' + r.meanScore +
        ' | ' + r.bestScore +
        ' | ' + r.meanTicks +
        ' | ' + Math.round(r.aliveRate * 100) + '%' +
        ' | ' + r.captures +
        ' | ' + Math.round(r.bonusRate * 100) + '%' +
        ' | ' + r.empAbsorbed +
        ' | ' + r.portalHops +
        ' | ' + r.traceCells + ' |');
    }
    lines.push('');
    lines.push(String(stamped.disclosure || ''));
    lines.push('');
    lines.push('sha256: ' + stamped.auditDigest);
    lines.push('');
    return lines.join('\n');
  }

  /* ---------- Strict #sv= bookmark codec ---------- */

  function utf8DecodeStrict(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b < 0x80) {
        s += String.fromCharCode(b);
        continue;
      }
      let cp;
      let need;
      if ((b & 0xe0) === 0xc0) { cp = b & 0x1f; need = 1; }
      else if ((b & 0xf0) === 0xe0) { cp = b & 0x0f; need = 2; }
      else if ((b & 0xf8) === 0xf0) { cp = b & 0x07; need = 3; }
      else return null;
      if (i + need >= bytes.length) return null;
      for (let j = 1; j <= need; j++) {
        const cb = bytes[i + j];
        if ((cb & 0xc0) !== 0x80) return null;
        cp = (cp << 6) | (cb & 0x3f);
      }
      i += need;
      if ((need === 1 && cp < 0x80) || (need === 2 && cp < 0x800) || (need === 3 && cp < 0x10000)) return null;
      if (cp >= 0xd800 && cp <= 0xdfff) return null;
      if (cp > 0x10ffff) return null;
      if (cp > 0xffff) {
        const v = cp - 0x10000;
        s += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
      } else {
        s += String.fromCharCode(cp);
      }
    }
    return s;
  }

  function b64urlEncodeText(str) {
    const bytes = utf8Bytes(str);
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i];
      const b = i + 1 < bytes.length ? bytes[i + 1] : null;
      const c = i + 2 < bytes.length ? bytes[i + 2] : null;
      out += B64URL_ALPHABET[a >> 2];
      out += B64URL_ALPHABET[((a & 3) << 4) | (b === null ? 0 : b >> 4)];
      out += b === null ? '' : B64URL_ALPHABET[((b & 15) << 2) | (c === null ? 0 : c >> 6)];
      out += c === null ? '' : B64URL_ALPHABET[c & 63];
    }
    return out;
  }

  function b64urlDecodeText(token) {
    if (typeof token !== 'string' || token.length === 0 || token.length > 4096 || !B64URL_RE.test(token)) {
      return null;
    }
    const vals = [];
    for (let i = 0; i < token.length; i++) {
      vals.push(B64URL_ALPHABET.indexOf(token[i]));
    }
    if (vals.length % 4 === 1) return null;
    const rem = vals.length % 4;
    if ((rem === 2 && (vals[vals.length - 1] & 0x0f) !== 0) ||
      (rem === 3 && (vals[vals.length - 1] & 0x03) !== 0)) {
      return null;
    }
    const bytes = [];
    for (let i = 0; i < vals.length; i += 4) {
      const a = vals[i];
      const b = vals[i + 1];
      if (b === undefined) return null;
      bytes.push((a << 2) | (b >> 4));
      const c = vals[i + 2];
      if (c !== undefined) {
        bytes.push(((b & 15) << 4) | (c >> 2));
        const d = vals[i + 3];
        if (d !== undefined) {
          bytes.push(((c & 3) << 6) | d);
        }
      }
    }
    return utf8DecodeStrict(bytes);
  }

  function normalizeBookmarkState(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    for (const k of Object.keys(raw)) {
      if (!Object.prototype.hasOwnProperty.call(raw, k)) return null;
      if (BLOCKED_STATE_KEYS.indexOf(k) >= 0) return null;
    }
    if (!Object.prototype.hasOwnProperty.call(raw, 'v') || raw.v !== BOOKMARK_VERSION) return null;
    if (!Object.prototype.hasOwnProperty.call(raw, 's')) return null;
    if (typeof raw.s !== 'number') return null;
    const seed = raw.s;
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xFFFFFFFF) return null;
    const out = {
      v: BOOKMARK_VERSION,
      s: seed,
      p: POLICIES[0].id,
      e: DEFAULT_EMP_CADENCE,
      g: 'standard'
    };
    if (Object.prototype.hasOwnProperty.call(raw, 'p')) {
      if (typeof raw.p !== 'string' || !getPolicyById(raw.p)) return null;
      out.p = raw.p;
    }
    if (Object.prototype.hasOwnProperty.call(raw, 'e')) {
      if (typeof raw.e !== 'number' || !Number.isFinite(raw.e) || raw.e < 0 || raw.e > 1) return null;
      out.e = raw.e;
    }
    if (Object.prototype.hasOwnProperty.call(raw, 'g')) {
      if (typeof raw.g !== 'string' || !getGridPreset(raw.g)) return null;
      out.g = raw.g;
    }
    return out;
  }

  function encodeBookmarkHash(rawState) {
    const norm = normalizeBookmarkState(rawState);
    if (!norm) return null;
    return '#' + BOOKMARK_PREFIX + b64urlEncodeText(JSON.stringify(norm));
  }

  function decodeBookmarkHash(input) {
    if (typeof input !== 'string') {
      return { ok: false, reason: 'NON_STRING_HASH', state: null };
    }
    let idx = input.indexOf('#' + BOOKMARK_PREFIX);
    if (idx < 0) idx = input.indexOf(BOOKMARK_PREFIX);
    if (idx < 0) {
      return { ok: false, reason: 'MISSING_PREFIX', state: null };
    }
    const token = input.slice(idx + (input[idx] === '#' ? 1 : 0) + BOOKMARK_PREFIX.length);
    if (!token || token.length > 4096 || !B64URL_RE.test(token)) {
      return { ok: false, reason: 'INVALID_TOKEN', state: null };
    }
    const text = b64urlDecodeText(token);
    if (text === null) {
      return { ok: false, reason: 'INVALID_BASE64URL', state: null };
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return { ok: false, reason: 'INVALID_JSON', state: null };
    }
    const norm = normalizeBookmarkState(parsed);
    if (!norm) {
      return { ok: false, reason: 'INVALID_STATE', state: null };
    }
    return { ok: true, reason: 'OK', state: norm };
  }

  /* ---------- In-page deterministic self-tests ---------- */

  const SHA256_KATS = [
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['snek-volt telemetry lab', '58dff148680f1b1522b785fb2b5c9812b33dfaa64c43bd1d74f8b2251826c348'],
    ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a'],
    ['zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', '72996563049cc84daa2c3f31fd5c3d10770e69d6ebbb8da5b6d76db303dbae43'],
    ['line1\nline2', '683376e290829b482c2655745caffa7a1dccfa10afaa62dac2b42dd6c68d0f83'],
    ['tab\tsep', '018f0f844e2222bca764785fd7a4d7cae39d12c2f895560771dcecf9a7d99944'],
    ['Snek Volt | polarity + portal + emp', 'ac409ed0bb13eec5778ede20f14f6e42fc6f158999eea5254c781726efd02f21']
  ];

  function runLabSelfTests() {
    const results = [];
    const rec = (id, name, fn) => {
      try {
        const r = fn();
        const ok = r === true || (r && r.ok === true);
        results.push({ id, name, ok, detail: (r && r.detail) || (ok ? 'ok' : String(r)) });
      } catch (err) {
        results.push({ id, name, ok: false, detail: 'threw ' + String((err && err.message) || err) });
      }
    };

    rec('sha256-kat', 'SHA-256 known-answer vectors match FIPS 180-4', () => {
      for (const pair of SHA256_KATS) {
        if (sha256Hex(pair[0]) !== pair[1]) {
          return { ok: false, detail: 'mismatch on vector ' + JSON.stringify(pair[0].slice(0, 16)) };
        }
      }
      return { ok: true, detail: SHA256_KATS.length + ' vectors verified' };
    });

    rec('rng-determinism', 'Seeded PRNG replays identical streams per seed', () => {
      const a = createRng(1234);
      const b = createRng(1234);
      for (let i = 0; i < 64; i++) {
        if (a() !== b()) return { ok: false, detail: 'stream diverged at draw ' + i };
      }
      const c = createRng(1235);
      if (a() === c()) return { ok: false, detail: 'different seeds produced same draw' };
      return { ok: true, detail: '64 identical draws per seed' };
    });

    rec('rng-range', 'PRNG output stays inside [0, 1)', () => {
      const r = createRng(99);
      for (let i = 0; i < 2000; i++) {
        const v = r();
        if (!(v >= 0 && v < 1)) return { ok: false, detail: 'out of range draw ' + v };
      }
      return { ok: true, detail: '2000 draws in range' };
    });

    rec('seed-normalize', 'Seed normalization absorbs hostile values deterministically', () => {
      const cases = [[NaN, DEFAULT_SEED], [Infinity, DEFAULT_SEED], [-0, 0], ['42', 42], [null, DEFAULT_SEED], [{}, DEFAULT_SEED], [-1, 0xFFFFFFFF]];
      for (const [inp, want] of cases) {
        if (normalizeSeed(inp) !== want) {
          return { ok: false, detail: 'seed ' + String(inp) + ' gave ' + normalizeSeed(inp) + ' want ' + want };
        }
      }
      return { ok: true, detail: 'NaN, Infinity, -0, strings and null handled' };
    });

    rec('sim-determinism', 'Same seed and config replay identical episodes', () => {
      const a = runEpisode({ seed: 77, policy: 'polarity-hunter', ticks: 120 });
      const b = runEpisode({ seed: 77, policy: 'polarity-hunter', ticks: 120 });
      if (canonicalJson(a) !== canonicalJson(b)) return { ok: false, detail: 'episode drift' };
      const c = runEpisode({ seed: 78, policy: 'polarity-hunter', ticks: 120 });
      if (canonicalJson(a) === canonicalJson(c)) return { ok: false, detail: 'different seeds converged' };
      return { ok: true, detail: 'byte-identical replay' };
    });

    rec('step-wrap', 'Head wraps around every board edge like the web build', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: sim.state.gw - 1, y: 7 }, { x: sim.state.gw - 2, y: 7 }, { x: sim.state.gw - 3, y: 7 }, { x: sim.state.gw - 4, y: 7 }];
      sim.state.dir = { x: 1, y: 0 };
      sim.step({ dir: 'right' });
      if (sim.state.snake[0].x !== 0) return { ok: false, detail: 'no east wrap' };
      sim.state.snake = [{ x: 9, y: 0 }, { x: 9, y: 1 }, { x: 9, y: 2 }, { x: 9, y: 3 }];
      sim.state.dir = { x: 0, y: -1 };
      sim.step({ dir: 'up' });
      if (sim.state.snake[0].y !== sim.state.gh - 1) return { ok: false, detail: 'no north wrap' };
      return { ok: true, detail: 'toroidal wrap on both axes' };
    });

    rec('reverse-rejected', 'A 180 degree turn is ignored like the input queue does', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.dir = { x: 1, y: 0 };
      sim.step({ dir: 'left' });
      if (sim.state.snake[0].x !== 11 || sim.state.dir.x !== 1) {
        return { ok: false, detail: 'reverse turn applied' };
      }
      return { ok: true, detail: 'reverse input rejected, head kept heading east' };
    });

    rec('magnet-pull', 'Opposite-charge orb inside 3 tiles steps toward the head on both axes', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.dir = { x: 1, y: 0 };
      sim.state.polarity = 1;
      sim.state.orbs = [{ x: 13, y: 9, polarity: -1, value: 10 }];
      sim.step({ dir: 'right' });
      const o = sim.state.orbs[0];
      if (o.x !== 12 || o.y !== 10) {
        return { ok: false, detail: 'orb went to ' + o.x + ',' + o.y + ' want 12,10' };
      }
      return { ok: true, detail: 'diagonal pull 13,9 -> 12,10 toward head at 11,10' };
    });

    rec('magnet-same-polarity', 'Same-charge orbs never get pulled', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.polarity = 1;
      sim.state.orbs = [{ x: 13, y: 10, polarity: 1, value: 10 }];
      sim.step({ dir: 'right' });
      if (sim.state.orbs[0].x !== 13) return { ok: false, detail: 'same-charge orb moved' };
      return { ok: true, detail: 'same charge stays parked' };
    });

    rec('magnet-portal-skip', 'Magnetic pull never parks an orb on a relay cell', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 6, y: 5 }, { x: 6, y: 6 }, { x: 6, y: 7 }, { x: 6, y: 8 }];
      sim.state.dir = { x: 1, y: 0 };
      sim.state.polarity = 1;
      sim.state.orbs = [{ x: 4, y: 5, polarity: -1, value: 10 }];
      sim.step({ dir: 'right' });
      const o = sim.state.orbs[0];
      if (o.x === 5 && o.y === 5) return { ok: false, detail: 'orb parked on portal A' };
      if (o.x !== 4 || o.y !== 5) return { ok: false, detail: 'orb drifted to ' + o.x + ',' + o.y };
      return { ok: true, detail: 'portal cell stays clear of pulled orbs' };
    });

    rec('capture-2x', 'Opposite-charge capture pays exactly double voltage', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.polarity = 1;
      sim.state.orbs = [{ x: 11, y: 10, polarity: -1, value: 25 }];
      const before = sim.state.score;
      sim.step({ dir: 'right' });
      if (sim.state.score - before !== 50) return { ok: false, detail: 'score +' + (sim.state.score - before) };
      if (sim.state.bonusCaptures !== 1) return { ok: false, detail: 'bonus counter missed' };
      return { ok: true, detail: '25 x 2 = 50 banked' };
    });

    rec('capture-1x', 'Same-charge capture pays face value only', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.polarity = 1;
      sim.state.orbs = [{ x: 11, y: 10, polarity: 1, value: 15 }];
      const before = sim.state.score;
      sim.step({ dir: 'right' });
      if (sim.state.score - before !== 15) return { ok: false, detail: 'score +' + (sim.state.score - before) };
      if (sim.state.bonusCaptures !== 0) return { ok: false, detail: 'phantom bonus counted' };
      return { ok: true, detail: '15 x 1 = 15 banked' };
    });

    rec('capture-charge-cap', 'Orb charge tops out at 100 percent', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.polarity = 1;
      sim.state.charge = 95;
      sim.state.orbs = [{ x: 11, y: 10, polarity: -1, value: 10 }];
      sim.step({ dir: 'right' });
      if (sim.state.charge !== 100) return { ok: false, detail: 'charge ' + sim.state.charge };
      return { ok: true, detail: 'charge capped at 100' };
    });

    rec('portal-hop', 'Relay hop preserves momentum and polarity and pays +5', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 4, y: 5 }, { x: 3, y: 5 }, { x: 2, y: 5 }, { x: 1, y: 5 }];
      sim.state.dir = { x: 1, y: 0 };
      sim.state.polarity = -1;
      const before = sim.state.score;
      sim.step({ dir: 'right' });
      const h = sim.state.snake[0];
      const want = { x: sim.state.gw - 5, y: sim.state.gh - 6 };
      if (h.x !== want.x || h.y !== want.y) {
        return { ok: false, detail: 'head at ' + h.x + ',' + h.y + ' want ' + want.x + ',' + want.y };
      }
      if (sim.state.score - before !== PORTAL_BONUS) return { ok: false, detail: 'portal bonus missing' };
      if (sim.state.polarity !== -1) return { ok: false, detail: 'polarity flipped in transit' };
      if (sim.state.dir.x !== 1) return { ok: false, detail: 'momentum lost' };
      if (sim.state.portalHops !== 1) return { ok: false, detail: 'hop counter missed' };
      return { ok: true, detail: 'teleport kept east heading, charge and +5' };
    });

    rec('emp-absorb', 'Matching polarity absorbs the surge for +20 and +15 charge', () => {
      const sim = createSim({ seed: 5, empCadence: 0 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.polarity = 1;
      sim.state.charge = 50;
      sim.state.rings = [{ x: 12, y: 10, r: 0.6, maxR: EMP_MAX_R, polarity: 1 }];
      const before = sim.state.score;
      sim.step({ dir: 'right' });
      if (sim.state.score - before !== EMP_BONUS) return { ok: false, detail: 'score +' + (sim.state.score - before) };
      const wantCharge = 50 + CHARGE_REGEN * TICK_DT + EMP_CHARGE;
      if (Math.abs(sim.state.charge - wantCharge) > 1e-9) {
        return { ok: false, detail: 'charge ' + sim.state.charge + ' want ' + wantCharge };
      }
      if (sim.state.empAbsorbed !== 1 || sim.state.rings.length !== 0) {
        return { ok: false, detail: 'absorb bookkeeping off' };
      }
      return { ok: true, detail: '+20 score, +15 charge, ring cleared' };
    });

    rec('emp-mismatch-tail', 'Mismatched surge burns one tail segment', () => {
      const sim = createSim({ seed: 5, empCadence: 0 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.polarity = 1;
      sim.state.rings = [{ x: 12, y: 10, r: 0.6, maxR: EMP_MAX_R, polarity: -1 }];
      sim.step({ dir: 'right' });
      if (sim.state.snake.length !== 3) return { ok: false, detail: 'length ' + sim.state.snake.length };
      if (sim.state.empHits !== 1) return { ok: false, detail: 'hit counter missed' };
      if (sim.state.dead) return { ok: false, detail: 'mismatch wrongly fatal above length 3' };
      return { ok: true, detail: 'tail popped, run continues' };
    });

    rec('emp-mismatch-fault', 'Mismatched surge at minimum length faults the board', () => {
      const sim = createSim({ seed: 5, empCadence: 0 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }];
      sim.state.polarity = 1;
      sim.state.rings = [{ x: 12, y: 10, r: 0.6, maxR: EMP_MAX_R, polarity: -1 }];
      sim.step({ dir: 'right' });
      if (!sim.state.dead) return { ok: false, detail: 'no fault at length 3' };
      return { ok: true, detail: 'circuit fault recorded' };
    });

    rec('emp-expire', 'Surge rings fade out at max radius without touching the snake', () => {
      const sim = createSim({ seed: 5, empCadence: 0 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.rings = [{ x: 20, y: 15, r: 4.7, maxR: EMP_MAX_R, polarity: -1 }];
      sim.step({ dir: 'right' });
      if (sim.state.rings.length !== 0) return { ok: false, detail: 'ring did not expire' };
      if (sim.state.empAbsorbed + sim.state.empHits !== 0) return { ok: false, detail: 'phantom contact' };
      return { ok: true, detail: 'ring removed at max radius' };
    });

    rec('dash-drain', 'Overclock drains and regenerates inside [0, 100] bounds', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.charge = 60;
      const c0 = sim.state.charge;
      sim.step({ dir: 'right', dash: true });
      const expected = c0 - DASH_DRAIN * TICK_DT;
      if (Math.abs(sim.state.charge - expected) > 1e-9) {
        return { ok: false, detail: 'drained to ' + sim.state.charge + ' want ' + expected };
      }
      if (sim.state.traces.size !== 1) return { ok: false, detail: 'no copper trace laid' };
      for (let i = 0; i < 40; i++) sim.step({ dir: 'right', dash: true });
      if (sim.state.charge < 0 || sim.state.charge > CHARGE_MAX) {
        return { ok: false, detail: 'charge escaped bounds at ' + sim.state.charge };
      }
      sim.step({ dir: 'right' });
      if (!(sim.state.charge > 0)) return { ok: false, detail: 'regen never restarted' };
      return { ok: true, detail: 'drain, lockout, regen and traces all in spec' };
    });

    rec('dash-speedup', 'Overclock ticks at 1.75x grid speed equivalent', () => {
      if (Math.abs(DASH_RATE - 1.75) > 1e-12) return { ok: false, detail: 'dash rate changed' };
      if (Math.abs(TICK_DT - 1 / 8.5) > 1e-12) return { ok: false, detail: 'tick dt drifted' };
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
      sim.state.charge = 0.5;
      sim.step({ dir: 'right', dash: true });
      if (sim.state.dashing) return { ok: false, detail: 'dash engaged under minimum charge' };
      return { ok: true, detail: '1.75x ratio held; empty cells cannot dash' };
    });

    rec('self-collision', 'Running into the body faults, tail tip stays exempt', () => {
      const sim = createSim({ seed: 5 });
      sim.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }];
      sim.state.dir = { x: 0, y: -1 };
      sim.step({ dir: 'up' });
      if (!sim.state.dead) return { ok: false, detail: 'no fault on body hit' };
      const sim2 = createSim({ seed: 5 });
      sim2.state.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 9, y: 9 }, { x: 10, y: 9 }];
      sim2.state.dir = { x: 0, y: -1 };
      sim2.step({ dir: 'up' });
      if (sim2.state.dead) return { ok: false, detail: 'tail tip wrongly counted' };
      return { ok: true, detail: 'slice(0,-1) collision semantics hold' };
    });

    rec('policy-shape', 'Every policy returns a sanitized move object', () => {
      for (const p of POLICIES) {
        const sim = createSim({ seed: 11 });
        const move = p.decide(sim.snapshot());
        if (move === null || typeof move !== 'object') {
          return { ok: false, detail: p.id + ' returned non-object' };
        }
        if (move.dir !== null && move.dir !== undefined &&
          !(typeof move.dir === 'string' && DIR_NAMES.indexOf(move.dir) >= 0)) {
          return { ok: false, detail: p.id + ' emitted bad dir ' + JSON.stringify(move.dir) };
        }
        if (move.flip !== undefined && typeof move.flip !== 'boolean') {
          return { ok: false, detail: p.id + ' emitted non-bool flip' };
        }
        if (move.dash !== undefined && typeof move.dash !== 'boolean') {
          return { ok: false, detail: p.id + ' emitted non-bool dash' };
        }
      }
      return { ok: true, detail: POLICIES.length + ' policies well-formed' };
    });

    rec('matrix-shape', 'Comparator emits per-episode rows, policy summaries and mean series', () => {
      const m = runMatrix({ seeds: [3, 4], ticks: 60 });
      if (!m.ok) return { ok: false, detail: 'matrix failed' };
      if (m.rows.length !== 2 * POLICIES.length) return { ok: false, detail: 'row count ' + m.rows.length };
      if (m.summary.length !== POLICIES.length) return { ok: false, detail: 'summary count' };
      for (const pid of POLICY_IDS) {
        if (!Array.isArray(m.series[pid]) || m.series[pid].length !== 61) {
          return { ok: false, detail: 'series missing for ' + pid };
        }
      }
      return { ok: true, detail: m.rows.length + ' rows, ' + m.summary.length + ' summaries' };
    });

    rec('csv-formula-escape', 'CSV cells neutralize formula injection', () => {
      const hostile = ['=CMD()', '+SUM(A1)', '-10+1', '@echo', '\t=1+1'];
      for (const h of hostile) {
        const esc = csvEscapeCell(h);
        if (esc.charAt(0) !== "'") return { ok: false, detail: 'unescaped formula cell ' + JSON.stringify(h) };
      }
      if (csvEscapeCell('plain').indexOf("'") >= 0) return { ok: false, detail: 'over-escaped plain cell' };
      return { ok: true, detail: 'formula leads carry a prefix apostrophe' };
    });

    rec('tamper-detection', 'Brief verification detects single-point tampering', () => {
      const m = runMatrix({ seeds: [9], ticks: 40 });
      const brief = buildAuditBrief(m);
      const good = verifyAuditBrief(brief);
      if (!good.ok) return { ok: false, detail: 'clean brief failed verification' };
      const tampered = tamperAuditBrief(brief);
      const bad = verifyAuditBrief(tampered);
      if (bad.ok) return { ok: false, detail: 'tampered brief passed verification' };
      return { ok: true, detail: 'digest mismatch detected on tampered copy' };
    });

    rec('digest-parity', 'One digest stamps the page, JSON, CSV and Markdown', () => {
      const m = runMatrix({ seeds: [9], ticks: 40 });
      const brief = buildAuditBrief(m);
      const json = exportJsonBrief(brief);
      const csv = exportCsvBrief(brief);
      const md = exportMarkdownBrief(brief);
      const d = brief.auditDigest;
      if (json.indexOf(d) < 0) return { ok: false, detail: 'digest missing from JSON export' };
      if (csv.indexOf(d) < 0) return { ok: false, detail: 'digest missing from CSV export' };
      if (md.indexOf(d) < 0) return { ok: false, detail: 'digest missing from Markdown export' };
      const again = buildAuditBrief(m);
      if (again.auditDigest !== d) return { ok: false, detail: 'cached digest drifted' };
      if (again !== brief) return { ok: false, detail: 'cache returned a different object' };
      return { ok: true, detail: 'one canonical digest on every surface' };
    });

    rec('sv-round-trip', 'Bookmark codec round-trips seed, policy, cadence and grid', () => {
      const source = { v: 1, s: 4242, p: 'overclock-combo', e: 0.6, g: 'wide' };
      const hash = encodeBookmarkHash(source);
      if (typeof hash !== 'string' || hash.indexOf('#sv=') !== 0) return { ok: false, detail: 'encode failed' };
      const decoded = decodeBookmarkHash(hash);
      if (!decoded.ok) return { ok: false, detail: 'decode failed: ' + decoded.reason };
      const st = decoded.state;
      if (st.s !== source.s || st.p !== source.p || st.e !== source.e || st.g !== source.g) {
        return { ok: false, detail: 'state drift after round-trip' };
      }
      return { ok: true, detail: 'state restored exactly' };
    });

    rec('sv-hostile', 'Bookmark codec fails closed on hostile input', () => {
      const bads = [
        '{"v":1,"s":7,"__proto__":{"x":1}}',
        '{"v":1,"s":7,"constructor":{"x":1}}',
        '{"v":2,"s":7}',
        '{"v":1,"s":-5}',
        '{"v":1,"s":1.5}',
        '{"v":1,"s":7,"e":2}',
        '{"v":1,"s":7,"e":"HACK"}',
        '{"v":1,"s":7,"g":"HACK"}',
        '{"v":1,"s":7,"p":"HACK"}',
        'not json at all',
        '[1,2,3]'
      ];
      for (const raw of bads) {
        const token = b64urlEncodeText(raw);
        const res = decodeBookmarkHash('#sv=' + token);
        if (res.ok) return { ok: false, detail: 'accepted hostile payload ' + raw.slice(0, 40) };
      }
      const garbage = ['#sv=', '#sv=!!!', '#sv=AAAA', '', null, 42, {}];
      for (const g of garbage) {
        const res = decodeBookmarkHash(g);
        if (res.ok) return { ok: false, detail: 'accepted garbage input ' + JSON.stringify(g) };
      }
      return { ok: true, detail: 'hostile and malformed hashes rejected' };
    });

    rec('sv-normalize', 'State normalization ignores extras but enforces field types', () => {
      const cases = [
        null, undefined, 5, 'x', [], [{ v: 1, s: 7 }],
        { v: 1, s: -1 }, { v: 1, s: 4294967296 },
        { v: 1, s: 7, e: NaN }, { v: 1, s: 7, e: Infinity },
        { v: 1, s: 7, extra: { deep: [{ proto: 1 }] } }
      ];
      const verdicts = cases.map((c) => normalizeBookmarkState(c));
      for (let i = 0; i <= 9; i++) {
        if (verdicts[i] !== null) return { ok: false, detail: 'bad shape accepted at index ' + i };
      }
      if (verdicts[10] === null) {
        return { ok: false, detail: 'unknown extra key should be ignored, not rejected' };
      }
      return { ok: true, detail: 'normalization strict where it matters' };
    });

    rec('orb-spawn-bounds', 'Spawned orbs stay inside board margins off snake and portals', () => {
      for (const seed of [1, 2, 3, 4, 5]) {
        const sim = createSim({ seed });
        for (const o of sim.state.orbs) {
          if (o.x < 1 || o.x > sim.state.gw - 2 || o.y < 1 || o.y > sim.state.gh - 2) {
            return { ok: false, detail: 'orb out of margin at ' + o.x + ',' + o.y };
          }
          if (sim.state.portals.some((p) => p.x === o.x && p.y === o.y)) {
            return { ok: false, detail: 'orb on portal' };
          }
          if (sim.state.snake.some((s) => s.x === o.x && s.y === o.y)) {
            return { ok: false, detail: 'orb inside snake' };
          }
        }
      }
      return { ok: true, detail: 'spawn margins respected on 5 seeds' };
    });

    rec('score-trail', 'Score trail is monotonic and matches final score', () => {
      const ep = runEpisode({ seed: 21, policy: 'emp-absorber', ticks: 120, trail: true });
      if (!Array.isArray(ep.trail) || ep.trail.length !== ep.ticks + 1) {
        return { ok: false, detail: 'trail length ' + (ep.trail ? ep.trail.length : 'none') };
      }
      for (let i = 1; i < ep.trail.length; i++) {
        if (ep.trail[i] < ep.trail[i - 1]) return { ok: false, detail: 'score decreased at tick ' + i };
      }
      if (ep.trail[ep.trail.length - 1] !== ep.score) return { ok: false, detail: 'trail end != score' };
      return { ok: true, detail: 'monotone trail ending at ' + ep.score };
    });

    const passed = results.filter((r) => r.ok).length;
    return {
      total: results.length,
      passed,
      ok: passed === results.length,
      results
    };
  }

  /* ---------- Public API ---------- */

  return {
    LAB_VERSION,
    BRIEF_FORMAT,
    BRIEF_DISCLOSURE,
    TICK_DT,
    DASH_RATE,
    DASH_DRAIN,
    CHARGE_REGEN,
    DASH_MIN,
    CHARGE_MAX,
    MAGNET_RADIUS,
    EMP_BONUS,
    EMP_CHARGE,
    PORTAL_BONUS,
    ORB_VALUES,
    DEFAULT_TICKS,
    MAX_TICKS,
    MAX_MATRIX_SEEDS,
    MAX_BRIEF_CACHE,
    DEFAULT_EMP_CADENCE,
    DEFAULT_SEED,
    GRID_PRESETS,
    GRID_IDS,
    DIRS,
    DIR_NAMES,
    POLICIES,
    POLICY_IDS,
    SHA256_KATS,
    sha256Hex,
    createRng,
    normalizeSeed,
    normalizeTicks,
    normalizeEmpCadence,
    normalizeGridId,
    normalizePolicyId,
    getGridPreset,
    getPolicyById,
    createSim,
    runEpisode,
    runMatrix,
    wrapDist,
    landingCell,
    safeDirs,
    nearestOrb,
    dirTowards,
    dirAway,
    canonicalize,
    canonicalJson,
    deepFreeze,
    stripDigest,
    digestOfPayload,
    buildBriefPayload,
    buildAuditBrief,
    verifyAuditBrief,
    tamperAuditBrief,
    csvEscapeCell,
    exportJsonBrief,
    exportCsvBrief,
    exportMarkdownBrief,
    b64urlEncodeText,
    b64urlDecodeText,
    normalizeBookmarkState,
    encodeBookmarkHash,
    decodeBookmarkHash,
    runLabSelfTests
  };
});
