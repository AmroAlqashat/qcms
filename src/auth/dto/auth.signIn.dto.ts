import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class SignInDto {
  // Staff email or delegate username.
  @IsNotEmpty()
  @MaxLength(254)
  @IsString()
  identifier: string;

  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(254)
  @IsString()
  password: string;
}
