/**
 * The tutorial lesson: one idea per step, each pointing at the exact thing to
 * tap. Steps only move forward. A step finishes on a button (`next`), on a
 * state check (`done`) or on an engine event (`on`). While a step is waiting
 * for its moment (`ready` is false), the coach shows a short "watch" line and
 * nothing is locked.
 */
import { packetDamage } from '../engine/engine';
import type { Card, FxEvent, PlayerId, PlayerView } from '../engine/types';

/** Buttons the lesson can lock or point at (each carries `data-ctl`). */
export type Ctl = 'attack' | 'draw' | 'end' | 'block' | 'reverse' | 'skip' | 'pass' | 'ult' | 'action';

export interface LessonCtx {
  view: PlayerView;
  selected: Card[];
  me: PlayerId;
  rival: PlayerId;
  rivalName: string;
}

export interface Step {
  id: string;
  title: string;
  text: (ctx: LessonCtx) => string;
  /** CSS selector of the thing to spotlight. */
  focus?: (ctx: LessonCtx) => string | null;
  /** Centered card with a button instead of a pointer bubble. */
  modal?: boolean;
  /** Finishes when the player taps this button. */
  next?: string;
  ready?: (ctx: LessonCtx) => boolean;
  done?: (ctx: LessonCtx) => boolean;
  on?: (e: FxEvent, ctx: LessonCtx) => boolean;
  /** Pass over this step (the game went another way). */
  skip?: (ctx: LessonCtx) => boolean;
  /** Which hand cards may be picked (default: any the rules allow). */
  cards?: (c: Card) => boolean;
  /** Which buttons may be pressed (default: all). */
  ctls?: Ctl[];
}

const myMain = ({ view, me }: LessonCtx) => view.pending.kind === 'main' && view.pending.player === me;
const has = (ctx: LessonCtx, kind: Card['kind'], value?: number) => ctx.selected.some((c) => c.kind === kind && (value === undefined || c.value === value));
const inHand = (ctx: LessonCtx, kind: Card['kind'], value?: number) => ctx.view.hand.some((c) => c.kind === kind && (value === undefined || c.value === value));
export const cardSelector = (kind: Card['kind'], value?: number) => `.hand-slot[data-card="${kind}"]${value === undefined ? '' : `[data-value="${value}"]`}`;
export const ctlSelector = (ctl: Ctl) => `[data-ctl="${ctl}"]`;
/** The whole seat: portrait, name and health bar. */
const seat = (id: PlayerId) => `.seat-body:has([data-seat="${id}"])`;

/** Damage the cards picked so far would deal, with the sum written out. */
export function damageSum(ctx: LessonCtx): string {
  const nums = ctx.selected.filter((c) => c.kind === 'number').map((c) => c.value);
  const mults = ctx.selected.filter((c) => c.kind === 'multiplier').map((c) => c.value);
  const base = ctx.view.config.baseDamage;
  const sum = base + nums.reduce((a, b) => a + b, 0);
  const total = sum * mults.reduce((a, b) => a * b, 1);
  const inner = [base, ...nums].join(' + ');
  return mults.length ? `(${inner}) × ${mults.join(' × ')} = ${total}` : nums.length ? `${inner} = ${total}` : `${base}`;
}

