import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { ScopeType } from '../../prisma/generated/client';
import {
  Permission,
  type PermissionAccess,
} from '../decorators/permissions-access.decorator';
import { AuthorizationService } from '../authorization.service';
import {
  ROUTE_ACCESS,
  type RouteAccess,
} from '../../auth/decorators/route-access.decorator';

type AuthenticatedRequest = Request & {
  user?: { id: string; isSuperAdmin: boolean };
  actorEndpointPermissionScope?: ScopeType;
};

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authorization: AuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermission =
      this.reflector.getAllAndOverride<PermissionAccess>(Permission, [
        context.getHandler(),
        context.getClass(),
      ]);

    const access = this.reflector.getAllAndOverride<RouteAccess>(ROUTE_ACCESS, [
      context.getHandler(),
      context.getClass(),
    ]);
    // Public and onboarding routes do not establish request.user.
    if (
      (access?.kind === 'public' ||
        access?.kind === 'onboarding' ||
        access?.kind === 'delegate-onboarding') &&
      !requiredPermission
    ) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    const staffId = request.user?.id;
    if (!staffId) throw new UnauthorizedException('يرجى تسجيل الدخول أولًا');

    if (access?.kind === 'authenticated' && !requiredPermission) return true;

    if (!requiredPermission) {
      throw new ForbiddenException('ليس لديك صلاحية للوصول إلى هذه الصفحة');
    }

    const delegateId = request.session.delegateId;
    if (delegateId) {
      request.actorEndpointPermissionScope =
        await this.authorization.getDelegateAllowedScope(
          delegateId,
          requiredPermission,
        );
      return true;
    }

    // In here we answer two questions. 1. Can the user enter? 2. If yes in what scope? and return the scope.
    request.actorEndpointPermissionScope =
      await this.authorization.getAllowedScope(staffId, requiredPermission);
    return true;
  }
}
