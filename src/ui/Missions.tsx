/** Daily missions UI: rarity-framed mission cards, a slot-machine reroll and the menu panel. */
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import {
  currentMissions,
  MISSION_DEFS,
  msUntilReset,
  RARITY,
  reroll,
  SWEEP_XP,
  type DailyMissions,
  type Mission,
} from '../progress/missions';
import { getProfile, subscribeProfile, updateProfile } from './profileStore';
import { sfx } from './sound';

function countdown(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h ? `${h}h ${m}m` : `${m}m`;
}

/** Today's missions as stored, or a fresh roll if the saved set is from another day. */
export function useMissions(): DailyMissions {
  const profile = useSyncExternalStore(subscribeProfile, getProfile);
  return currentMissions(profile.missions, Date.now());
}

function MissionCard({
  mission,
  fresh,
  spinning,
  onReroll,
  index,
}: {
  mission: Mission;
  fresh?: boolean;
  spinning?: string | null;
  onReroll?: () => void;
  index: number;
}) {
  const pct = Math.min(100, (mission.progress / mission.target) * 100);
  return (
    <li
      className={`mission r-${mission.rarity}${mission.done ? ' done' : ''}${fresh ? ' fresh' : ''}${spinning ? ' spinning' : ''}`}
      style={{ '--i': index } as CSSProperties}
    >
      <span className="mission-rarity">{spinning ? '???' : RARITY[mission.rarity].name}</span>
      <b className="mission-text">{spinning ?? mission.text}</b>
      <span className="mission-track" role="meter" aria-valuenow={mission.progress} aria-valuemin={0} aria-valuemax={mission.target} aria-label="Progress">
        <span style={{ width: `${spinning ? 0 : pct}%` }} />
      </span>
      <span className="mission-foot">
        <small>
          {spinning ? 'Rolling…' : mission.done ? 'Complete' : `${mission.progress} / ${mission.target}`}
          {mission.done && mission.lucky && <em className="mission-lucky">Lucky ×2!</em>}
        </small>
        <b className="mission-xp">{spinning ? '+?? XP' : `+${mission.done && mission.lucky ? mission.xp * 2 : mission.xp} XP`}</b>
      </span>
      {onReroll && !mission.done && !spinning && (
        <button type="button" className="mission-reroll" onClick={onReroll} aria-label={`Reroll mission: ${mission.text}`} title="Reroll this mission">
          🎲
        </button>
      )}
    </li>
  );
}

/** The day's three missions. With `interactive`, unfinished ones can be rerolled (one free reroll a day). */
export function MissionList({ missions, interactive = false, highlight = [] }: { missions: DailyMissions; interactive?: boolean; highlight?: string[] }) {
  const [spin, setSpin] = useState<{ index: number; text: string } | null>(null);
  const [landed, setLanded] = useState<number | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const doReroll = (index: number) => {
    if (spin || missions.rerolls <= 0) return sfx.deselect();
    // Slot machine: flick through random missions, slowing down, then land on the real roll.
    let t = 0;
    for (let k = 0; k < 12; k++) {
      t += 40 + k * k * 1.2;
      timers.current.push(
        window.setTimeout(() => {
          setSpin({ index, text: MISSION_DEFS[Math.floor(Math.random() * MISSION_DEFS.length)].text(1 + Math.floor(Math.random() * 5)) });
          sfx.select(k);
        }, t),
      );
    }
    timers.current.push(
      window.setTimeout(() => {
        updateProfile((p) => ({ ...p, missions: reroll(currentMissions(p.missions, Date.now()), index) }));
        setSpin(null);
        setLanded(index);
        sfx.reaction(true);
        timers.current.push(window.setTimeout(() => setLanded(null), 900));
      }, t + 160),
    );
  };

  return (
    <ol className="mission-list">
      {missions.list.map((m, i) => (
        <MissionCard
          key={`${missions.serial}-${i}-${m.def}`}
          index={i}
          mission={m}
          fresh={landed === i || highlight.includes(m.def)}
          spinning={spin?.index === i ? spin.text : null}
          onReroll={interactive && missions.rerolls > 0 ? () => doReroll(i) : undefined}
        />
      ))}
    </ol>
  );
}

/** Menu overlay with today's missions, the reroll and the reset timer. */
export function MissionsPanel({ onClose }: { onClose: () => void }) {
  const missions = useMissions();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  // Store the roll so what you see is what gets tracked.
  useEffect(() => {
    if (getProfile().missions?.day !== missions.day) updateProfile((p) => ({ ...p, missions }));
  }, [missions]);
  const done = missions.list.filter((m) => m.done).length;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="comic-panel missions-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Daily missions">
        <div className="missions-head">
          <h2>Daily missions</h2>
          <span className="muted">New missions in {countdown(msUntilReset(now))}</span>
        </div>
        <MissionList missions={missions} interactive />
        <p className="missions-note">
          {done === missions.list.length ? (
            <b>All done! Sweep bonus collected.</b>
          ) : (
            <>
              {done}/{missions.list.length} done · finish all for a <b>+{SWEEP_XP} XP</b> sweep bonus. Any mission can roll <b>Lucky</b> and pay double.
            </>
          )}
          <br />
          {missions.rerolls > 0 ? `🎲 ${missions.rerolls} free reroll left today: tap the die on a mission.` : 'No rerolls left today.'}
        </p>
        <button type="button" className="btn primary" onClick={onClose}>
          Let's go
        </button>
      </div>
    </div>
  );
}
