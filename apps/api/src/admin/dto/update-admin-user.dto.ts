import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';

import {
  ADMIN_USER_ROLES,
  ADMIN_USER_STATUSES,
  type AdminUserRole,
  type AdminUserStatus,
} from '../admin-users.types';

function toBoolean(value: unknown): unknown {
  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return value;
}

export class UpdateAdminUserDto {
  @IsOptional()
  @IsIn(ADMIN_USER_STATUSES)
  status?: AdminUserStatus;

  @IsOptional()
  @IsIn(ADMIN_USER_ROLES)
  globalRole?: AdminUserRole;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => toBoolean(value))
  @IsBoolean()
  revokeSessions?: boolean;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => toBoolean(value))
  @IsBoolean()
  initiatePasswordReset?: boolean;
}
