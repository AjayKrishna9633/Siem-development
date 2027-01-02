import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../domain/enums/AppErrorCode.ts';
import { DomainError } from '../../domain/errors/DomainError.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';

const statusByCode: Record<AppErrorCode, number> = {
  [AppErrorCode.SETUP_REQUIRED]: HttpStatusCode.FORBIDDEN,
  [AppErrorCode.SETUP_ALREADY_COMPLETED]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.INVALID_SETUP_TOKEN]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.INVALID_CREDENTIALS]: HttpStatusCode.UNAUTHORIZED,
  [AppErrorCode.ACCOUNT_INACTIVE]: HttpStatusCode.FORBIDDEN,
  [AppErrorCode.UNAUTHORIZED]: HttpStatusCode.UNAUTHORIZED,
  [AppErrorCode.TOKEN_EXPIRED]: HttpStatusCode.UNAUTHORIZED,
  [AppErrorCode.INVALID_TOKEN]: HttpStatusCode.UNAUTHORIZED,
  [AppErrorCode.USER_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.INVALID_RESET_LINK]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.RESET_NEEDS_ACTIVE_USER]: HttpStatusCode.CONFLICT,
  [AppErrorCode.FORBIDDEN]: HttpStatusCode.FORBIDDEN,
  [AppErrorCode.USER_ALREADY_EXISTS]: HttpStatusCode.CONFLICT,
  [AppErrorCode.VALIDATION_ERROR]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.INVALID_REFRESH_TOKEN]: HttpStatusCode.UNAUTHORIZED,
  [AppErrorCode.SESSION_REVOKED]: HttpStatusCode.UNAUTHORIZED,
  [AppErrorCode.INVALID_INVITE]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.INVITE_NOT_PENDING]: HttpStatusCode.CONFLICT,
  [AppErrorCode.INVALID_VERIFICATION_CODE]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.INVALID_CURRENT_PASSWORD]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.SAME_PASSWORD]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.SAME_EMAIL]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.EMAIL_TAKEN]: HttpStatusCode.CONFLICT,
  [AppErrorCode.LAST_ADMIN]: HttpStatusCode.CONFLICT,
  [AppErrorCode.EMAIL_NOT_DELIVERED]: HttpStatusCode.SERVICE_UNAVAILABLE,
  [AppErrorCode.CANNOT_CHANGE_OWN_ACCESS]: HttpStatusCode.FORBIDDEN,
  [AppErrorCode.AUDIT_LOG_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.AGENT_ENROLLMENT_NOT_CONFIGURED]: HttpStatusCode.CONFLICT,
  [AppErrorCode.AGENT_GROUP_NOT_FOUND]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.AGENT_GROUP_CONFIG_REJECTED]: HttpStatusCode.SERVICE_UNAVAILABLE,
  [AppErrorCode.AGENT_NAME_TAKEN]: HttpStatusCode.CONFLICT,
  [AppErrorCode.AGENT_MANAGER_UNAVAILABLE]: HttpStatusCode.SERVICE_UNAVAILABLE,
  [AppErrorCode.AGENT_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.SCA_POLICY_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.AGENT_NOT_ACTIVE]: HttpStatusCode.CONFLICT,
  [AppErrorCode.AGENT_IS_MANAGER]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.EVENT_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.FIM_CHANGE_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.ENROLLMENT_LINK_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.ENROLLMENT_LINK_NOT_PENDING]: HttpStatusCode.CONFLICT,
  [AppErrorCode.ENCRYPTION_KEY_NOT_CONFIGURED]: HttpStatusCode.CONFLICT,
  [AppErrorCode.STORED_SECRET_UNREADABLE]: HttpStatusCode.CONFLICT,
  [AppErrorCode.EMAIL_MANAGED_BY_ENV]: HttpStatusCode.CONFLICT,
  [AppErrorCode.EMAIL_NOT_CONFIGURED]: HttpStatusCode.CONFLICT,
  [AppErrorCode.FIM_SETTINGS_CHANGED_ELSEWHERE]: HttpStatusCode.CONFLICT,
  [AppErrorCode.ALERT_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.ALERT_CHANGED_ELSEWHERE]: HttpStatusCode.CONFLICT,
  [AppErrorCode.ALERT_TRANSITION_NOT_ALLOWED]: HttpStatusCode.CONFLICT,
  [AppErrorCode.ALERT_NOT_OPEN]: HttpStatusCode.CONFLICT,
  [AppErrorCode.ALERT_ALREADY_ESCALATED]: HttpStatusCode.CONFLICT,
  [AppErrorCode.ALERT_ASSIGNEE_INVALID]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.ALERT_NOTE_LIMIT]: HttpStatusCode.CONFLICT,
  [AppErrorCode.ALERT_SETTINGS_CHANGED_ELSEWHERE]: HttpStatusCode.CONFLICT,
  [AppErrorCode.ALERT_CHANNEL_NOT_CONFIGURED]: HttpStatusCode.CONFLICT,
  [AppErrorCode.TELEGRAM_TOKEN_REJECTED]: HttpStatusCode.BAD_REQUEST,
  [AppErrorCode.ALERT_CHANNEL_FAILING]: HttpStatusCode.CONFLICT,
  [AppErrorCode.RULE_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.RULE_CHANGED_ELSEWHERE]: HttpStatusCode.CONFLICT,
  [AppErrorCode.RULE_NAME_TAKEN]: HttpStatusCode.CONFLICT,
  [AppErrorCode.RULE_BUILTIN_LOCKED]: HttpStatusCode.CONFLICT,
  [AppErrorCode.RULE_FIELDS_FIXED]: HttpStatusCode.CONFLICT,
  [AppErrorCode.RULE_ARCHIVED]: HttpStatusCode.CONFLICT,
  [AppErrorCode.RULE_LIMIT]: HttpStatusCode.CONFLICT,
  [AppErrorCode.SAVED_HUNT_NOT_FOUND]: HttpStatusCode.NOT_FOUND,
  [AppErrorCode.SAVED_HUNT_NAME_TAKEN]: HttpStatusCode.CONFLICT,
  [AppErrorCode.SAVED_HUNT_LIMIT]: HttpStatusCode.CONFLICT,
  // Not a 5xx: the server is fine, and the monitoring counts those as its errors.
  [AppErrorCode.RULE_PREVIEW_TIMEOUT]: HttpStatusCode.UNPROCESSABLE_ENTITY,
  [AppErrorCode.HUNT_TIMEOUT]: HttpStatusCode.UNPROCESSABLE_ENTITY,
  [AppErrorCode.MALWARE_TIMEOUT]: HttpStatusCode.UNPROCESSABLE_ENTITY,
};

