import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from '@tanstack/react-router';
import { NotFoundView, RootLayout } from './components/ui/RootLayout';
import type { CnmcRouteSearch } from './types/cnmc';
import type { CnmcInfra5gRouteSearch } from './types/cnmcInfra5g';
import type { CnmcProvinciasRouteSearch } from './types/cnmcProvincias';
import type { RedesMuyRuralesRouteSearch } from './types/redesMuyRurales5g';
import type { UnicoRouteSearch } from './types/unico5g';
import {
  validateCnmcInfra5gSearch,
  validateCnmcProvinciasSearch,
  validateCnmcSearch,
} from './utils/cnmcSearch';
import {
  validateEliminacionesSearch,
  validateNovedadesSearch,
  validateRedesMuyRurales5gSearch,
  validateUnico5gSearch,
  validateUnicoBackhaulSearch,
  type NovedadesRouteSearch,
  type UnicoBackhaulSearch,
} from './utils/routeSearchValidators';

export type {
  CnmcInfra5gRouteSearch,
  CnmcProvinciasRouteSearch,
  CnmcRouteSearch,
  NovedadesRouteSearch,
  RedesMuyRuralesRouteSearch,
  UnicoBackhaulSearch,
  UnicoRouteSearch,
};

export interface MapaRouteSearch {
  gid?: string;
  id?: string;
  lat?: number;
  lon?: number;
}

function parseFiniteCoord(raw: unknown, min: number, max: number): number | undefined {
  let num: number | null = null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    num = raw;
  } else if (typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = Number.parseFloat(raw.trim());
    if (Number.isFinite(parsed)) {
      num = parsed;
    }
  }
  if (num !== null && num >= min && num <= max) {
    return num;
  }
  return undefined;
}

function renderRoutePendingFallback() {
  return (
    <div className="state-center-box" style={{ minHeight: '50vh' }}>
      <div className="spinner-ring" aria-hidden="true" />
      <p style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
        Cargando sección…
      </p>
    </div>
  );
}

const rootRoute = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFoundView,
});

const mapaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  validateSearch: (search: Record<string, unknown>): MapaRouteSearch => {
    const rawGid = search.gid;
    let gid: string | undefined;
    if (typeof rawGid === 'string' && rawGid.trim().length > 0) {
      gid = rawGid.trim();
    } else if (typeof rawGid === 'number' && Number.isFinite(rawGid)) {
      gid = String(rawGid);
    }

    const rawId = search.id;
    let id: string | undefined;
    if (typeof rawId === 'string' && rawId.trim().length > 0) {
      id = rawId.trim();
    }

    const lat = parseFiniteCoord(search.lat, -90, 90);
    const lon = parseFiniteCoord(search.lon, -180, 180);

    const parsed: MapaRouteSearch = {};
    if (gid !== undefined) {
      parsed.gid = gid;
    }
    if (id !== undefined) {
      parsed.id = id;
    }
    if (lat !== undefined && lon !== undefined) {
      parsed.lat = lat;
      parsed.lon = lon;
    }
    return parsed;
  },
  component: lazyRouteComponent(() => import('./views/MapaView'), 'MapaView'),
});

const novedadesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/novedades',
  validateSearch: validateNovedadesSearch,
  component: lazyRouteComponent(
    () => import('./views/NovedadesView'),
    'NovedadesView',
  ),
});

const eliminacionesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/eliminaciones',
  validateSearch: validateEliminacionesSearch,
  component: lazyRouteComponent(
    () => import('./views/EliminacionesView'),
    'EliminacionesView',
  ),
});

const unico5gRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/unico-5g',
  validateSearch: validateUnico5gSearch,
  component: lazyRouteComponent(
    () => import('./views/Unico5gView'),
    'Unico5gView',
  ),
});

const redesMuyRurales5gRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/5g-redes-muy-rurales',
  validateSearch: validateRedesMuyRurales5gSearch,
  component: lazyRouteComponent(
    () => import('./views/RedesMuyRurales5gView'),
    'RedesMuyRurales5gView',
  ),
});

const unicoBackhaulRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/unico-backhaul',
  validateSearch: validateUnicoBackhaulSearch,
  component: lazyRouteComponent(
    () => import('./views/UnicoBackhaulView'),
    'UnicoBackhaulView',
  ),
});

const cnmcRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/cnmc',
  validateSearch: validateCnmcSearch,
  component: lazyRouteComponent(() => import('./views/CnmcView'), 'CnmcView'),
});

const cnmcInfra5gRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/cnmc/infraestructuras-5g',
  validateSearch: validateCnmcInfra5gSearch,
  component: lazyRouteComponent(
    () => import('./views/CnmcInfra5gView'),
    'CnmcInfra5gView',
  ),
});

const cnmcProvinciasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/cnmc/datos-provinciales',
  validateSearch: validateCnmcProvinciasSearch,
  component: lazyRouteComponent(
    () => import('./views/CnmcProvinciasView'),
    'CnmcProvinciasView',
  ),
});

const routeTree = rootRoute.addChildren([
  mapaRoute,
  novedadesRoute,
  eliminacionesRoute,
  unico5gRoute,
  redesMuyRurales5gRoute,
  unicoBackhaulRoute,
  cnmcRoute,
  cnmcInfra5gRoute,
  cnmcProvinciasRoute,
]);

export const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultPreload: 'intent',
  defaultPendingComponent: renderRoutePendingFallback,
  defaultPendingMs: 180,
  scrollRestoration: true,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
