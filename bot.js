// thai-ironclad v2: battle.training Armor controller (Season 3)
// BFS distance fields for navigation, objective assignment, halted aimed fire with lead, contact memory,
// artillery dodging. All numbers are read from h.rules.
const FP = 65536, FULL = 4096;
let rules, map, side, W, H, pass, fields = new Map(), spawn, mem = new Map(), DRAFT = (globalThis.__DRAFT || ["mbt", "mbt", "scout", "scout"]), OPT = globalThis.__OPT || { face: 1 };

const ang = (ax, ay, bx, by) => Math.round(Math.atan2(by - ay, bx - ax) / (2 * Math.PI) * FULL) & (FULL - 1);
const adiff = (a, b) => { let d = (b - a) & (FULL - 1); return d > FULL / 2 ? d - FULL : d; };
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
const tileOf = v => Math.floor(v / FP);
const ok = (tx, ty) => tx >= 0 && ty >= 0 && tx < W && ty < H && pass[ty * W + tx];

// distance field (in tiles*10, diagonal 14) to a set of goal tiles, 8-connected, no corner cutting
function field(key, goals) {
  if (fields.has(key)) return fields.get(key);
  const d = new Int32Array(W * H).fill(1 << 29);
  // simple bucketed Dijkstra (costs 10/14, terrain slowness ignored except forest/ford +)
  const buckets = []; const push = (i, c) => { (buckets[c] ||= []).push(i); };
  for (const [gx, gy] of goals) if (ok(gx, gy)) { d[gy * W + gx] = 0; push(gy * W + gx, 0); }
  for (let c = 0; c < buckets.length; c++) {
    const b = buckets[c]; if (!b) continue;
    for (let k = 0; k < b.length; k++) {
      const i = b[k]; if (d[i] !== c) continue;
      const x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (!ok(nx, ny)) continue;
        if (dx && dy && (!ok(x + dx, y) || !ok(x, y + dy))) continue;
        const j = ny * W + nx;
        const t = map.terrain[j];
        const slow = rules.terrainSpeed[t] ? Math.round(10 * FP / Math.max(1, Math.min(2 * FP, toFP(rules.terrainSpeed[t])))) : 10;
        const nc = c + (dx && dy ? Math.round(slow * 1.4) : slow);
        if (nc < d[j]) { d[j] = nc; push(j, nc); }
      }
    }
  }
  fields.set(key, d); return d;
}
// terrainSpeed may be a fraction (0..1+) or fixed point; normalise to FP
function toFP(s) { return s > 16 ? s : Math.round(s * FP); }

function nextWaypoint(u, d) {
  let x = tileOf(u.x), y = tileOf(u.y);
  if (!ok(x, y)) { // standing on edge of a blocked tile: pick best passable neighbour
    let best = 1 << 30, bx = x, by = y;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (ok(x + dx, y + dy) && d[(y + dy) * W + x + dx] < best) { best = d[(y + dy) * W + x + dx]; bx = x + dx; by = y + dy; }
    return [bx * FP + FP / 2, by * FP + FP / 2];
  }
  for (let step = 0; step < 3; step++) {
    let best = d[y * W + x], bx = x, by = y;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((!dx && !dy) || !ok(nx, ny) || (dx && dy && (!ok(x + dx, y) || !ok(x, y + dy)))) continue;
      if (d[ny * W + nx] < best) { best = d[ny * W + nx]; bx = nx; by = ny; }
    }
    if (bx === x && by === y) break;
    x = bx; y = by;
  }
  return [x * FP + FP / 2, y * FP + FP / 2];
}

function objKey(o) { return "o" + o.x + "," + o.y; }
function objField(o) {
  const cx = tileOf(o.x), cy = tileOf(o.y), r = Math.max(1, Math.floor(o.radius / FP * 0.6)), g = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) g.push([cx + dx, cy + dy]);
  return field(objKey(o), g);
}

function drive(u, spec, target, order, careful) {
  const want = ang(u.x, u.y, target[0], target[1]);
  const d = adiff(u.heading, want);
  order.steer = Math.max(-FP, Math.min(FP, Math.round(d / Math.max(1, spec.turnRate) * FP)));
  order.throttle = Math.abs(d) > 700 ? Math.round(FP * 0.15) : Math.abs(d) > 300 ? Math.round(FP * 0.55) : careful ? Math.round(FP * 0.6) : FP;
}

