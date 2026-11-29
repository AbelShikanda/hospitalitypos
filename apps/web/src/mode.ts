export type AppMode = 'edge' | 'hosted';

export function resolveAppMode(
  buildMode: string | undefined,
  healthMode?: string,
): AppMode {
  if (healthMode === 'edge' || healthMode === 'hosted') return healthMode;
  return buildMode === 'hosted' ? 'hosted' : 'edge';
}

const HOSTED_NAV = new Set(['Tables', 'Orders', 'Bill', 'Menu']);

export function navVisibleInMode(item: string, mode: AppMode): boolean {
  if (mode === 'hosted') return HOSTED_NAV.has(item);
  return true;
}
