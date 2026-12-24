import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import {
  DelegateRequestStatus,
  type Prisma,
  type ScopeType,
} from '../../prisma/generated/client';
import { ArabicActionName } from '../decorators/arabic-action-name.decorator';
import { NEVER } from 'rxjs';

@Injectable()
export class DelegateRequestsInterceptor implements NestInterceptor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const response = context.switchToHttp().getResponse<Response>();
    const request = context.switchToHttp().getRequest<
      Request & {
        user?: { id: string; halaqaId?: string };
        actorEndpointPermissionScope?: ScopeType;
      }
    >();
    const delegateId = request.session.delegateId;

    if (
      !delegateId ||
      request.method === 'GET' ||
      !request.actorEndpointPermissionScope
    )
      return next.handle();

    const arabicActionName = this.reflector.get(
      ArabicActionName,
      context.getHandler(),
    );
    if (!arabicActionName)
      throw new ForbiddenException('هذا الإجراء غير متاح للمساعد');

    const body = { ...(request.body as Record<string, Prisma.InputJsonValue>) };
    delete body._csrf;
    await this.prisma.delegateRequests.create({
      data: {
        delegateId,
        arabicActionName,
        method: request.method,
        path: request.path,
        body: body,
        status: DelegateRequestStatus.PENDING,
      },
    });

    const location = `/halaqas/${request.user?.halaqaId}`;
    if (request.get('HX-Request') === 'true')
      response.setHeader('HX-Redirect', location).status(204).send();
    else response.redirect(303, location);

    return NEVER;
  }
}