const PG_INVALID_TEXT_REPRESENTATION = '22P02';
const PG_UNIQUE_VIOLATION = '23505';

const isPostgresError = (err: unknown, code: string): boolean =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === code;

const duplicateMessage = (err: unknown): string => {
  const detail =
    typeof err === 'object' && err !== null && 'detail' in err && typeof err.detail === 'string'
      ? err.detail
      : '';
  const column = /^Key \((\w+)\)/.exec(detail)?.[1];
  if (column === 'email') return ErrorMessage.USER_ALREADY_EXISTS;
  return ErrorMessage.DUPLICATE_VALUE;
};

const bodyParserErrorType = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && 'type' in err && typeof err.type === 'string'
    ? err.type
    : undefined;

export const notFoundHandler: RequestHandler = (_req, res): void => {
  res
    .status(HttpStatusCode.NOT_FOUND)
    .json(new ApiResponse(HttpStatusCode.NOT_FOUND, null, ErrorMessage.ROUTE_NOT_FOUND));
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next): void => {
  const parserError = bodyParserErrorType(err);
  if (parserError === 'entity.parse.failed') {
    res
      .status(HttpStatusCode.BAD_REQUEST)
      .json(new ApiResponse(HttpStatusCode.BAD_REQUEST, null, ErrorMessage.INVALID_JSON));
    return;
  }
  if (parserError === 'entity.too.large') {
    res
      .status(HttpStatusCode.PAYLOAD_TOO_LARGE)
      .json(
        new ApiResponse(HttpStatusCode.PAYLOAD_TOO_LARGE, null, ErrorMessage.PAYLOAD_TOO_LARGE),
      );
    return;
  }

  if (err instanceof ZodError) {
    const errorMessages = err.issues.map((e) => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    res
      .status(HttpStatusCode.BAD_REQUEST)
      .json(
        new ApiResponse(HttpStatusCode.BAD_REQUEST, errorMessages, ErrorMessage.VALIDATION_ERROR),
      );
    return;
  }

  if (err instanceof AppError) {
    const statusCode = statusByCode[err.code] || HttpStatusCode.BAD_REQUEST;
    res.status(statusCode).json(new ApiResponse(statusCode, null, err.message, err.code));
    return;
  }

  if (err instanceof DomainError) {
    res
      .status(HttpStatusCode.UNPROCESSABLE_ENTITY)
      .json(new ApiResponse(HttpStatusCode.UNPROCESSABLE_ENTITY, null, err.message));
    return;
  }

  if (isPostgresError(err, PG_INVALID_TEXT_REPRESENTATION)) {
    res
      .status(HttpStatusCode.BAD_REQUEST)
      .json(new ApiResponse(HttpStatusCode.BAD_REQUEST, null, ErrorMessage.INVALID_ID));
    return;
  }

  if (isPostgresError(err, PG_UNIQUE_VIOLATION)) {
    res
      .status(HttpStatusCode.CONFLICT)
      .json(new ApiResponse(HttpStatusCode.CONFLICT, null, duplicateMessage(err)));
    return;
  }

  req.log.error({ err }, 'Unhandled exception');
  res
    .status(HttpStatusCode.INTERNAL_SERVER_ERROR)
    .json(
      new ApiResponse(
        HttpStatusCode.INTERNAL_SERVER_ERROR,
        null,
        ErrorMessage.INTERNAL_SERVER_ERROR,
      ),
    );
};
