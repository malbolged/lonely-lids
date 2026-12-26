import { useMutation } from 'convex/react';
import { useRef, useState } from 'react';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import Credit from './Credit';
import { Tub, burp, go, say, visitor } from './bits';

const SAMPLES = [
  { id: 'kitchen', name: 'The green lino' },
  { id: 'cabin', name: 'The cabin floor' },
  { id: 'patio', name: 'The terracotta tiles' },
  { id: 'takeaway', name: 'The takeaway box, a real photo', aspect: 1280 / 921 },
];

// Shrink in the browser: faster upload, and redrawing drops the location data phones hide in photos.
async function shrink(file: File) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s);
  c.height = Math.round(img.height * s);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88));
  if (!blob) throw new Error('no blob');
  return { blob, aspect: c.width / c.height };
}

export default function Home() {
  const uploadUrl = useMutation(api.drawers.uploadUrl);
  const open = useMutation(api.drawers.open);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function send(file?: File | null) {
    if (!file || busy) return;
    burp();
    setBusy('photo');
    setError('');
    try {
      const { blob, aspect } = await shrink(file).catch(() => {
        throw { data: 'That file would not open as a photo. A JPG or PNG works best.' };
      });
      const res = await fetch(await uploadUrl(), { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      if (!res.ok) throw { data: 'The upload did not go through. Check your connection and try again.' };
      const { storageId } = (await res.json()) as { storageId: Id<'_storage'> };
      go(`/d/${await open({ visitor: visitor(), aspect, photo: storageId })}`);
    } catch (e) {
      setError(say(e));
      setBusy('');
    }
  }

  async function sample(id: string, aspect = 4 / 3) {
    if (busy) return;
    burp();
    setBusy(id);
    setError('');
    try {
      go(`/d/${await open({ visitor: visitor(), aspect, sample: id })}`);
    } catch (e) {
      setError(say(e));
      setBusy('');
    }
  }

  return (
    <div
      className={`home ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void send(e.dataTransfer.files[0]);
      }}
    >
      <section className="hero">
        <div className="pitch">
          <h1>Which lid fits which tub?</h1>
          <p className="lede">Tip out the drawer and take one photo. We measure every rim and pair them up.</p>
          <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void send(e.target.files?.[0])} />
          <button className="snap" onClick={() => input.current?.click()} disabled={!!busy}>
            <span className="snaplid">{busy === 'photo' ? 'Sending it over' : 'Photograph my drawer'}</span>
            <span className="snaptub" aria-hidden />
          </button>
          {error && (
            <p className="oops" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="shelf" aria-hidden>
          <div className="s1"><Tub label="" lid="#ee4b2b" tub="#f2b61c" wide={0.9} mood="hopeful" /></div>
          <div className="s2"><Tub label="" tub="#f49ab0" wide={0.35} deep="deep" mood="sad" /></div>
          <div className="s3"><Tub label="" lid="#2f7f78" tub="#8fc7e8" wide={0.6} deep="shallow" mood="happy" on /></div>
        </div>
      </section>

      <section className="borrow">
        <h2>No drawer handy? Borrow one of ours</h2>
        <div className="samples">
          {SAMPLES.map((s) => (
            <button key={s.id} onClick={() => void sample(s.id, s.aspect)} disabled={!!busy} className={busy === s.id ? 'busy' : ''}>
              <img src={`/samples/${s.id}.jpg`} alt={s.id === 'takeaway' ? 'A clear plastic tub and its lid side by side, seen from above' : 'Lids and tubs spread out on a floor, seen from above'} width="400" height="300" />
              <span>{busy === s.id ? 'Opening' : s.name}</span>
            </button>
          ))}
        </div>
        <p className="credit">The first three are computer drawings. The takeaway box is real. <Credit /></p>
      </section>

      <section className="how">
        <h2>For a good match</h2>
        <ul>
          <li><b>Tubs all the same way up.</b> Upside down works best, rims on the floor.</li>
          <li><b>Nothing touching.</b> A finger of floor between each one.</li>
          <li><b>Shoot from above.</b> A bit crooked is fine, we straighten it.</li>
          <li><b>Pale tubs, pale floor?</b> Lay a dark towel down first, so the rims show.</li>
          <li><b>Add a bank card, face down.</b> You get sizes in centimetres too.</li>
        </ul>
      </section>
    </div>
  );
}
