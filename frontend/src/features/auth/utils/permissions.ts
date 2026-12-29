import type { IUser, Permission } from '../types/auth.types.ts';

export const can = (user: IUser | null | undefined, permission: Permission): boolean =>
  !!user?.permissions?.includes(permission);

export const homePathFor = (user: IUser): string => {
  if (can(user, 'agents.view') && can(user, 'alerts.view')) return '/dashboard';
  return can(user, 'users.manage') ? '/users' : '/profile';
};
