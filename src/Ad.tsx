import type { ReactNode } from 'react';

export type AdData = { _id: string; kind: string; name: string; hex: string; round: boolean; shape: number[][]; w?: number; h?: number; headline: string; body: string; hearts: number };

export const cm = (a: { w?: number; h?: number; round?: boolean }) => (!a.w || !a.h ? '' : a.round ? `${a.w.toFixed(1)}\u00a0cm across` : `${a.w.toFixed(1)}\u00a0×\u00a0${a.h.toFixed(1)}\u00a0cm`);

export default function Ad({ ad, children }: { ad: AdData; children?: ReactNode }) {
  return (
    <article className="ad">
      <svg viewBox="-.06 -.06 1.12 1.12" aria-hidden>
        <polygon points={ad.shape.map((p) => p.join(',')).join(' ')} fill={ad.hex} stroke="#36142f" strokeWidth=".025" strokeLinejoin="round" />
      </svg>
      <div>
        <h3>{ad.headline}</h3>
        <p>{ad.body}</p>
        <p className="fine">
          {ad.name}
          {cm(ad) && `, ${cm(ad)}`}
        </p>
      </div>
      {children && <div className="adfoot">{children}</div>}
    </article>
  );
}
