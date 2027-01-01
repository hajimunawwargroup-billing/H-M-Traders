import type { UserRole, ViewId } from '../types/models';

export type AppRoute =
  | '/'
  | '/dashboard'
  | '/inventory'
  | '/sales'
  | '/purchases'
  | '/ledger'
  | '/reports'
  | '/tracking'
  | '/chat'
  | '/bill-photos'
  | '/order-slips'
  | '/settings';

export interface RouteGuardResult {
  route: AppRoute;
  redirect: boolean;
  openSettings: boolean;
  deniedSettings: boolean;
}

const KNOWN_ROUTE_MAP: Readonly<Record<string, AppRoute>> = {
  '/': '/',
  '/dashboard': '/dashboard',
  '/inventory': '/inventory',
  '/sales': '/sales',
  '/purchases': '/purchases',
  '/ledger': '/ledger',
  '/accounts': '/ledger',
  '/reports': '/reports',
  '/tracking': '/tracking',
  '/chat': '/chat',
  '/bill-photos': '/bill-photos',
  '/order-slips': '/order-slips',
  '/settings': '/settings',
};

/**
 * Normalizes a browser pathname into a canonical `AppRoute`.
 * Strips query/hash segments, trailing slashes (except root), collapses duplicate slashes,
 * maps `/accounts` alias to `/ledger`, and falls back unknown paths safely to `/`.
 */
export function parsePathnameToRoute(pathname: string): AppRoute {
  if (typeof pathname !== 'string') return '/';
  const withoutQuery = pathname.split(/[?#]/)[0] ?? '';
  const trimmed = withoutQuery.trim().toLowerCase();
  if (!trimmed || trimmed === '/') return '/';

  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const collapsed = withLeadingSlash.replace(/\/{2,}/g, '/');
  const normalized = collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;

  return KNOWN_ROUTE_MAP[normalized] ?? '/';
}

/**
 * Maps an internal `ViewId` tab identifier to its canonical browser route.
 */
export function viewIdToRoute(view: ViewId): AppRoute {
  switch (view) {
    case 'dashboard':
      return '/dashboard';
    case 'inventory':
      return '/inventory';
    case 'sales':
      return '/sales';
    case 'purchases':
      return '/purchases';
    case 'accounts':
      return '/ledger';
    case 'reports':
      return '/reports';
    case 'tracking':
      return '/tracking';
    case 'chat':
      return '/chat';
    case 'billPhotos':
      return '/bill-photos';
    case 'orderSlips':
      return '/order-slips';
    default:
      return '/dashboard';
  }
}

/**
 * Maps a canonical `AppRoute` to its corresponding internal `ViewId`.
 * `/` and `/settings` render over the `dashboard` view base.
 */
export function routeToViewId(route: AppRoute): ViewId {
  switch (route) {
    case '/inventory':
      return 'inventory';
    case '/sales':
      return 'sales';
    case '/purchases':
      return 'purchases';
    case '/ledger':
      return 'accounts';
    case '/reports':
      return 'reports';
    case '/tracking':
      return 'tracking';
    case '/chat':
      return 'chat';
    case '/bill-photos':
      return 'billPhotos';
    case '/order-slips':
      return 'orderSlips';
    case '/':
    case '/dashboard':
    case '/settings':
    default:
      return 'dashboard';
  }
}

/**
 * Evaluates authentication and role-based route guards for a requested route.
 */
export function resolveGuardedRoute(
  requestedRoute: AppRoute,
  isAuthenticated: boolean,
  role: UserRole | null,
): RouteGuardResult {
  // Rule 1: Unauthenticated users are strictly gated on the Landing Page.
  if (!isAuthenticated) {
    return {
      route: '/',
      redirect: requestedRoute !== '/',
      openSettings: false,
      deniedSettings: false,
    };
  }

  // Rule 2: Authenticated users visiting `/` are redirected to `/dashboard`.
  if (requestedRoute === '/') {
    return {
      route: '/dashboard',
      redirect: true,
      openSettings: false,
      deniedSettings: false,
    };
  }

  // Rule 3: Non-admin users attempting to access `/settings` are redirected to `/dashboard`.
  if (requestedRoute === '/settings' && role !== 'admin') {
    return {
      route: '/dashboard',
      redirect: true,
      openSettings: false,
      deniedSettings: true,
    };
  }

  // Rule 3b: Shop/legacy staff cannot access /order-slips even by direct URL.
  if (requestedRoute === '/order-slips' && (role === 'shop' || role === 'staff')) {
    return {
      route: '/dashboard',
      redirect: true,
      openSettings: false,
      deniedSettings: false,
    };
  }

  // Rule 4: Admin users visiting `/settings` open Company Settings.
  if (requestedRoute === '/settings' && role === 'admin') {
    return {
      route: '/settings',
      redirect: false,
      openSettings: true,
      deniedSettings: false,
    };
  }

  // Rule 5: All other authenticated routes proceed as requested.
  return {
    route: requestedRoute,
    redirect: false,
    openSettings: false,
    deniedSettings: false,
  };
}

/**
 * Updates the browser URL using the History API when running in a browser environment.
 * Avoids redundant history entries if the current pathname already matches `route`.
 */
export function navigateToRoute(route: AppRoute, replace = false): void {
  if (typeof window === 'undefined' || !window.history) return;
  if (window.location.pathname === route) return;

  if (replace) {
    window.history.replaceState(null, '', route);
  } else {
    window.history.pushState(null, '', route);
  }
}
