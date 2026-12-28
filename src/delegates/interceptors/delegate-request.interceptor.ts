import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
  UnprocessableEntityException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Request, Response } from 'express';
import { NEVER } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import type { ScopeType } from '../../prisma/generated/client';
import { findDelegateAction } from '../delegate-actions';

@Injectable()
export class DelegateRequestsInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const response = context.switchToHttp().getResponse<Response>();
    const request = context
      .switchToHttp()
      .getRequest<Request & { actorEndpointPermissionScope?: ScopeType }>();
    const delegateId = request.session?.delegateId;

    // Routes without a permission scope are logout and the profile form.
    if (
      !delegateId ||
      request.method === 'GET' ||
      !request.actorEndpointPermissionScope
    )
      return next.handle();

    const found = findDelegateAction(request.method, request.path);
    if (!found) throw new ForbiddenException('هذا الإجراء غير متاح للمساعد');
    const { action, targetId } = found;

    const isChosen = await this.prisma.delegatePermissions.findFirst({
      where: {
        delegateId,
        [action.target]: targetId,
        permission: {
          permission_resources: {
            eng_name: action.permission.permission_resource,
          },
          permission_actions: { eng_name: action.permission.permission_action },
        },
      },
      select: { id: true },
    });
    if (!isChosen)
      throw new ForbiddenException('لم يمنحك المعلم صلاحية على هذا العنصر');

    // Interceptors run before ValidationPipe, so the form is checked here.
    const dto = plainToInstance(action.dto, request.body ?? {});
    if ((await validate(dto, { whitelist: true })).length)
      throw new UnprocessableEntityException(
        'تعذر التحقق من البيانات المدخلة. أعد تحميل الصفحة وحاول مرة أخرى',
      );

    await this.prisma.delegateRequests.create({
      data: {
        delegateId,
        arabicActionName: action.arabicName,
        method: request.method,
        path: request.path,
        body: { ...dto },
      },
    });

    const location = `${action.page.replace(':id', targetId)}?requestSent=1`;
    if (request.get('HX-Request') === 'true')
      response.setHeader('HX-Redirect', location).status(204).send();
    else response.redirect(303, location);

    // The response is already sent; Nest must not send another one.
    return NEVER;
  }
}
