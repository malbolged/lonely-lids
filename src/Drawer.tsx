import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useState } from 'react';
import Credit from './Credit';
import { SAMPLES } from './samples';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import Ad, { cm } from './Ad';
import { Link, Tub, burp, say } from './bits';

type D = NonNullable<FunctionReturnType<typeof api.drawers.get>>;
type Item = D['items'][number];

const INKS = ['#ee4b2b', '#1f6fd1', '#e0a100', '#c2307f', '#128a62', '#7a45c9', '#d9641a', '#0f8ea3', '#8a5a14', '#4c5a66'];
const mid = (i: Item) => {
  const p = i.outline;
  if (!p?.length) return [(i.box[0] + i.box[2]) / 2, (i.box[1] + i.box[3]) / 2];
  return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
};

function Photo({ d, picked, pick }: { d: D; picked: string | null; pick: (k: string | null) => void }) {
  const W = 1000;
  const H = W / d.aspect;
  const src = d.sample ? `/samples/${d.sample}.jpg` : d.photoUrl;
  const at = (k: string) => d.items.find((i) => i.key === k);
  const done = d.status === 'done';
  const numberOf = new Map(d.pairs.flatMap((p, n) => [[p.lid, n] as const, [p.tub, n] as const]));
  return (
    <div className={`photo ${d.status}`} style={{ aspectRatio: d.aspect }}>
      {src && <img src={src} alt="Your drawer, seen from above" />}
      <svg viewBox={`0 0 ${W} ${H}`}>
        {done &&
          d.pairs.map((p, n) => {
            const [a, b] = [at(p.lid), at(p.tub)];
            if (!a || !b) return null;
            const [[ax, ay], [bx, by]] = [mid(a), mid(b)];
            const [x1, y1, x2, y2] = [ax * W, ay * H, bx * W, by * H];
            const sag = 0.16 * Math.hypot(x2 - x1, y2 - y1);
            const path = `M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + sag} ${x2} ${y2}`;
            return (
              <g key={p._id} className="cord" style={{ animationDelay: `${n * 140}ms` }} opacity={picked && numberOf.get(picked) !== n ? 0.2 : 1}>
                <path d={path} stroke="#fff" strokeWidth="13" fill="none" strokeLinecap="round" />
                <path d={path} stroke={INKS[n % INKS.length]} strokeWidth="7" fill="none" strokeLinecap="round" strokeDasharray={p.close && p.verdict !== 'fits' ? '2 15' : undefined} />
              </g>
            );
          })}
        {d.items.map((i, k) => {
          const n = numberOf.get(i.key);
          const ink = i.kind === 'card' ? '#ffffff' : n === undefined ? '#36142f' : INKS[n % INKS.length];
          const [x, y] = mid(i);
          const pts = i.outline?.map(([a, b]) => `${a * W},${b * H}`).join(' ');
          const tap = done && i.kind !== 'card';
          return (
            <g
              key={i._id}
              className={`thing ${tap ? 'tap' : ''}`}
              style={{ animationDelay: `${k * 70}ms` }}
              onClick={() => tap && pick(picked === i.key ? null : i.key)}
              onKeyDown={(e) => tap && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(picked === i.key ? null : i.key))}
              tabIndex={tap ? 0 : undefined}
              role={tap ? 'button' : undefined}
              aria-label={tap ? `${i.name}, a ${i.kind}${n === undefined ? ', single' : `, pair ${n + 1}`}` : undefined}
            >
              {pts ? (
                <polygon points={pts} fill={src ? 'transparent' : i.hex} stroke={ink} strokeWidth={picked === i.key ? 10 : 5} strokeLinejoin="round" strokeDasharray={n === undefined ? '12 9' : undefined} />
              ) : (
                <rect x={i.box[0] * W} y={i.box[1] * H} width={(i.box[2] - i.box[0]) * W} height={(i.box[3] - i.box[1]) * H} rx="14" fill="none" stroke="#fff" strokeWidth="5" />
              )}
              {i.kind !== 'card' && (
                <g transform={`translate(${x * W} ${y * H})`}>
                  <circle r="25" fill={done ? ink : '#fff'} stroke="#fff" strokeWidth="4" />
                  <text textAnchor="middle" dominantBaseline="central" y="1" fill={done ? '#fff' : '#36142f'}>
                    {!done ? (i.kind === 'lid' ? 'lid' : 'tub') : n === undefined ? '?' : n + 1}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Couple({ d, n, slug, widest }: { d: D; n: number; slug: string; widest: number }) {
  const p = d.pairs[n];
  const verdict = useMutation(api.drawers.verdict);
  const [error, setError] = useState('');
  const lid = d.items.find((i) => i.key === p.lid);
  const tub = d.items.find((i) => i.key === p.tub);
  if (!lid || !tub) return null;
  const fits = p.verdict === 'fits';
  const answer = (v: 'fits' | 'nope') => {
    burp(v === 'fits');
    verdict({ slug, pair: p._id, verdict: v }).catch((e) => setError(say(e)));
  };
  return (
    <li className={`couple ${fits ? 'fits' : ''}`} style={{ '--ink': INKS[n % INKS.length] } as React.CSSProperties}>
      <span className="num">{n + 1}</span>
      <Tub label={`${lid.name} on ${tub.name}`} lid={lid.hex} tub={tub.hex} wide={((tub.w ?? 0) / widest - 0.35) / 0.65} deep={tub.depth} mood={fits ? 'happy' : 'hopeful'} on={fits} />
      <div className="who">
        <h3>
          {lid.name} <i>+</i> {tub.name}
        </h3>
        <p>
          {fits ? 'Together at last.' : p.close ? 'Worth a try. It is close, but not certain.' : 'A snug match.'} {d.hasCard && cm(tub)}
        </p>
        {error && <p className="oops">{error}</p>}
      </div>
      {!fits && (
        <div className="ask">
          <button className="yes" onClick={() => answer('fits')}>It fits</button>
          <button className="no" onClick={() => answer('nope')}>Nope</button>
        </div>
      )}
    </li>
  );
}

function Twins({ d, a, b, slug }: { d: D; a: string; b: string; slug: string }) {
  const flip = useMutation(api.drawers.flip);
  const [error, setError] = useState('');
  const two = [a, b].map((k) => d.items.find((i) => i.key === k)).filter((i) => i !== undefined);
  if (two.length < 2) return null;
  const other = two[0].kind === 'lid' ? 'tub' : 'lid';
  return (
    <div className="twins">
      <h3>Same size, both down as {two[0].kind}s</h3>
      <p>Is one of these really a {other}?</p>
      <div className="ask">
        {two.map((i) => (
          <button
            key={i._id}
            className="yes"
            onClick={() => {
              burp();
              flip({ slug, item: i._id }).catch((e) => setError(say(e)));
            }}
          >
            <span className="dot" style={{ background: i.hex }} />
            The {i.name.replace(/\b(lid|tub|rectangular|container)\b/gi, '').replace(/\s+/g, ' ').trim()} one
          </button>
        ))}
      </div>
      {error && <p className="oops">{error}</p>}
    </div>
  );
}

function Stray({ ad, slug }: { ad: D['ads'][number]; slug: string }) {
  const post = useMutation(api.ads.post);
  const near = useQuery(api.ads.matches, ad.w ? { ad: ad._id } : 'skip');
  return (
    <div className="stray">
      <Ad ad={ad}>
        <button
          className={'btn flat'}
          onClick={() => {
            burp();
            void post({ slug, ad: ad._id, posted: !ad.posted });
          }}
        >
          {ad.posted ? 'Take it off the wall' : 'Put it on the wall'}
        </button>
        {ad.posted && <Link to="/wall">See the wall</Link>}
      </Ad>
      {near?.map((o) => (
        <p key={o._id} className="near">
          <b>Someone out there fits:</b> {o.name}, {cm(o)}. “{o.headline}”
        </p>
      ))}
    </div>
  );
}

const WAIT = {
  spotting: ['Looking for lids', 'The AI is picking out every lid and tub, even the see-through ones.'],
  measuring: ['Getting the tape measure', 'Tracing each rim, straightening the photo, then taking a second look at anything that could be a lid or a tub.'],
} as const;

export default function Drawer({ slug }: { slug: string }) {
  const d = useQuery(api.drawers.get, { slug });
  const flip = useMutation(api.drawers.flip);
  const [picked, pick] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  if (d === undefined) return <p className="quiet">Opening the drawer</p>;
  if (d === null)
    return (
      <div className="empty">
        <Tub label="A lonely tub" tub="#8fc7e8" wide={0.6} mood="sad" />
        <p>There is no drawer at this address.</p>
        <Link to="/" className="btn">Start a new one</Link>
      </div>
    );

  const done = d.status === 'done';
  const lids = d.items.filter((i) => i.kind === 'lid').length;
  const tubs = d.items.filter((i) => i.kind === 'tub').length;
  const widest = Math.max(1, ...d.items.filter((i) => i.kind !== 'card').map((i) => i.w ?? 0));
  const it = d.items.find((i) => i.key === picked);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

  return (
    <div className="drawer">
      <div className="left"><div className="stay">
        <Photo d={d} picked={picked} pick={pick} />
        {done && (
          <div className="under">
            {it ? (
              <p>
                <b>{it.name}</b>
                {d.hasCard && cm(it) ? `, ${cm(it)}. ` : '. '}
                <button
                  className="link"
                  onClick={() => {
                    setError('');
                    burp();
                    flip({ slug, item: it._id as Id<'items'> }).then(() => pick(null)).catch((e) => setError(say(e)));
                  }}
                >
                  This is a {it.kind === 'lid' ? 'tub' : 'lid'}, not a {it.kind}
                </button>
              </p>
            ) : (
              <p>Did we mix up a lid and a tub? Tap it on the photo to put it right.</p>
            )}
            {error && <p className="oops">{error}</p>}
          </div>
        )}
      </div></div>

      <div className="right">
        {d.status === 'failed' ? (
          <div className="empty">
            <Tub label="A sad tub" tub="#f49ab0" wide={0.6} mood="sad" />
            <p role="alert">{d.error}</p>
            <Link to="/" className="btn">Try another photo</Link>
          </div>
        ) : !done ? (
          <div className="waiting" role="status">
            <h1>{WAIT[d.status as keyof typeof WAIT][0]}</h1>
            <p>{WAIT[d.status as keyof typeof WAIT][1]}</p>
            {d.status === 'measuring' && <p className="found">Found {plural(lids, 'lid')} and {plural(tubs, 'tub')}.</p>}
            <div className="tape" aria-hidden />
          </div>
        ) : (
          <>
            <h1>{d.pairs.length ? `${plural(d.pairs.length, 'couple')} found` : 'No matches this time'}</h1>
            {d.pairs.length > 0 && <p className="lede">Try each one and tell us how it went. A “nope” reshuffles the rest.</p>}
            <ol className="couples">
              {d.pairs.map((p, n) => (
                <Couple key={p._id} d={d} n={n} slug={slug} widest={widest} />
              ))}
            </ol>
            {d.twins.map((t) => (
              <Twins key={t.a + t.b} d={d} a={t.a} b={t.b} slug={slug} />
            ))}
          </>
        )}
      </div>

      {done && d.ads.length > 0 && (
        <section className="strays">
          <h2>Still single</h2>
          <div className="paper">
            {d.ads.map((a) => (
              <Stray key={a._id} ad={a} slug={slug} />
            ))}
          </div>
        </section>
      )}

      {done && (
        <div className="after">
          <button
            className="btn soft"
            onClick={() => {
              void navigator.clipboard.writeText(location.href).then(() => setCopied(true));
            }}
          >
            {copied ? 'Link copied' : 'Copy link for the kitchen'}
          </button>
          <Link to="/" className="btn">Do another drawer</Link>
          <p className="fine">
            {d.sample && `Sample drawer: this picture is a ${SAMPLES.some((s) => s.id === d.sample) ? 'real photo' : 'computer drawing'}, and the AI’s look at it was saved from an earlier run. The measuring was done just now. `}
            {d.sample && <><Credit id={d.sample} />{' '}</>}
            {(d.tiltDeg ?? 0) >= 1 && `Your photo was ${Math.round(d.tiltDeg!)}° off straight, so we corrected for that. `}
            {!d.hasCard && 'No bank card in the photo, so we compared sizes without centimetres.'}
          </p>
        </div>
      )}
    </div>
  );
}
