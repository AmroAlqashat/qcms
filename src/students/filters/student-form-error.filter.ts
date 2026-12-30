import { ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';

// Shows the error inside the open form, so what was typed stays.
@Catch()
export class StudentFormErrorFilter extends HttpExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const request = host.switchToHttp().getRequest<Request>();
    if (
      request.get('HX-Request') !== 'true' ||
      !(exception instanceof HttpException) ||
      exception.getStatus() >= 500
    ) {
      super.catch(exception, host);
      return;
    }
    const details = exception.getResponse();
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(exception.getStatus())
      .set({ 'Cache-Control': 'no-store', 'X-QCMS-Fragment': 'true' })
      .render('partials/ui/form-error', {
        layout: false,
        error: this.getMessage(details),
        linkGuardianId:
          typeof details === 'object'
            ? (details as { linkGuardianId?: string }).linkGuardianId
            : undefined,
      });
  }
}
