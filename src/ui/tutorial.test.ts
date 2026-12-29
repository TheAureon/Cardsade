import { describe, expect, it } from 'vitest';
import { trainerBot } from '../engine/bot';
import { applyAction, createGame, getPending, getPlayerView } from '../engine/engine';
import type { Action, Card, FxEvent, GameState } from '../engine/types';
import { tutorialMatch } from './modes';
import { advance, gates, STEPS, type LessonCtx } from './tutorial';

function play(state: GameState, a: Action): GameState {
  const r = applyAction(state, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error}`);
  return r.state;
}

describe('tutorial lesson', () => {
  it('walks a player who follows every tip from welcome to victory', () => {
    const setup = tutorialMatch('Tester');
    let state = createGame(setup.seats, setup.config);
    const me = 'human';
    const rival = setup.seats[1].id;
    let step = 0;
    let selected: Card[] = [];
    let seenLog = 0;
    const visited: string[] = [];
    const ctx = (): LessonCtx => ({ view: getPlayerView(state, me), selected, me, rival, rivalName: 'Sir Clank' });
    const sync = () => {
      const view = getPlayerView(state, me);
      const events = view.log.filter((e) => e.id > seenLog && e.fx).map((e) => e.fx as FxEvent);
      seenLog = view.log.at(-1)?.id ?? seenLog;
      // The UI clears the selection whenever the decision changes (new turn, new phase).
      if (events.length) selected = [];
      step = advance(step, ctx(), events);
      if (STEPS[step] && visited.at(-1) !== STEPS[step].id) visited.push(STEPS[step].id);
    };
    sync();

    for (let guard = 0; guard < 300 && getPending(state).kind !== 'gameOver'; guard++) {
      const p = getPending(state);
      if (p.kind === 'gameOver') break;
      if (p.player !== me) {
        state = play(state, trainerBot(getPlayerView(state, p.player)));
        sync();
        continue;
      }
      const s = STEPS[step];
      const c = ctx();
      const g = gates(step, c);
      const pick = (kind: Card['kind'], value?: number) => {
        const card = c.view.hand.find((x) => x.kind === kind && (value === undefined || x.value === value) && !selected.includes(x));
        expect(card, `${s.id} wants ${kind}`).toBeTruthy();
        expect(g.cards ? g.cards(card!) : true, `${s.id} lets you pick ${kind}`).toBe(true);
        selected = [...selected, card!];
      };
      switch (s?.id) {
        case 'welcome':
        case 'rival':
          step++;
          break;
        case 'six':
          pick('number', 6);
          break;
        case 'four':
          pick('number', 4);
          break;
        case 'double':
          pick('multiplier', 2);
          break;
        case 'attack':
          expect(g.ctls).toEqual(['attack']);
          state = play(state, { type: 'attack', player: me, target: rival, cardIds: selected.map((x) => x.id) });
          break;
        case 'draw':
          expect(g.ctls).toEqual(['draw']);
          state = play(state, { type: 'draw', player: me });
          break;
        case 'reverse': {
          expect(g.ctls).toEqual(['reverse']);
          const rev = c.view.hand.find((x) => x.kind === 'reverse')!;
          state = play(state, { type: 'respond', player: me, cardId: rev.id });
          break;
        }
        case 'fire':
          if (!selected.some((x) => x.kind === 'fire')) pick('fire');
          else {
            const n = c.view.hand.find((x) => x.kind === 'number');
            state = play(state, { type: 'attack', player: me, target: rival, cardIds: [...selected, ...(n ? [n] : [])].map((x) => x.id) });
          }
          break;
        default: {
          // Free play: attack with every number and multiplier, draw after, take hits.
          if (p.kind === 'main') {
            const cards = c.view.hand.filter((x) => x.kind === 'number' || x.kind === 'multiplier');
            state = play(state, { type: 'attack', player: me, target: rival, cardIds: cards.map((x) => x.id) });
          } else if (p.kind === 'post') state = play(state, { type: 'draw', player: me });
          else if (p.kind === 'response') state = play(state, { type: 'pass', player: me });
          else throw new Error(`unexpected ${p.kind}`);
        }
      }
      sync();
    }
    const end = getPending(state);
    expect(end.kind).toBe('gameOver');
    expect(end.kind === 'gameOver' && end.winner).toBe(me);
    expect(visited).toEqual(STEPS.map((s) => s.id));
    expect(step).toBe(STEPS.length);
  });

  it('locks everything during the welcome card and frees everything while waiting on the rival', () => {
    const setup = tutorialMatch('Tester');
    const state = createGame(setup.seats, setup.config);
    const c: LessonCtx = { view: getPlayerView(state, 'human'), selected: [], me: 'human', rival: setup.seats[1].id, rivalName: 'Sir Clank' };
    expect(gates(0, c).ctls).toEqual([]);
    expect(c.view.hand.every((x) => !gates(0, c).cards!(x))).toBe(true);
    // The draw step isn't live during the main phase, so nothing is locked.
    const drawStep = STEPS.findIndex((s) => s.id === 'draw');
    expect(gates(drawStep, c)).toEqual({});
  });
});
