/**
 * Daily missions: three random goals rolled each day, with random targets,
 * rarities, XP rewards and a hidden "lucky" double. Rolls are seeded from the
 * date (and a reroll counter), so a day's missions stay put across reloads.
 */
import { nextRandom } from '../engine/rng';
import type { MatchStats, XpLine } from './progression';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export const RARITY: Record<Rarity, { name: string; mult: number; weight: number }> = {
  common: { name: 'Common', mult: 1, weight: 62 },
  rare: { name: 'Rare', mult: 1.6, weight: 26 },
  epic: { name: 'Epic', mult: 2.4, weight: 9 },
  legendary: { name: 'Legendary', mult: 4, weight: 3 },
};

interface MissionDef {
  id: string;
  text: (target: number) => string;
  targets: number[];
  /** XP for the easiest target at common rarity. */
  xp: number;
  /** How much this match counts toward the mission. */
  count: (m: MatchStats, mode: string) => number;
  /** Best single match counts (e.g. biggest hit) instead of a running total. */
  best?: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const uses = (m: MatchStats, ...kinds: string[]) => kinds.reduce((s, k) => s + ((m.cardUses as Record<string, number | undefined>)[k] ?? 0), 0);

export const MISSION_DEFS: MissionDef[] = [
  { id: 'damage', text: (t) => `Deal ${t} damage`, targets: [100, 160, 250], xp: 50, count: (m) => m.damageDealt },
  { id: 'kos', text: (t) => `Knock out ${plural(t, 'rival')}`, targets: [2, 3, 5], xp: 60, count: (m) => m.kos },
  { id: 'wins', text: (t) => `Win ${plural(t, 'battle')}`, targets: [1, 2, 3], xp: 80, count: (m) => (m.won ? 1 : 0) },
  { id: 'games', text: (t) => `Play ${plural(t, 'battle')}`, targets: [2, 3, 4], xp: 35, count: () => 1 },
  { id: 'podium', text: (t) => `Finish in the top 2 ${t === 1 ? 'once' : `${t} times`}`, targets: [1, 2, 3], xp: 50, count: (m) => (m.placement && m.placement <= 2 ? 1 : 0) },
  { id: 'reverses', text: (t) => `Bounce back ${plural(t, 'attack')} with Reverse`, targets: [2, 3, 5], xp: 45, count: (m) => m.reverses },
  { id: 'blocks', text: (t) => `Block ${plural(t, 'attack')}`, targets: [2, 3, 5], xp: 45, count: (m) => m.blocks },
  { id: 'bighit', text: (t) => `Land a single hit of ${t}+ damage`, targets: [30, 45, 60], xp: 55, best: true, count: (m) => m.biggestHit },
  { id: 'combo', text: (t) => `Put ${t}+ cards on one attack`, targets: [3, 4, 5], xp: 50, best: true, count: (m) => m.maxCardsInAttack },
  { id: 'elements', text: (t) => `Play ${plural(t, 'elemental card')}`, targets: [2, 4, 6], xp: 50, count: (m) => uses(m, 'fire', 'ice', 'lightning') },
  { id: 'multipliers', text: (t) => `Play ${plural(t, 'multiplier card')}`, targets: [3, 5, 8], xp: 40, count: (m) => uses(m, 'multiplier') },
  { id: 'actions', text: (t) => `Play ${plural(t, 'Skip or Discard card')}`, targets: [2, 4, 6], xp: 45, count: (m) => uses(m, 'skip', 'discard', 'discardAction', 'discardAttack', 'discardMultipliers') },
  { id: 'ultimates', text: (t) => `Unleash ${plural(t, 'ultimate')}`, targets: [1, 2, 3], xp: 60, count: (m) => m.ultimates },
  { id: 'survivor', text: (t) => `Win with ${t}+ HP left`, targets: [30, 50, 70], xp: 70, best: true, count: (m) => (m.won ? m.finalHp : 0) },
  { id: 'boss', text: () => 'Defeat a boss', targets: [1], xp: 110, count: (m, mode) => (mode === 'boss' && m.won ? 1 : 0) },
  { id: 'daily', text: () => 'Play the Daily Challenge', targets: [1], xp: 40, count: (_m, mode) => (mode === 'daily' ? 1 : 0) },
  { id: 'story', text: () => 'Win a Crusade chapter', targets: [1], xp: 70, count: (m, mode) => (mode === 'story' && m.won ? 1 : 0) },
];

const DEF_BY_ID = Object.fromEntries(MISSION_DEFS.map((d) => [d.id, d]));

export interface Mission {
  def: string;
  text: string;
  target: number;
  rarity: Rarity;
  xp: number;
  /** Secretly rolled: pays double when completed. Revealed on completion. */
  lucky: boolean;
  progress: number;
  done: boolean;
}

export interface DailyMissions {
  day: string;
  list: Mission[];
  rerolls: number;
  /** Bumped by each reroll so the next roll differs. */
  serial: number;
  /** All three done: the sweep bonus has been paid. */
  swept: boolean;
}

export const MISSIONS_PER_DAY = 3;
export const FREE_REROLLS = 1;
export const SWEEP_XP = 100;
export const LUCKY_CHANCE = 0.2;

export function dayKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Milliseconds until the next local midnight. */
export function msUntilReset(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - now;
}

function seedFor(day: string, serial: number): number {
  let h = 2166136261;
  for (const ch of `${day}#${serial}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h | 0;
}

/** A tiny stream over the engine's mulberry32. */
function stream(seed: number) {
  let s = seed;
  return () => {
    const [v, n] = nextRandom(s);
    s = n;
    return v;
  };
}

function rollRarity(r: number): Rarity {
  let x = r * 100;
  for (const k of Object.keys(RARITY) as Rarity[]) {
    if (x < RARITY[k].weight) return k;
    x -= RARITY[k].weight;
  }
  return 'common';
}

function rollOne(rand: () => number, exclude: string[]): Mission {
  const pool = MISSION_DEFS.filter((d) => !exclude.includes(d.id));
  const def = pool[Math.floor(rand() * pool.length)];
  const step = Math.floor(rand() * def.targets.length);
  const target = def.targets[step];
  const rarity = rollRarity(rand());
  // ±15% jitter, harder targets and rarer rolls pay more; rounded to 5.
  const xp = Math.max(5, Math.round((def.xp * (0.85 + rand() * 0.3) * (1 + step * 0.4) * RARITY[rarity].mult) / 5) * 5);
  return { def: def.id, text: def.text(target), target, rarity, xp, lucky: rand() < LUCKY_CHANCE, progress: 0, done: false };
}

export function rollDay(day: string): DailyMissions {
  const rand = stream(seedFor(day, 0));
  const list: Mission[] = [];
  for (let i = 0; i < MISSIONS_PER_DAY; i++) list.push(rollOne(rand, list.map((m) => m.def)));
  return { day, list, rerolls: FREE_REROLLS, serial: 0, swept: false };
}

/** Today's missions, rolling a fresh set when the day has changed. */
export function currentMissions(saved: DailyMissions | null | undefined, now: number): DailyMissions {
  const day = dayKey(now);
  return saved && saved.day === day ? saved : rollDay(day);
}

/** Swap one unfinished mission for a new random one. */
export function reroll(dm: DailyMissions, index: number): DailyMissions {
  const old = dm.list[index];
  if (!old || old.done || dm.rerolls <= 0) return dm;
  const serial = dm.serial + 1;
  const rand = stream(seedFor(dm.day, serial));
  const fresh = rollOne(rand, dm.list.map((m) => m.def));
  return { ...dm, serial, rerolls: dm.rerolls - 1, list: dm.list.map((m, i) => (i === index ? fresh : m)) };
}

export interface MissionResult {
  missions: DailyMissions;
  /** Missions this match finished. */
  completed: Mission[];
  /** Missions that moved but aren't finished yet. */
  advanced: Mission[];
  lines: XpLine[];
  sweep: boolean;
}

/** Folds a finished match into today's missions and prices what it completed. */
export function applyMatch(saved: DailyMissions | null | undefined, m: MatchStats, mode: string, now: number): MissionResult {
  const dm = currentMissions(saved, now);
  const completed: Mission[] = [];
  const advanced: Mission[] = [];
  const lines: XpLine[] = [];
  const list = dm.list.map((ms) => {
    if (ms.done) return ms;
    const def = DEF_BY_ID[ms.def];
    if (!def) return ms;
    const v = def.count(m, mode);
    if (v <= 0) return ms;
    const progress = Math.min(ms.target, def.best ? Math.max(ms.progress, v) : ms.progress + v);
    const next = { ...ms, progress, done: progress >= ms.target };
    if (next.done) {
      completed.push(next);
      lines.push({ label: `${next.lucky ? 'Lucky ×2! ' : ''}Mission: ${next.text}`, xp: next.xp * (next.lucky ? 2 : 1) });
    } else if (progress > ms.progress) advanced.push(next);
    return next;
  });
  const sweep = !dm.swept && list.every((x) => x.done);
  if (sweep) lines.push({ label: 'Daily sweep: all missions done', xp: SWEEP_XP });
  return { missions: { ...dm, list, swept: dm.swept || sweep }, completed, advanced, lines, sweep };
}
