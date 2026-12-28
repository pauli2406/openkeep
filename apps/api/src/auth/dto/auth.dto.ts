import {
  CreateApiTokenSchema,
  DisableTwoFactorSchema,
  EnableTwoFactorSchema,
  LoginSchema,
  RefreshSchema,
  SetupOwnerSchema,
  TwoFactorLoginSchema,
  UpdateUserLanguagePreferencesSchema,
} from "@openkeep/types";
import { createZodDto } from "nestjs-zod";

export class SetupOwnerDto extends createZodDto(SetupOwnerSchema) {}
export class LoginDto extends createZodDto(LoginSchema) {}
export class RefreshDto extends createZodDto(RefreshSchema) {}
export class TwoFactorLoginDto extends createZodDto(TwoFactorLoginSchema) {}
export class EnableTwoFactorDto extends createZodDto(EnableTwoFactorSchema) {}
export class DisableTwoFactorDto extends createZodDto(DisableTwoFactorSchema) {}
export class CreateApiTokenDto extends createZodDto(CreateApiTokenSchema) {}
export class UpdateUserLanguagePreferencesDto extends createZodDto(
  UpdateUserLanguagePreferencesSchema,
) {}
