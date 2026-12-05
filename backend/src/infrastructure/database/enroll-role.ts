import type { DataSource } from 'typeorm';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import { SERVICE_ROLE_PASSWORD_PATTERN, syncServiceRolePassword } from './service-role.ts';

// The database role the enrollment service connects as. Created by CreateEnrollmentLinks.
export const ENROLL_ROLE = 'siemple_enroll';

export const ENROLL_DB_PASSWORD_PATTERN = SERVICE_ROLE_PASSWORD_PATTERN;

// Sets the role's password from ENROLL_DB_PASSWORD after migrations (see service-role.ts).
export const syncEnrollRolePassword = (
  db: DataSource,
  password: string | undefined,
  logger: ILogger,
): Promise<void> =>
  syncServiceRolePassword(
    db,
    ENROLL_ROLE,
    'ENROLL_DB_PASSWORD',
    password,
    logger,
    'enrollment service',
  );
