import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  currentPassword!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(200)
  @Matches(/^(?=.*\p{L})(?=.*\d).+$/u, {
    message: 'Password must contain at least one letter and one digit',
  })
  newPassword!: string;
}
