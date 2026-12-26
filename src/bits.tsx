import { useEffect, useState, type ReactNode } from 'react';

// ---- tiny router ----
export function go(path: string) {
  history.pushState(null, '', path);
  dispatchEvent(new PopStateEvent('popstate'));
  scrollTo(0, 0);
}
export function usePath() {
  const [p, set] = useState(location.pathname);
  useEffect(() => {
    const f = () => set(location.pathname);
    addEventListener('popstate', f);
    return () => removeEventListener('popstate', f);
  }, []);
  return p;
}
export function Link({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}

export function visitor() {
  try {
    const v = localStorage.getItem('ll-visitor') ?? crypto.randomUUID();
    localStorage.setItem('ll-visitor', v);
    return v;
  } catch {
    return crypto.randomUUID();
  }
}

// ---- the burp: air leaving a tub as the lid goes on ----
let ac: AudioContext | undefined;
export function burp(good = true) {
  try {
    ac ??= new AudioContext();
    const t = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = good ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(good ? 150 : 240, t);
    o.frequency.exponentialRampToValueAtTime(good ? 330 : 90, t + 0.13);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + 0.2);
  } catch {
    /* silence is fine */
  }
}

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
};
export const inkOn = (hex: string) => (lum(hex) > 0.42 ? '#36142f' : '#f6fbf7');

export type Mood = 'hopeful' | 'happy' | 'sad' | 'asleep';

function Face({ x, y, mood, ink }: { x: number; y: number; mood: Mood; ink: string }) {
  const mouth = { hopeful: 'M-7 11q7 5 14 0', happy: 'M-9 9q9 11 18 0', sad: 'M-7 14q7-6 14 0', asleep: 'M-4 12h8' }[mood];
  return (
    <g transform={`translate(${x} ${y})`} stroke={ink} strokeWidth="3" strokeLinecap="round" fill="none">
      {mood === 'happy' || mood === 'asleep' ? (
        <path d={mood === 'happy' ? 'M-17 1q4-6 8 0M9 1q4-6 8 0' : 'M-17 0q4 4 8 0M9 0q4 4 8 0'} />
      ) : (
        <g fill={ink} stroke="none" className="blink">
          <circle cx="-13" cy="0" r="3.6" />
          <circle cx="13" cy="0" r="3.6" />
        </g>
      )}
      <path d={mouth} />
    </g>
  );
}

// Side view of a tub, its lid, or both. Widths are true to each other within a drawer.
export function Tub({ lid, tub, wide = 1, deep = 'medium', mood, on, label }: { lid?: string; tub?: string; wide?: number; deep?: string; mood: Mood; on?: boolean; label: string }) {
  const w = 60 + 84 * Math.min(1, Math.max(0, wide));
  const h = { shallow: 46, medium: 60, deep: 76 }[deep] ?? 60;
  const top = 108 - h;
  const x = 80 - w / 2;
  return (
    <svg viewBox="0 0 160 116" className={`tub ${on ? 'on' : ''}`} role="img" aria-label={label}>
      <ellipse cx="80" cy="110" rx={w / 2} ry="4" fill="#36142f" opacity=".16" />
      {tub && (
        <>
          <path d={`M${x + 3} ${top}H${x + w - 3}L${x + w - 11} 102q-1 7-8 7H${x + 19}q-7 0-8-7Z`} fill={tub} />
          <path d={`M${x + 12} ${top + 9}l4 ${h - 24}`} stroke="#fff" strokeOpacity=".5" strokeWidth="5" strokeLinecap="round" />
          <rect x={x} y={top - 3} width={w} height="7" rx="3.5" fill={tub} />
          <rect x={x} y={top - 3} width={w} height="7" rx="3.5" fill="#36142f" opacity=".14" />
          <Face x={80} y={top + h * 0.42} mood={mood} ink={inkOn(tub)} />
        </>
      )}
      {lid && (
        <g className="lid" style={{ '--up': tub ? '-19px' : '0px' } as React.CSSProperties}>
          <g transform={tub ? `translate(0 ${top - 10})` : 'translate(0 86)'}>
            <rect x={x - 4} y="0" width={w + 8} height={tub ? 13 : 22} rx="6" fill={lid} />
            <rect x={x + 8} y="-4" width={w - 16} height="6" rx="3" fill={lid} />
            <rect x={x + 8} y="-4" width={w - 16} height="6" rx="3" fill="#fff" opacity=".35" />
            {!tub && <g transform="translate(80 7) scale(.62)"><Face x={0} y={0} mood={mood} ink={inkOn(lid)} /></g>}
          </g>
        </g>
      )}
    </svg>
  );
}

export const say = (e: unknown) => {
  const data = (e as { data?: unknown })?.data;
  return typeof data === 'string' ? data : 'Something slipped. Try again.';
};
