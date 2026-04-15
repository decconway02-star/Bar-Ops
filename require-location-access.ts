import { db } from '@barops/db';
import { locationMemberships } from '@barops/db/schema/locations';
import { and, eq } from '@barops/db';
import { ForbiddenError } from './errors';

export type LocationRole = 'owner' | 'manager' | 'bartender' | 'auditor';

export interface LocationAccess {
  userId: string;
  locationId: string;
  role: LocationRole;
}

export async function requireLocationAccess(params: {
  userId: string;
  locationId: string;
  allowedRoles?: LocationRole[];
}): Promise<LocationAccess> {
  const membership = await db.query.locationMemberships.findFirst({
    where: and(
      eq(locationMemberships.userId, params.userId),
      eq(locationMemberships.locationId, params.locationId),
    ),
  });

  if (!membership) {
    throw new ForbiddenError(`user has no access to location ${params.locationId}`);
  }

  if (params.allowedRoles && params.allowedRoles.length > 0) {
    if (!params.allowedRoles.includes(membership.role as LocationRole)) {
      throw new ForbiddenError(
        `role ${membership.role} not permitted for this action`,
      );
    }
  }

  return {
    userId: params.userId,
    locationId: params.locationId,
    role: membership.role as LocationRole,
  };
}
