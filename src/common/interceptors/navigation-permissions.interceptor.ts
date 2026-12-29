import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthorizationService } from '../../authorization/authorization.service';

@Injectable()
export class NavigationPermissionsInterceptor implements NestInterceptor {
  constructor(private readonly authorizationSerivce: AuthorizationService) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    // This interceptor run just before controllers and after guards.
    // Auth guard will validate user session and add req.user to teh request,
    // if valid there is req.user if not guard will reject it.
    // The optional user is for public or onboarding routes.
    // Here we are getting the request and expecting a request with type Request + user?.
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: { id: string; isSuperAdmin: boolean } }>();

    // If there is no user then its an endpoint the auth guard didnt validate user into request
    if (!request.user) {
      return next.handle();
    }

    const response = context.switchToHttp().getResponse<Response>();

    // Adding these flages in locals so UI can use them.
    // The purpos of this interceptor to not add these flags in controller return for each controller in the system.
    // And why this interceptor runs before controller and not after because some controller in the system do res.render directly.
    const permissionKeys = await this.authorizationSerivce.getPermissionKeys(
      request.user.id,
    );
    response.locals.navigationPermissions = {
      canViewStaff: permissionKeys.has('staff_members:read:CENTER_WIDE'),
      canViewStaffInvitations: permissionKeys.has(
        'staff_invitations:read:CENTER_WIDE',
      ),
      canViewRoles: permissionKeys.has('roles:read:CENTER_WIDE'),
      canViewSettings: permissionKeys.has('settings:read:CENTER_WIDE'),
      canViewForms: permissionKeys.has('forms:read:CENTER_WIDE'),
      canViewTerms: permissionKeys.has('terms:read:CENTER_WIDE'),
      canViewMyHalaqas: permissionKeys.has('halaqas:read:ASSIGNED_CLASS'),
      canViewStudents:
        permissionKeys.has('students:read:CENTER_WIDE') ||
        permissionKeys.has('students:read:ASSIGNED_CLASS'),
      canViewRegistrations: permissionKeys.has(
        'term_registrations:read:CENTER_WIDE',
      ),
      canPlaceStudents:
        permissionKeys.has('enrollments:create:CENTER_WIDE') ||
        permissionKeys.has('enrollments:create:ASSIGNED_CLASS'),
      canViewActivities:
        permissionKeys.has('activities:read:CENTER_WIDE') ||
        permissionKeys.has('activities:read:ASSIGNED_CLASS'),
      canViewDelegates:
        permissionKeys.has('access_delegations:read:CENTER_WIDE') ||
        permissionKeys.has('access_delegations:read:ASSIGNED_CLASS'),
      canViewArchive: permissionKeys.has('archive:read:CENTER_WIDE'),
    };

    return next.handle();
  }
}
