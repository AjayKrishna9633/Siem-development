import { injectable, inject } from 'inversify';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import TYPES from '../../domain/constants/types.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type {
  ITokenPayload,
  ITokenService,
} from '../../application/interfaces/services/token.service.interface.ts';
import type {
  IRefreshTokenRecord,
  ISessionService,
  ISessionTokens,
} from '../../application/interfaces/services/session.service.interface.ts';
import { AppError } from '../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';
import { REFRESH_TTL_SECONDS } from '../../domain/constants/security.ts';

const REUSE_GRACE_MS = 10_000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@injectable()
export class RefreshSessionService implements ISessionService {
  constructor(
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.TokenService) private readonly _tokenService: ITokenService,
  ) {}

  // Without a familyId this starts a new session; with one it rotates that session's token.
  async issue(payload: ITokenPayload, familyId?: string): Promise<ISessionTokens> {
    const family = familyId ?? randomUUID();
    const familyKey = `refresh-family:${family}` as const;
    const familyValue = { userId: payload.userId };

    if (familyId === undefined) {
      await this._cache.set(familyKey, familyValue, REFRESH_TTL_SECONDS);
    } else if (!(await this._cache.setIfPresent(familyKey, familyValue, REFRESH_TTL_SECONDS))) {
      // Signed out or revoked since consume(): rotation must not bring the session back.
      throw new AppError(AppErrorCode.SESSION_REVOKED, ErrorMessage.SESSION_REVOKED);
    }

    const refreshToken = randomBytes(32).toString('hex');
    const record: IRefreshTokenRecord = {
      userId: payload.userId,
      familyId: family,
      tokenVersion: payload.tokenVersion,
    };
    await this._cache.set(`refresh:${hashToken(refreshToken)}`, record, REFRESH_TTL_SECONDS);

    return { accessToken: this._tokenService.generateAccessToken(payload), refreshToken };
  }

  async consume(refreshToken: string): Promise<IRefreshTokenRecord> {
    const key = `refresh:${hashToken(refreshToken)}` as const;
    const record = await this._cache.get<IRefreshTokenRecord>(key);

    if (!record) {
      throw new AppError(AppErrorCode.INVALID_REFRESH_TOKEN, ErrorMessage.INVALID_REFRESH_TOKEN);
    }

    const family = await this._cache.get<{ userId: string }>(`refresh-family:${record.familyId}`);
    if (!family) {
      throw new AppError(AppErrorCode.SESSION_REVOKED, ErrorMessage.SESSION_REVOKED);
    }

    const usedKey = `refresh-used:${hashToken(refreshToken)}` as const;
    const claimed = await this._cache.setIfAbsent(usedKey, Date.now(), REFRESH_TTL_SECONDS);
    if (!claimed) {
      const usedAt = await this._cache.get<number>(usedKey);
      if (usedAt !== null && Date.now() - usedAt > REUSE_GRACE_MS) {
        await this.revokeFamily(record.familyId);
        throw new AppError(AppErrorCode.SESSION_REVOKED, ErrorMessage.SESSION_REVOKED);
      }
      throw new AppError(AppErrorCode.INVALID_REFRESH_TOKEN, ErrorMessage.INVALID_REFRESH_TOKEN);
    }

    return { userId: record.userId, familyId: record.familyId, tokenVersion: record.tokenVersion };
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this._cache.delete(`refresh-family:${familyId}`);
  }

  async revoke(refreshToken: string): Promise<string | null> {
    const record = await this._cache.get<IRefreshTokenRecord>(`refresh:${hashToken(refreshToken)}`);
    if (!record) return null;
    await this.revokeFamily(record.familyId);
    return record.userId;
  }
}
