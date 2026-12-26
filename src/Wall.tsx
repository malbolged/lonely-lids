import { useMutation, useQuery } from 'convex/react';
import { useState } from 'react';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import Ad from './Ad';
import { Link, Tub, burp } from './bits';

export default function Wall() {
  const ads = useQuery(api.ads.wall);
  const heart = useMutation(api.ads.heart);
  const [mine, setMine] = useState<string[]>([]);
  return (
    <div className="wall">
      <h1>Lonely hearts</h1>
      <p className="lede">Lids without tubs and tubs without lids, from drawers everywhere.</p>
      {ads === undefined ? (
        <p className="quiet">Unfolding the paper</p>
      ) : ads.length === 0 ? (
        <div className="empty">
          <Tub label="A lonely tub" tub="#f49ab0" wide={0.5} mood="sad" />
          <p>Nobody is looking today. Find your own strays first.</p>
          <Link to="/" className="btn">Photograph a drawer</Link>
        </div>
      ) : (
        <div className="paper">
          {ads.map((ad) => (
            <Ad key={ad._id} ad={ad}>
              <button
                className="heart"
                disabled={mine.includes(ad._id)}
                onClick={() => {
                  burp();
                  setMine([...mine, ad._id]);
                  void heart({ ad: ad._id as Id<'ads'> });
                }}
                aria-label={`Send ${ad.headline} a heart`}
              >
                ♥ {ad.hearts || 'Send a heart'}
              </button>
            </Ad>
          ))}
        </div>
      )}
    </div>
  );
}
