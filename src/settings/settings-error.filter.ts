import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ScopeType } from '../prisma/generated/client';
import { wantsHtml } from '../common/wants-html';
import { SettingsService } from './settings.service';
import { AuthorizationService } from '../authorization/authorization.service';
import { registrationUrl } from '../common/registration-url';

type ActorEndpointPermissionScopedRequest = Request & {
  actorEndpointPermissionScope?: ScopeType;
  user?: { id: string };
};

@Catch(UnprocessableEntityException)
export class SettingsErrorFilter implements ExceptionFilter {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async catch(exception: UnprocessableEntityException, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<ActorEndpointPermissionScopedRequest>();
    const response = http.getResponse<Response>();
    if (!wantsHtml(request)) {
      response.status(422).json(exception.getResponse());
      return;
    }

    const actorEndpointPermissionScope = request.actorEndpointPermissionScope;
    if (!actorEndpointPermissionScope) {
      throw new ForbiddenException(
        'تعذر تحديد نطاق صلاحية المستخدم لهذا الطلب',
      );
    }

    if (!request.user?.id) {
      throw new ForbiddenException('تعذر تحديد المستخدم لهذا الطلب');
    }

    const stored = await this.settingsService.getSettings(
      actorEndpointPermissionScope,
    );
    const initialSettings = JSON.stringify(
      Object.fromEntries(
        Object.entries(stored).map(([key, setting]) => [key, setting.value]),
      ),
    );
    const settings: Record<string, { value: unknown }> = { ...stored };
    const body = request.body as Record<string, unknown>;
    for (const key of [
      'centerName',
      'currency',
      'registrationOpen',
      'sessionInactivityTimeoutMinutes',
      'delegateAccessExpiryHours',
    ]) {
      const raw = body[key];
      const value: unknown = Array.isArray(raw) ? raw.at(-1) : raw;
      settings[key] = {
        value: ['string', 'number', 'boolean'].includes(typeof value)
          ? value
          : '',
      };
    }
    const details = exception.getResponse();
    const errors =
      typeof details === 'object'
        ? (details as { errors?: Record<string, string> }).errors
        : undefined;
    const isHtmx = request.get('HX-Request') === 'true';
    if (isHtmx) {
      response.setHeader('X-QCMS-Fragment', 'true');
      response.setHeader('HX-Retarget', '#settings-page');
      response.setHeader('HX-Reswap', 'outerHTML');
    }
    response.status(422).render('settings/settings-page', {
      registration: await this.settingsService.getRegistrationStatus(),
      registrationUrl: registrationUrl(request),
      layout: isHtmx ? false : 'main',
      isHtmx,
      activeNav: 'settings',
      sectionTitle: 'إعدادات المركز',
      settings,
      initialSettings,
      permissions: {
        canSaveSettings: await this.authorizationService.hasPermission(
          request.user.id,
          'settings',
          'update',
          ScopeType.CENTER_WIDE,
        ),
      },
      errors,
      error: 'لم تُحفظ التغييرات. راجع الحقول الموضّحة أدناه.',
    });
  }
}
