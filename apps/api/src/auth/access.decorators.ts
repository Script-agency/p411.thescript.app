import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'authority:isPublic';
export const IS_OPTIONAL_AUTH_KEY = 'authority:isOptionalAuth';
export const ROLES_KEY = 'authority:roles';

export type RequiredRole = 'user' | 'admin';

export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

export const OptionalAuth = (): MethodDecorator & ClassDecorator =>
  SetMetadata(IS_OPTIONAL_AUTH_KEY, true);

export const Roles = (...roles: RequiredRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
