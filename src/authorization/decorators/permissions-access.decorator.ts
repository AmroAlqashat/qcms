import type {
  permission_actions,
  permission_resources,
} from '../../prisma/generated/client';
import { Reflector } from '@nestjs/core';

export type PermissionAccess = {
  permission_action: permission_actions['eng_name'];
  permission_resource: permission_resources['eng_name'];
};

export const Permission = Reflector.createDecorator<PermissionAccess>();
