import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaffStatus } from '../../prisma/generated/client';
import type { Request, Response } from 'express';
import { wantsHtml } from '../../common/wants-html';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ROUTE_ACCESS,
  RouteAccess,
} from '../decorators/route-access.decorator';
import { destroySession } from '../helpers/sessions.helpers';

type AuthenticatedRequest = Request & {
  user?: { id: string; isSuperAdmin: boolean };
};

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    delete request.user;
    const access = this.reflector.getAllAndOverride<RouteAccess>(ROUTE_ACCESS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (access?.kind === 'public') return true;

    if (access?.kind === 'onboarding') {
      const onboarding = request.session?.onboardingStep;
      if (
        !onboarding ||
        onboarding.step !== access.stage ||
        typeof onboarding.staffId !== 'string' ||
        !onboarding.staffId ||
        !Number.isFinite(onboarding.startedAt) ||
        onboarding.startedAt > Date.now() ||
        Date.now() - onboarding.startedAt >= 30 * 60 * 1000
      )
        return this.deny(request, response);

      const staff = await this.loadStaff(onboarding.staffId);
      if (
        !staff ||
        staff.isDeleted ||
        staff.status !==
          (onboarding.passwordOnly
            ? StaffStatus.ACTIVE
            : StaffStatus.PENDING) ||
        !staff.mustChangePassword ||
        onboarding.sessionVersion !== staff.sessionVersion
      ) {
        await destroySession(request);
        return this.deny(request, response);
      }
      // Onboarding authorizes only this step; it does not establish request.user.
      return true;
    }

    if (access?.kind === 'delegate-onboarding') {
      const delegateId = request.session?.delegateId;
      if (typeof delegateId !== 'string' || !delegateId)
        return this.deny(request, response);

      const delegate = await this.prisma.delegates.findUnique({
        where: { id: delegateId, accessExpiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (!delegate) {
        await destroySession(request);
        return this.deny(request, response, '/auth/access-ended');
      }
      return true;
    }

    const delegateId = request.session?.delegateId;
    if (delegateId) {
      const delegate = await this.loadDelegate(delegateId);
      if (!delegate || delegate.accessExpiresAt <= new Date()) {
        await destroySession(request);
        return this.deny(request, response, '/auth/access-ended');
      }

      if (!delegate.name || !delegate.phone) {
        return this.deny(request, response, '/delegates/complete-profile');
      }

      request.user = { id: delegate.id, isSuperAdmin: false };

      const nameParts =
        delegate.name?.trim().split(/\s+/).filter(Boolean) ?? [];

      response.locals.currentUser = {
        id: delegate.id,
        isDelegate: true,
        fullName: delegate.name?.trim() || 'حسابي',
        phone: delegate.phone,
        initials:
          nameParts
            .slice(0, 2)
            .map((part) => Array.from(part)[0])
            .join(' ') || 'ح',
      };
      return true;
    }

    const staffId = request.session?.staffId;
    if (typeof staffId !== 'string' || !staffId)
      return this.deny(request, response);

    const staff = await this.loadStaff(staffId);
    if (
      !staff ||
      staff.isDeleted ||
      staff.status !== StaffStatus.ACTIVE ||
      staff.mustChangePassword ||
      request.session.sessionVersion !== staff.sessionVersion
    ) {
      await destroySession(request);
      return this.deny(request, response);
    }
    request.user = { id: staff.id, isSuperAdmin: staff.isSuperAdmin };
    const nameParts = staff.fullName?.trim().split(/\s+/).filter(Boolean) ?? [];
    response.locals.currentUser = {
      id: staff.id,
      fullName: staff.fullName?.trim() || 'حسابي',
      initials:
        nameParts
          .slice(0, 2)
          .map((part) => Array.from(part)[0])
          .join(' ') || 'ح',
    };
    return true;
  }

  private loadStaff(id: string) {
    return this.prisma.staffMembers.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        status: true,
        mustChangePassword: true,
        isDeleted: true,
        isSuperAdmin: true,
        sessionVersion: true,
      },
    });
  }

  private loadDelegate(id: string) {
    return this.prisma.delegates.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        phone: true,
        accessExpiresAt: true,
      },
    });
  }

  private deny(
    request: Request,
    response: Response,
    location = '/auth/signIn',
  ): false {
    response.setHeader('Cache-Control', 'no-store');
    if (request.get('HX-Request') === 'true') {
      // Only an open page sends htmx requests, so its login has ended.
      if (location === '/auth/signIn') location += '?sessionEnded=1';
      response.setHeader('HX-Redirect', location);
      response.status(401).end();
      return false;
    }
    if (wantsHtml(request)) {
      response.redirect(303, location);
      return false;
    }
    throw new UnauthorizedException('يرجى تسجيل الدخول أولًا');
  }
}