let stuck = new Map();

globalThis.controller = {
  draft(h) {
    const d = h.draft; if (!d) return undefined;
    const cost = DRAFT.reduce((c, k) => c + (d.costs[k] ?? 99), 0);
    return cost <= d.budget && DRAFT.length >= d.min && DRAFT.length <= d.max && DRAFT.every(k => d.roster.includes(k)) ? DRAFT : undefined;
  },
  hello(h) {
    rules = h.rules; map = h.map; side = h.side; W = map.width; H = map.height;
    pass = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) pass[i] = (rules.terrainSpeed[map.terrain[i]] ?? 0) > 0 ? 1 : 0;
    fields = new Map(); mem = new Map(); stuck = new Map();
    spawn = map.spawns[side];
    for (const o of h.objectives || []) objField(o);
    field("centre", [[W >> 1, H >> 1]]);
    field("home", [[spawn[0], spawn[1]]]);
  },
  tick(o) {
    const out = [];
    // contact memory
    for (const c of o.contacts) mem.set(c.id, { ...c, t: o.tick });
    for (const [id, c] of mem) if (o.tick - c.t > 60) mem.delete(id);
    const enemies = [...mem.values()];
    const live = o.units.filter(u => u.alive);
    const objs = o.objectives || [];
    const coa = (rules.objectives && rules.objectives.centreOpensAt) || 0; const centreOpen = o.tick >= coa - 120;
    // objective assignment: greedy by value
    const assigned = new Map(), load = new Map();
    const ground = live.filter(u => !(rules.units[u.kind].air));
    const holders = ground.slice().sort((a, b) => (b.kind === "apc") - (a.kind === "apc"));
    for (const u of holders) {
      let best = null, bs = -1e9;
      for (let i = 0; i < objs.length; i++) {
        const ob = objs[i];
        const f = objField(ob), dd = f[tileOf(u.y) * W + tileOf(u.x)];
        if (dd >= 1 << 28) continue;
        let w = ob.weight; if (!centreOpen && ob.weight >= 3) w *= 0.3;
        const n = load.get(i) || 0;
        const threat = enemies.filter(e => dist(e.x, e.y, ob.x, ob.y) < ob.radius + 12 * FP).length;
        const want = 1 + threat;   // units this point needs
        const s = w * (n < want ? 1 : 0.25) / (1 + dd / 10 / 25) + (u.kind === "apc" ? w * 0.2 : 0);
        if (s > bs) { bs = s; best = i; }
      }
      if (best !== null) { assigned.set(u.id, best); load.set(best, (load.get(best) || 0) + 1); }
    }
    for (const u of live) {
      const spec = rules.units[u.kind], g = spec.gun, order = { id: u.id };
      // target selection: visible contacts in range, prefer low hp and close
      let tgt = null, ts = -1e9, tdist = Infinity;
      for (const c of o.contacts) {
        if (g.antiAir === false && rules.units[c.kind]?.air) continue;
        const dd = dist(u.x, u.y, c.x, c.y);
        const inR = g.maxRange && dd <= g.maxRange * 1.05;
        const s = (inR ? 1000 : 0) - dd / FP - (c.hpFrac / FP) * 20 + (c.kind === "artillery" || c.kind === "missile" ? 8 : 0);
        if (s > ts) { ts = s; tgt = c; tdist = dd; }
      }
      // movement goal
      let goal = null, careful = false, hold = false;
      const ai = assigned.get(u.id);
      if (ai !== undefined) {
        const ob = objs[ai];
        if (dist(u.x, u.y, ob.x, ob.y) < ob.radius * 0.6) hold = true;
        else goal = nextWaypoint(u, objField(ob));
      } else if (spec.air) {
        // drones / air: shadow the enemy nearest our best objective
        const e = enemies[0]; goal = e ? [e.x, e.y] : [W * FP / 2, H * FP / 2];
      } else {
        goal = nextWaypoint(u, field("centre", [[W >> 1, H >> 1]]));
      }
      // engage: direct gunners stop to shoot when target in range and we are not far from objective
      const fighting = tgt && g.mode === "direct" && tdist <= g.maxRange;
      if (fighting && u.kind === "mbt" && (!OPT.readyHalt || u.reload <= 25 || tdist > g.maxRange * 0.7)) { goal = null; hold = true; }
      if (OPT.scoutBack && u.kind === "scout" && enemies.length) {
        const m = live.find(x => x.kind === "mbt");
        if (m && dist(u.x, u.y, m.x, m.y) > 5 * FP) { goal = nextWaypoint(u, field("m" + tileOf(m.x) + "," + tileOf(m.y), [[tileOf(m.x), tileOf(m.y)]])); hold = false; }
      }
      if (OPT.retreat && u.hp * 3 < u.maxHp && enemies.some(e => dist(u.x, u.y, e.x, e.y) < 22 * FP)) { goal = nextWaypoint(u, field("home", [[spawn[0], spawn[1]]])); hold = false; careful = false; }
      if (fighting && (u.kind === "scout") && tdist < g.maxRange * 0.6) {
        // kite: keep distance
        goal = [u.x * 2 - tgt.x, u.y * 2 - tgt.y]; careful = true;
      }
      if (u.kind === "artillery" && tgt && tdist < (g.minRange || 0) * 1.3) goal = [u.x * 2 - tgt.x, u.y * 2 - tgt.y];
      // dodge artillery
      for (const inc of o.incoming || []) {
        if (dist(u.x, u.y, inc.x, inc.y) < 4 * FP && inc.ticks < 30) { goal = [u.x * 2 - inc.x, u.y * 2 - inc.y]; hold = false; break; }
      }
      // stuck detection
      const sk = stuck.get(u.id) || { x: u.x, y: u.y, n: 0, back: 0 };
      if (o.canMove && goal && !hold) {
        if (dist(u.x, u.y, sk.x, sk.y) < FP / 4) sk.n++; else { sk.n = 0; sk.x = u.x; sk.y = u.y; }
        if (sk.n > 25 || u.blocked) { sk.back = 12; sk.n = 0; }
      }
      stuck.set(u.id, sk);
      if (o.canMove) {
        if (sk.back > 0) { sk.back--; order.throttle = -FP; order.steer = (u.id & 1) ? FP : -FP; }
        else if (goal && !hold) drive(u, spec, goal, order, careful);
        else {
          order.throttle = 0;
          if (OPT.face && tgt && u.kind === "mbt" && tdist <= g.maxRange * 1.2) {
            const d = adiff(u.heading, ang(u.x, u.y, tgt.x, tgt.y));
            if (Math.abs(d) > 200) order.steer = Math.max(-FP, Math.min(FP, Math.round(d / Math.max(1, spec.turnRate) * FP)));
          }
        }
      }
      // weapons
      if (tgt) {
        if (g.mode === "direct") {
          const ss = g.shellSpeed || 3 * FP;
          const t = OPT.nolead ? 0 : tdist / ss;
          const rad = (tgt.heading / FULL) * 2 * Math.PI;
          const lx = Math.round(tgt.x + Math.cos(rad) * tgt.speed * t), ly = Math.round(tgt.y + Math.sin(rad) * tgt.speed * t);
          order.aimAt = [lx, ly];
          const aimed = Math.abs(adiff(u.turret, ang(u.x, u.y, lx, ly))) <= Math.max(1, Math.floor(g.aimTolerance));
          if (u.reload === 0 && aimed && tdist <= g.maxRange && u.ammo !== 0) order.fire = [lx, ly];
        } else if (g.mode === "indirect") {
          if (u.reload === 0 && u.ammo !== 0 && tdist >= g.minRange && tdist <= g.maxRange) order.fire = [tgt.x, tgt.y];
        } else if (g.mode === "lock") {
          order.target = tgt.id;
          if (u.lockTarget === tgt.id && u.lockTicks >= g.lockTicks && u.reload === 0 && u.ammo !== 0) order.fire = true;
        } else if (spec.secondary && u.reload2 === 0 && tdist <= spec.secondary.maxRange) order.fire = true;
      } else if (enemies.length && g.mode === "direct") {
        const e = enemies.reduce((a, b) => dist(u.x, u.y, a.x, a.y) < dist(u.x, u.y, b.x, b.y) ? a : b);
        order.aimAt = [e.x, e.y];
      }
      out.push(order);
    }
    return { units: out };
  },
};
