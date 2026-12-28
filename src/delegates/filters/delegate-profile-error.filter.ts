import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { renderAuthError } from '../../auth/filters/auth-form-error';

@Catch(HttpException)
export class DelegateProfileErrorFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost): void {
    renderAuthError(exception, host, 'delegates/complete-profile-page', [
      'name',
      'phone',
    ]);
  }
}
