import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";

import { AuthService } from "./auth.service";

interface AuthenticatableRequest {
  headers: Record<string, string | string[] | undefined>;
  user?: unknown;
}

@Injectable()
export class AccessAuthGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    await this.authenticate(context.switchToHttp().getRequest<AuthenticatableRequest>());
    return true;
  }

  async authenticate(request: AuthenticatableRequest): Promise<void> {
    const authorization = request.headers.authorization;
    const bearer = Array.isArray(authorization) ? authorization[0] : authorization;
    const token = bearer?.startsWith("Bearer ") ? bearer.slice(7) : undefined;

    if (!token) {
      throw new UnauthorizedException("Missing bearer token");
    }

    try {
      request.user = await this.authService.authenticateAccessToken(token);
    } catch {
      request.user = await this.authService.authenticateApiToken(token);
    }
  }
}
