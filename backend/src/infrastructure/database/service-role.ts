import type { DataSource } from 'typeorm';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';

// The database roles SIEMple's side services connect as. Each is created NOLOGIN by a migration.
export type ServiceRole = 'siemple_enroll' | 'siemple_ingest';

// URL-safe, as it goes into a connection URL.
export const SERVICE_ROLE_PASSWORD_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;

// Runs after the migrations, as the owner. The password comes from .env, so it is never written
// into a migration, and changing it there takes effect on the next start. Without one the role
// is set back to NOLOGIN, so a removed password really locks the service out.
export const syncServiceRolePassword = async (
  db: DataSource,
  role: ServiceRole,
  envName: string,
  password: string | undefined,
  logger: ILogger,
  service: string,
): Promise<void> => {
  if (!password) {
    await db.query(`ALTER ROLE ${role} NOLOGIN`);
    logger.info(`${envName} is not set: the ${service} cannot connect`);
    return;
  }
  if (!SERVICE_ROLE_PASSWORD_PATTERN.test(password)) {
    throw new Error(`${envName} must be 24-128 letters, digits, - or _`);
  }
  // ALTER ROLE takes no bind parameters, so Postgres quotes the literal itself (%L).
  const [row] = await db.query<{ sql: string }[]>(
    `SELECT format('ALTER ROLE ${role} LOGIN PASSWORD %L', $1::text) AS sql`,
    [password],
  );
  if (!row) throw new Error('Could not build the ALTER ROLE statement');
  await db.query(row.sql);
};
