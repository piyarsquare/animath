import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import Gallery from './chrome/Gallery';
import { LoadingScreen } from './chrome/LoadingScreen';
import { RouteBoundary } from './chrome/RouteBoundary';
import './chrome/theme.css';
import { applyPersistedSkin } from './chrome/skins';
import { apps } from './apps';

// Set <html data-theme> before first paint so every route renders skinned.
applyPersistedSkin();

const FractalsGPU = React.lazy(() => import('./animations/FractalsGPU/FractalsGPU'));
const Fractals2D = React.lazy(() => import('./animations/Fractals/Fractals2D'));
const Correspondence = React.lazy(() => import('./animations/Correspondence/Correspondence'));
const PlaneTransform = React.lazy(() => import('./animations/PlaneTransform/PlaneTransform'));
const Trinary = React.lazy(() => import('./animations/TrinaryStars/Trinary'));
const StableMatching = React.lazy(() => import('./animations/StableMatching/StableMatching'));
const AgenticSorting = React.lazy(() => import('./animations/AgenticSorting/AgenticSorting'));
const PolygonWorlds = React.lazy(() => import('./animations/PolygonWorlds/PolygonWorlds'));
const TreesAndNets = React.lazy(() => import('./animations/TreesAndNets/TreesAndNets'));
const SolidWorlds = React.lazy(() => import('./animations/SolidWorlds/SolidWorlds'));
const Argand = React.lazy(() => import('./animations/Argand/Argand'));
const EmbedComplexParticles = React.lazy(() => import('./embed/EmbedComplexParticles'));
const EmbedPlaneTransform = React.lazy(() => import('./embed/EmbedPlaneTransform'));
const CountingTheWays = React.lazy(() => import('./animations/CountingTheWays/CountingTheWays'));
const DivisionBells = React.lazy(() => import('./animations/DivisionBells/DivisionBells'));

const GardenWalk = React.lazy(() => import('./animations/GardenWalk/GardenWalk'));
const LocalSurgery = React.lazy(() => import('./animations/LocalSurgery/LocalSurgery'));

const routes: Record<string, React.ComponentType> = {
  '/complex-particles': App,
  '/plane-transform': PlaneTransform,
  '/fractals': FractalsGPU,
  '/fractals-cpu': Fractals2D,
  '/correspondence': Correspondence,
  // Trinary System is one app with two views; `/trinary-lab` is the Lab tab and
  // is kept as a route so existing deep-links resolve (see Trinary.tsx).
  '/trinary': Trinary,
  '/trinary-lab': Trinary,
  '/stable-matching': StableMatching,   // rebuilt Gale–Shapley lab (replaced the retired Stable Marriage)
  '/agentic-sorting': AgenticSorting,
  '/polygon-worlds': PolygonWorlds,
  '/trees-and-nets': TreesAndNets,
  '/solid-worlds': SolidWorlds,
  '/argand': Argand,
  // Chrome-less applet routes for embedding in web pages (docs/EMBEDS.md).
  '/embed/complex-particles': EmbedComplexParticles,
  '/embed/plane-transform': EmbedPlaneTransform,
  '/counting-the-ways': CountingTheWays,
  '/division-bells': DivisionBells,
  '/garden': GardenWalk,
  '/local-surgery': LocalSurgery,
};

function getHash(): string {
  return window.location.hash.replace(/^#/, '') || '/';
}

// The boot-time title ('animath', or '<branch> · animath' on preview deploys —
// see the branchTitle plugin in vite.config.ts). Route titles append to it so
// tabs are tellable apart without losing the preview's branch identity.
const BASE_TITLE = typeof document !== 'undefined' ? document.title : 'animath';

function routeTitle(path: string): string {
  const app = apps.find(a => a.hash === path || (path === '/trinary-lab' && a.hash === '/trinary'));
  return app ? `${app.name} · ${BASE_TITLE}` : BASE_TITLE;
}

function Router(): JSX.Element {
  const [hash, setHash] = React.useState(getHash());

  React.useEffect(() => {
    const handleHashChange = () => setHash(getHash());
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Routes may carry a `?query` (e.g. the lab's shareable config); match on path.
  const path = hash.split('?')[0];

  // Tab title names the route (a11y: link lists, history, tab bars).
  React.useEffect(() => { document.title = routeTitle(path); }, [path]);

  // The gallery is the landing page and the only cross-app hub; unknown
  // hashes fall back to it. Every app owns its chrome (Workspace + TopBar)
  // and renders bare.
  const Component = routes[path];
  if (path === '/' || !Component) return <Gallery />;

  // Boundary keyed by route: an error is contained to the app that threw it,
  // and navigating away (or Home from the error panel) always recovers.
  return (
    <RouteBoundary key={path}>
      <React.Suspense fallback={<LoadingScreen />}>
        <Component />
      </React.Suspense>
    </RouteBoundary>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Router />
  </React.StrictMode>
);
