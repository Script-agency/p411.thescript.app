import type { Request } from 'express';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { users, type DatabaseSchema, type User } from '../database/schema';

export type Database = NodePgDatabase<DatabaseSchema>;
export type PublicUser = Omit<User, 'passwordHash'>;

export const publicUserColumns = {
  id: users.id,
  email: users.email,
  displayName: users.displayName,
  avatarUrl: users.avatarUrl,
  jobTitle: users.jobTitle,
  stack: users.stack,
  theme: users.theme,
  globalRole: users.globalRole,
  status: users.status,
  emailVerifiedAt: users.emailVerifiedAt,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

export interface AuthContext {
  user: PublicUser;
  sessionId: string;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
}

export interface AccessTokenPayload {
  sub: string;
  sid: string;
}

export interface AuthResponse {
  accessToken: string;
  user: PublicUser;
}

export interface SessionResult {
  response: AuthResponse;
  refreshToken: string;
  refreshExpiresAt: Date;
}
