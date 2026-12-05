import type { DataSource } from 'typeorm';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import { syncServiceRolePassword } from './service-role.ts';

// The database role the ingest service connects as. Created by CreateSecurityEvents.
export const INGEST_ROLE = 'siemple_ingest';

// Sets the role's password from INGEST_DB_PASSWORD after migrations (see service-role.ts).
export const syncIngestRolePassword = (
  db: DataSource,
  password: string | undefined,
  logger: ILogger,
): Promise<void> =>
  syncServiceRolePassword(
    db,
    INGEST_ROLE,
    'INGEST_DB_PASSWORD',
    password,
    logger,
    'ingest service',
  );
