import { applyDecorators, SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'authority:isPublic';
export const IS_OPTIONAL_AUTH_KEY = 'authority:isOptionalAuth';
export const OPTIONAL_AUTH_IGNORE_INVALID_KEY = 'authority:isOptionalAuthIgnoreInvalid';
export const ROLES_KEY = 'authority:roles';

export type RequiredRole = 'user' | 'admin';

export interface OptionalAuthOptions {
  /** Treat an expired/invalid token or revoked session as an anonymous request. */
  ignoreInvalidToken?: boolean;
}

export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

export const OptionalAuth = (options: OptionalAuthOptions = {}): MethodDecorator & ClassDecorator =>
  applyDecorators(
    SetMetadata(IS_OPTIONAL_AUTH_KEY, true),
    ...(options.ignoreInvalidToken ? [SetMetadata(OPTIONAL_AUTH_IGNORE_INVALID_KEY, true)] : []),
  );

export const Roles = (...roles: RequiredRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
