import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Avatar } from './Avatar';
import { updateProfile } from './profileStore';
import { sfx } from './sound';
import { STEPS, waitLine, type LessonCtx } from './tutorial';

type Rect = { top: number; left: number; width: number; height: number };

/** Follows an element's on-screen box every frame (cards and buttons move and animate). */
function useRectOf(selector: string | null): Rect | null {
  const [rect, setRect] = useState<Rect | null>(null);
  const last = useRef('');
  useEffect(() => {
    if (!selector) {
      setRect(null);
      last.current = '';
      return;
    }
    let raf = 0;
    // On short screens the hand can sit below the fold: bring the target into view once.
    let scrolled = false;
    const tick = () => {
      if (!scrolled) {
        const target = document.querySelector(selector);
        if (target) {
          scrolled = true;
          const r = target.getBoundingClientRect();
          if (r.top < 0 || r.bottom > window.innerHeight) target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      }
      const el = document.querySelector(selector);
      const r = el?.getBoundingClientRect();
      const next = r && r.width > 0 ? { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) } : null;
      const key = next ? `${next.top},${next.left},${next.width},${next.height}` : '';
      if (key !== last.current) {
        last.current = key;
        setRect(next);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [selector]);
  return rect;
}

/** Steps after the welcome card, for the "3 of 10" counter. */
const COUNTED = STEPS.length - 1;

function Progress({ step }: { step: number }) {
  return (
    <span className="coach-progress" aria-label={`Step ${Math.max(1, step)} of ${COUNTED}`}>
      {Array.from({ length: COUNTED }, (_, i) => (
        <i key={i} className={i + 1 < step ? 'done' : i + 1 === step ? 'now' : ''} />
      ))}
    </span>
  );
}

/**
 * The tutorial coach. Spotlights the one thing to do next, explains it in a
 * bubble beside it, and shows how far through the lesson you are.
 */
export function Coach({ step, ctx, onNext, onSkip }: { step: number; ctx: LessonCtx; onNext: () => void; onSkip: () => void }) {
  const s = STEPS[step];
  const live = s ? (s.ready?.(ctx) ?? true) : false;
  const focus = s && live && !s.modal ? (s.focus?.(ctx) ?? null) : null;
  const rect = useRectOf(focus);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [bubbleH, setBubbleH] = useState(120);
  useLayoutEffect(() => {
    if (bubbleRef.current) setBubbleH(bubbleRef.current.offsetHeight);
  });

  // A soft cue each time a new step starts.
  const seen = useRef(-1);
  useEffect(() => {
    if (s && live && seen.current !== step) {
      seen.current = step;
      if (step > 0) sfx.select(2);
    }
  }, [s, live, step]);

  if (!s) return null;
  const next = () => {
    sfx.click();
    onNext();
  };
  const skip = (
    <button type="button" className="coach-skip" onClick={onSkip}>
      Skip tutorial
    </button>
  );

  if (s.modal) {
    return (
      <div className="overlay coach-modal">
        <div className="comic-panel coach-card" role="dialog" aria-label={s.title}>
          <div className="coach-face big">
            <Avatar seed={0} mood="win" crop="face" />
          </div>
          <h2>{s.title}</h2>
          <p>{s.text(ctx)}</p>
          <ol className="coach-plan">
            <li>Build an attack from number and multiplier cards</li>
            <li>Draw to refill your hand and end your turn</li>
            <li>Defend when you're attacked</li>
          </ol>
          <button type="button" className="btn primary big" onClick={next} autoFocus>
            {s.next}
          </button>
          {skip}
        </div>
      </div>
    );
  }

  const line = live ? { title: s.title, text: s.text(ctx) } : waitLine(ctx);
  if (!line) return null;

  // Put the bubble on the far side of the spotlight from the screen edge it's nearest.
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(380, vw - 32);
  let style: CSSProperties;
  let arrow: 'up' | 'down' | null = null;
  let arrowX = 0;
  if (rect) {
    const cx = rect.left + rect.width / 2;
    const left = Math.min(Math.max(16, cx - width / 2), vw - width - 16);
    arrowX = Math.min(Math.max(20, cx - left), width - 20);
    const below = rect.top + rect.height / 2 < vh / 2 && rect.top + rect.height + 18 + bubbleH < vh;
    if (below) {
      style = { left, top: rect.top + rect.height + 18, width };
      arrow = 'up';
    } else {
      style = { left, top: Math.max(8, rect.top - 18 - bubbleH), width };
      arrow = 'down';
    }
  } else {
    style = { left: (vw - width) / 2, top: Math.round(vh * 0.36), width };
  }

  return (
    <>
      {rect && (
        <div
          className="coach-spot"
          aria-hidden="true"
          style={{ top: rect.top - 8, left: rect.left - 8, width: rect.width + 16, height: rect.height + 16 }}
        />
      )}
      <div
        ref={bubbleRef}
        className={`coach-bubble${arrow ? ` arrow-${arrow}` : ''}${live ? '' : ' waiting'}`}
        style={{ ...style, '--arrow-x': `${arrowX}px` } as CSSProperties}
        role="status"
        aria-live="polite"
        key={live ? s.id : 'wait'}
      >
        <div className="coach-top">
          <span className="coach-face">
            <Avatar seed={0} mood="win" crop="face" />
          </span>
          <b>{line.title}</b>
          {step > 0 && <Progress step={step} />}
        </div>
        <p>{line.text}</p>
        <div className="coach-actions">
          {skip}
          {live && s.next && (
            <button type="button" className="btn primary" onClick={next}>
              {s.next}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/** End of the lesson: what you learned and where to go next. */
export function Graduation({ won, onDone, onAgain }: { won: boolean; onDone: () => void; onAgain?: () => void }) {
  useEffect(() => {
    updateProfile((p) => ({ ...p, tutorialDone: true }));
    if (won) sfx.win();
  }, [won]);
  return (
    <div className={`overlay ${won ? 'won' : 'lost'}`}>
      <div className="comic-panel coach-card graduation">
        <small className="coach-kicker">Tutorial complete</small>
        <h2 className="big">{won ? "You're ready!" : 'Good practice!'}</h2>
        <ul className="grad-list">
          <li>
            <b>Numbers add, multipliers multiply.</b> Every attack starts at 1.
          </li>
          <li>
            <b>Attack, then Draw</b> to refill your hand. Drawing ends your turn.
          </li>
          <li>
            <b>When attacked:</b> Reverse sends it back, Block stops it, Take it if you have neither.
          </li>
          <li>
            <b>Elements</b> like Fire ride along on an attack for extra effects.
          </li>
        </ul>
        <p className="muted">Real battles add more: Skip and Discard cards, ultimate moves and wild events. "How to play" on the menu explains them all.</p>
        <button type="button" className="btn primary big" onClick={onDone} autoFocus>
          Start playing
        </button>
        {onAgain && (
          <button type="button" className="btn ghost" onClick={onAgain}>
            Practice again
          </button>
        )}
      </div>
    </div>
  );
}