export const STEPS: Step[] = [
  {
    id: 'welcome',
    title: 'Welcome to Cardsade!',
    text: (c) =>
      `Your goal is simple: knock ${c.rivalName}'s health down to 0. On your turn you attack with cards. On his turn, you defend. This takes about 2 minutes.`,
    modal: true,
    next: "Let's go",
    ctls: [],
    cards: () => false,
  },
  {
    id: 'rival',
    title: 'Your opponent',
    text: (c) => `This is ${c.rivalName}. The green bar is his health: 45 HP. Get it to 0 and you win.`,
    focus: (c) => seat(c.rival),
    next: 'Got it',
    ctls: [],
    cards: () => false,
  },
  {
    id: 'six',
    title: 'Pick a number card',
    text: () => 'Your cards are at the bottom. Number cards add damage to your attack. Tap the 6.',
    focus: () => cardSelector('number', 6),
    ready: myMain,
    done: (c) => has(c, 'number', 6),
    skip: (c) => myMain(c) && !inHand(c, 'number', 6),
    cards: (c) => c.kind === 'number' && c.value === 6,
    ctls: [],
  },
  {
    id: 'four',
    title: 'Numbers add up',
    text: (c) => `Every attack starts at 1 damage. So far: ${damageSum(c)}. Now tap the 4 to add it too.`,
    focus: () => cardSelector('number', 4),
    ready: myMain,
    done: (c) => has(c, 'number', 4) && has(c, 'number', 6),
    skip: (c) => myMain(c) && !inHand(c, 'number', 4),
    cards: (c) => c.kind === 'number',
    ctls: [],
  },
  {
    id: 'double',
    title: 'Multiply it',
    text: (c) => `So far: ${damageSum(c)}. Multiplier cards multiply the whole total. Tap the ×2 to double it.`,
    focus: () => cardSelector('multiplier', 2),
    ready: myMain,
    done: (c) => has(c, 'multiplier') && has(c, 'number'),
    skip: (c) => myMain(c) && !inHand(c, 'multiplier'),
    cards: (c) => c.kind === 'number' || c.kind === 'multiplier',
    ctls: [],
  },
  {
    id: 'attack',
    title: 'Attack!',
    text: (c) => `${damageSum(c)} damage. The Attack button always shows the total. Tap it to hit ${c.rivalName}.`,
    focus: () => ctlSelector('attack'),
    ready: myMain,
    on: (e, c) => e.type === 'attack' && e.from === c.me,
    cards: (c) => c.kind === 'number' || c.kind === 'multiplier',
    ctls: ['attack'],
  },
  {
    id: 'draw',
    title: 'Refill your hand',
    text: () => 'Hit! Your used cards are gone. Tap Draw to get new cards. Drawing also ends your turn.',
    focus: () => ctlSelector('draw'),
    ready: (c) => c.view.pending.kind === 'post' && c.view.pending.player === c.me,
    done: (c) => c.view.turn.player !== c.me,
    ctls: ['draw'],
  },
  {
    id: 'theirTurn',
    title: 'His turn',
    text: (c) => `Now ${c.rivalName} attacks you. Watch: when an attack comes your way, you get a chance to answer it.`,
    focus: (c) => seat(c.rival),
    done: (c) => c.view.pending.kind === 'response' && c.view.pending.player === c.me && c.view.pending.packet.kind === 'attack',
    skip: myMain,
  },
  {
    id: 'reverse',
    title: 'Send it back!',
    text: (c) => {
      const p = c.view.pending;
      const dmg = p.kind === 'response' ? packetDamage(c.view, p.packet) : 0;
      return `He's attacking you for ${dmg}. Tap Reverse to bounce it straight back at him. (Block would just stop it. Take it means you take the hit.)`;
    },
    focus: () => ctlSelector('reverse'),
    ready: (c) => c.view.pending.kind === 'response' && c.view.pending.player === c.me,
    on: (e, c) => e.type === 'reverse' && e.from === c.me,
    skip: (c) => myMain(c) || (c.view.pending.kind === 'response' && c.view.pending.player === c.me && !inHand(c, 'reverse')),
    cards: () => false,
    ctls: ['reverse'],
  },
  {
    id: 'fire',
    title: 'Elements',
    text: (c) =>
      has(c, 'fire')
        ? `Now add a number too, then tap Attack. ${c.rivalName} will burn for 3 damage at the start of each of his next 3 turns.`
        : 'Your turn again! Fire is an element card. Add it to any attack for extra damage over time. Tap Fire.',
    focus: (c) => (has(c, 'fire') ? ctlSelector('attack') : cardSelector('fire')),
    ready: myMain,
    on: (e, c) => e.type === 'attack' && e.from === c.me,
    skip: (c) => myMain(c) && !inHand(c, 'fire'),
    cards: (c) => c.kind === 'fire' || c.kind === 'number' || c.kind === 'multiplier',
    ctls: ['attack'],
  },
  {
    id: 'finish',
    title: 'Finish him!',
    text: (c) =>
      myMain(c)
        ? 'You know the basics. Pick your cards and attack. When you run low, Draw. Bring his HP to 0!'
        : c.view.pending.kind === 'response' && c.view.pending.player === c.me
          ? 'Incoming! Reverse sends it back, Block stops it, or Take it.'
          : 'Keep going. Bring his HP to 0!',
    done: (c) => c.view.pending.kind === 'gameOver',
  },
];

/** A short line for while a step waits for its moment. */
export function waitLine(ctx: LessonCtx): { title: string; text: string } | null {
  const p = ctx.view.pending;
  if (p.kind === 'gameOver') return null;
  if (p.player !== ctx.me) return { title: 'Watch', text: `${ctx.rivalName} is deciding what to do…` };
  if (p.kind === 'response') return { title: 'Incoming!', text: 'Reverse sends it back, Block stops it, or Take it.' };
  return null;
}

/**
 * Moves the lesson forward: applies events seen since the last call, then
 * passes every step that is already done or skipped. Never moves back.
 */
export function advance(index: number, ctx: LessonCtx, events: FxEvent[] = []): number {
  let i = index;
  for (const e of events) {
    const s = STEPS[i];
    if (s?.on?.(e, ctx)) i++;
  }
  while (i < STEPS.length) {
    const s = STEPS[i];
    if (s.skip?.(ctx)) {
      i++;
      continue;
    }
    if (s.done?.(ctx)) {
      i++;
      continue;
    }
    break;
  }
  return i;
}

/** Locks for the current step: only while the step is live. */
export function gates(index: number, ctx: LessonCtx): { cards?: (c: Card) => boolean; ctls?: Ctl[] } {
  const s = STEPS[index];
  if (!s || !(s.ready?.(ctx) ?? true)) return {};
  return { cards: s.cards, ctls: s.ctls };
}
