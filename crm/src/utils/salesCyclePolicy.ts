export interface RoleGatedAction {
  id: string;
  requires: string[];
}

export function normalizeSalesCycleRoles(userRoles: string[] = []): Set<string> {
  const normalized = new Set<string>();
  for (const role of userRoles) {
    if (role === 'super_admin' || role.includes('admin')) normalized.add('admin');
    if (role.includes('sales') || role === 'seller') normalized.add('sales');
    if (role.includes('finance') || role.includes('account')) normalized.add('finance');
    if (role === 'customer') normalized.add('customer');
  }
  return normalized;
}

export function getAvailableActionIds<T extends RoleGatedAction>(
  actions: T[],
  userRoles: string[] = [],
): string[] {
  const roles = normalizeSalesCycleRoles(userRoles);
  return actions
    .filter((action) => action.requires.some((requiredRole) => roles.has(requiredRole)))
    .map((action) => action.id);
}
