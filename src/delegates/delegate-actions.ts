import { ActivityAttendanceDto } from '../activities/dto/activity-roster.dto';
import type { PermissionAccess } from '../authorization/decorators/permissions-access.decorator';
import { HalaqaAttendanceDto } from '../halaqas/dto/halaqa-attendance.dto';

type DelegateAction = {
  arabicName: string;
  method: string;
  path: string;
  // Where the delegate returns after sending the request.
  page: string;
  target: 'activityId' | 'halaqaId';
  dto: new () => object;
  // The endpoint's own permission, then what the delegate needs to open the page.
  permission: PermissionAccess;
  pagePermissions: PermissionAccess[];
};

// Everything a delegate can do. Any other save is blocked.
export const delegateActions = {
  ACTIVITY_ATTENDANCE: {
    arabicName: 'تسجيل حضور النشاط',
    method: 'POST',
    path: '/activities/:id/attendance',
    page: '/activities/:id',
    target: 'activityId',
    dto: ActivityAttendanceDto,
    permission: {
      permission_resource: 'activity_participants',
      permission_action: 'update',
    },
    pagePermissions: [
      { permission_resource: 'activities', permission_action: 'read' },
    ],
  },
  HALAQA_ATTENDANCE: {
    arabicName: 'تسجيل حضور الحلقة',
    method: 'POST',
    path: '/halaqas/:id/attendance',
    page: '/halaqas/:id/attendance',
    target: 'halaqaId',
    dto: HalaqaAttendanceDto,
    permission: {
      permission_resource: 'halaqa_attendance',
      permission_action: 'create',
    },
    pagePermissions: [
      { permission_resource: 'halaqas', permission_action: 'read' },
      { permission_resource: 'halaqa_attendance', permission_action: 'read' },
    ],
  },
} satisfies Record<string, DelegateAction>;

export type DelegateActionKey = keyof typeof delegateActions;

export const delegateActionKeys = Object.keys(
  delegateActions,
) as DelegateActionKey[];

export function findDelegateAction(method: string, path: string) {
  for (const key of delegateActionKeys) {
    const action: DelegateAction = delegateActions[key];
    const [start, end] = action.path.split(':id');
    const targetId = path.slice(start.length, path.length - end.length);
    if (
      action.method === method &&
      path === start + targetId + end &&
      /^[\w-]+$/.test(targetId)
    )
      return { key, action, targetId };
  }
}
