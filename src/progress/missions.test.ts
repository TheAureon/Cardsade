import { describe, expect, it } from 'vitest';
import { applyMatch, currentMissions, dayKey, MISSION_DEFS, reroll, rollDay, SWEEP_XP, type DailyMissions } from './missions';
import { award, newMatch, newProfile } from './progression';

const NOW = new Date(2026, 11, 6, 12).getTime();

function withList(day: string, defs: [string, number][]): DailyMissions {
  return {
    day,
    serial: 0,
    rerolls: 1,
    swept: false,
    list: defs.map(([def, target]) => ({ def, text: def, target, rarity: 'common', xp: 50, lucky: false, progress: 0, done: false })),
  };
}

describe('daily missions', () => {
  it('rolls the same three distinct missions for a day, and different ones on other days', () => {
    const a = rollDay('2026-12-06');
    expect(rollDay('2026-12-06')).toEqual(a);
    expect(a.list).toHaveLength(3);
    expect(new Set(a.list.map((m) => m.def)).size).toBe(3);
    const days = Array.from({ length: 20 }, (_, i) => rollDay(`2026-01-${String(i + 1).padStart(2, '0')}`).list.map((m) => m.def).join());
    expect(new Set(days).size).toBeGreaterThan(10);
  });

  it('rolls a spread of rarities and lucky flags over many days', () => {
    const all = Array.from({ length: 400 }, (_, i) => rollDay(`d${i}`).list).flat();
    const rarities = new Set(all.map((m) => m.rarity));
    expect(rarities.size).toBe(4);
    const lucky = all.filter((m) => m.lucky).length / all.length;
    expect(lucky).toBeGreaterThan(0.12);
    expect(lucky).toBeLessThan(0.28);
    for (const m of all) expect(m.xp % 5).toBe(0);
  });

  it('starts a new set when the day changes', () => {
    const old = rollDay('2020-01-01');
    expect(currentMissions(old, NOW).day).toBe(dayKey(NOW));
    expect(currentMissions(old, new Date(2020, 0, 1, 9).getTime())).toBe(old);
  });

  it('rerolls one unfinished mission once, keeping the others', () => {
    const dm = rollDay('2026-12-06');
    const next = reroll(dm, 1);
    expect(next.rerolls).toBe(0);
    expect(next.list[0]).toEqual(dm.list[0]);
    expect(next.list[2]).toEqual(dm.list[2]);
    expect(new Set(next.list.map((m) => m.def)).size).toBe(3);
    expect(reroll(next, 0)).toBe(next);
    const done = { ...dm, list: dm.list.map((m, i) => (i === 0 ? { ...m, done: true } : m)) };
    expect(reroll(done, 0)).toBe(done);
  });

  it('adds totals across matches and keeps the best for best-of missions', () => {
    const day = dayKey(NOW);
    let dm = withList(day, [
      ['damage', 100],
      ['bighit', 45],
      ['games', 3],
    ]);
    const m1 = { ...newMatch('me', 2, 100), damageDealt: 60, biggestHit: 30 };
    let r = applyMatch(dm, m1, 'quick', NOW);
    expect(r.missions.list.map((m) => m.progress)).toEqual([60, 30, 1]);
    expect(r.completed).toHaveLength(0);
    dm = r.missions;
    r = applyMatch(dm, { ...m1, biggestHit: 20 }, 'quick', NOW);
    expect(r.missions.list.map((m) => m.progress)).toEqual([100, 30, 2]);
    expect(r.completed.map((m) => m.def)).toEqual(['damage']);
    expect(r.lines[0].xp).toBe(50);
    r = applyMatch(r.missions, { ...m1, biggestHit: 50 }, 'quick', NOW);
    expect(r.sweep).toBe(true);
    expect(r.lines.at(-1)!.xp).toBe(SWEEP_XP);
    expect(applyMatch(r.missions, m1, 'quick', NOW).lines).toHaveLength(0);
  });

  it('pays lucky missions double and counts mode missions only in their mode', () => {
    const dm = withList(dayKey(NOW), [
      ['boss', 1],
      ['daily', 1],
      ['wins', 1],
    ]);
    dm.list[2].lucky = true;
    const won = { ...newMatch('me', 3, 100), won: true, placement: 1 };
    const quick = applyMatch(dm, won, 'quick', NOW);
    expect(quick.completed.map((m) => m.def)).toEqual(['wins']);
    expect(quick.lines[0]).toEqual({ label: 'Lucky ×2! Mission: wins', xp: 100 });
    const boss = applyMatch(dm, won, 'boss', NOW);
    expect(boss.completed.map((m) => m.def)).toEqual(['boss', 'wins']);
  });

  it('every mission def counts something from a busy match', () => {
    const busy = {
      ...newMatch('me', 3, 100),
      damageDealt: 300, kos: 5, won: true, placement: 1, reverses: 5, blocks: 5, biggestHit: 80,
      maxCardsInAttack: 6, ultimates: 3, finalHp: 90,
      cardUses: { fire: 2, ice: 2, lightning: 2, multiplier: 8, skip: 3, discard: 3 },
    };
    const modes: Record<string, string> = { boss: 'boss', daily: 'daily', story: 'story' };
    for (const d of MISSION_DEFS) expect(d.count(busy, modes[d.id] ?? 'quick'), d.id).toBeGreaterThan(0);
  });

  it('award adds mission XP to the total and saves progress on the profile', () => {
    const p = { ...newProfile(), missions: withList(dayKey(NOW), [['games', 1], ['kos', 5], ['blocks', 5]]) };
    const a = award(newMatch('me', 1, 100), p, p.xp, NOW);
    expect(a.lines.some((l) => l.label === 'Mission: games')).toBe(true);
    expect(a.profile.missions!.list[0].done).toBe(true);
    expect(a.total).toBe(a.profile.xp - p.xp);
    const off = award(newMatch('me', 1, 100), p, p.xp, NOW, { missions: false });
    expect(off.missions).toBeNull();
  });
});
