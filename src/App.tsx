import Drawer from './Drawer';
import Home from './Home';
import Wall from './Wall';
import { Link, usePath } from './bits';

export default function App() {
  const path = usePath();
  const slug = path.match(/^\/d\/([a-z0-9]+)/)?.[1];
  return (
    <>
      <header className="top">
        <Link to="/" className="logo">
          Lonely Lids
        </Link>
        <Link to="/wall" className="toplink">
          Lonely hearts wall
        </Link>
      </header>
      <main>{slug ? <Drawer key={slug} slug={slug} /> : path.startsWith('/wall') ? <Wall /> : <Home />}</main>
      <footer>
        <p>Photos are deleted after a day. Only a drawn outline ever goes on the wall, and only if you put it there.</p>
      </footer>
    </>
  );
}
