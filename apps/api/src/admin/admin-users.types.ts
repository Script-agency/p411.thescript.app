import type { User } from '../database/schema';

export const ADMIN_USER_ROLES = ['user', 'admin'] as const;
export type AdminUserRole = (typeof ADMIN_USER_ROLES)[number];

export const ADMIN_USER_STATUSES = ['active', 'blocked'] as const;
export type AdminUserStatus = (typeof ADMIN_USER_STATUSES)[number];

export type AdminUserResponse = Omit<User, 'passwordHash'>;

export interface AdminUserListResponse {
  items: AdminUserResponse[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}
