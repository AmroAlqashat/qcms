import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { DelegatesService } from '../delegates.service';
import { givableActionsView } from '../helpers/delegate-view';

@Catch(HttpException)
@Injectable()
export class CreateDelegateErrorFilter implements ExceptionFilter {
  constructor(private readonly delegatesService: DelegatesService) {}

  async catch(exception: HttpException, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { user?: { id: string } }>();
    const response = http.getResponse<Response>();
    const body = request.body as { targets?: unknown };
    const errors = (
      exception.getResponse() as { errors?: { targets?: string } }
    ).errors;

    if (request.get('HX-Request') === 'true')
      response.set({
        'X-QCMS-Fragment': 'true',
        'HX-Retarget': '#modal-root',
        'HX-Reswap': 'innerHTML',
      });
    response.status(exception.getStatus()).render('delegates/create-dialog', {
      actions: request.user
        ? givableActionsView(
            await this.delegatesService.getGivableActions(request.user.id),
            [body?.targets].flat().map(String),
          )
        : [],
      error: errors?.targets ?? exception.message,
      activeNav: 'delegates',
      sectionTitle: 'المساعدون',
    });
  }
}
