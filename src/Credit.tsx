import { SAMPLES } from './samples';

export default function Credit({ id }: { id: string }) {
  const s = SAMPLES.find((x) => x.id === id);
  if (!s) return null;
  return (
    <>
      Photo by <a href={s.page}>{s.by}</a>, {s.changed}, <a href={s.terms}>{s.licence}</a>.
    </>
  );
}
