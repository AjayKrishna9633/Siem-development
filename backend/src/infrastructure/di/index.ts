import { randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { container } from './container.ts';
import TYPES from '../../domain/constants/types.ts';

import { TypeOrmUserRepository } from '../database/repositories/user.repository.ts';
import { UserMapper } from '../database/mappers/user.mapper.ts';
import { TypeOrmAuditLogRepository } from '../database/repositories/audit-log.repository.ts';
import { TypeOrmSystemSettingsRepository } from '../database/repositories/system-settings.repository.ts';
import { SystemSettingsMapper } from '../database/mappers/system-settings.mapper.ts';
import { TypeOrmAuthTokenRepository } from '../database/repositories/auth-token.repository.ts';
import { TypeOrmEmailSettingsRepository } from '../database/repositories/email-settings.repository.ts';
import { AesGcmSecretCipher } from '../services/aes-gcm-secret-cipher.service.ts';
import { AppDataSource } from '../database/data-source.ts';

import { BcryptHashService } from '../services/bcrypt-hash.service.ts';
import { createRedisClient } from '../redis/redis.client.ts';
import { logger } from '../logging/logger.ts';
import { RedisCacheService } from '../redis/redis-cache.service.ts';
import { MailTransportProvider } from '../services/mail-transport.provider.ts';
import type { IMailTransportProvider } from '../../application/interfaces/services/mail-transport.provider.interface.ts';
import type { IEmailSettingsRepository } from '../../application/interfaces/repositories/email-settings.repository.interface.ts';
import type { ISecretCipher } from '../../application/interfaces/services/secret-cipher.service.interface.ts';
import { EmailService } from '../services/email.service.ts';
import { JwtTokenService } from '../services/jwt-token.service.ts';
import { RefreshSessionService } from '../services/refresh-session.service.ts';
import { VerificationCodeService } from '../services/verification-code.service.ts';
import { SecurityMailer } from '../services/security-mailer.service.ts';
import { ChangePasswordUseCase } from '../../application/use-cases/account/change-password.usecase.ts';
import { RequestEmailChangeUseCase } from '../../application/use-cases/account/request-email-change.usecase.ts';
import { ChangeEmailUseCase } from '../../application/use-cases/account/change-email.usecase.ts';
import { AuthTokenService } from '../services/auth-token.service.ts';
import { AuthMailer } from '../services/auth-mailer.service.ts';
import { OpaqueTokenService } from '../services/opaque-token.service.ts';
import { AuditService } from '../services/audit.service.ts';
import { AsyncRequestContext } from '../context/async-request-context.ts';
import type { IAuditService } from '../../application/interfaces/services/audit.service.interface.ts';
import type { IRequestContextProvider } from '../../application/interfaces/services/request-context.provider.interface.ts';

import { RequestPasswordResetUseCase } from '../../application/use-cases/password-reset/request-password-reset.usecase.ts';
import { GetPasswordResetUseCase } from '../../application/use-cases/password-reset/get-password-reset.usecase.ts';
import { IssueResetLinkUseCase } from '../../application/use-cases/password-reset/issue-reset-link.usecase.ts';
import { CreateRecoveryLinkUseCase } from '../../application/use-cases/password-reset/create-recovery-link.usecase.ts';
import type { ICreateRecoveryLinkUseCase } from '../../application/interfaces/use-cases/password-reset.interface.ts';
import { LoginUseCase } from '../../application/use-cases/auth/login.usecase.ts';
import { GetCurrentUserUseCase } from '../../application/use-cases/auth/get-current-user.usecase.ts';
import { ResetPasswordUseCase } from '../../application/use-cases/password-reset/reset-password.usecase.ts';
import { UpdateProfileUseCase } from '../../application/use-cases/auth/update-profile.usecase.ts';
import { ListUsersUseCase } from '../../application/use-cases/users/list-users.usecase.ts';
import { ChangeUserRoleUseCase } from '../../application/use-cases/users/change-user-role.usecase.ts';
import { SetUserStatusUseCase } from '../../application/use-cases/users/set-user-status.usecase.ts';
import { InviteUserUseCase } from '../../application/use-cases/invites/invite-user.usecase.ts';
import { ResendInviteUseCase } from '../../application/use-cases/invites/resend-invite.usecase.ts';
import { RevokeInviteUseCase } from '../../application/use-cases/invites/revoke-invite.usecase.ts';
import { ListPendingInvitesUseCase } from '../../application/use-cases/invites/list-pending-invites.usecase.ts';
import { GetInviteUseCase } from '../../application/use-cases/invites/get-invite.usecase.ts';
import { AcceptInviteUseCase } from '../../application/use-cases/invites/accept-invite.usecase.ts';
import { RefreshSessionUseCase } from '../../application/use-cases/auth/refresh-session.usecase.ts';
import { LogoutUseCase } from '../../application/use-cases/auth/logout.usecase.ts';
import { ResolveSessionUserUseCase } from '../../application/use-cases/auth/resolve-session-user.usecase.ts';
import type { IResolveSessionUserUseCase } from '../../application/interfaces/use-cases/resolve-session-user.interface.ts';
import { IssueSetupTokenUseCase } from '../../application/use-cases/setup/issue-setup-token.usecase.ts';
import { GetSetupStatusUseCase } from '../../application/use-cases/setup/get-setup-status.usecase.ts';
import { VerifySetupTokenUseCase } from '../../application/use-cases/setup/verify-setup-token.usecase.ts';
import { CompleteSetupUseCase } from '../../application/use-cases/setup/complete-setup.usecase.ts';
import type {
  IGetSetupStatusUseCase,
  IIssueSetupTokenUseCase,
} from '../../application/interfaces/use-cases/setup.interface.ts';
import { setupGuard } from '../../presentation/middlewares/setup-guard.middleware.ts';
import type { ITokenService } from '../../application/interfaces/services/token.service.interface.ts';
import { authenticate } from '../../presentation/middlewares/auth.middleware.ts';

import { SessionController } from '../../presentation/controllers/session.controller.ts';
import { PasswordResetController } from '../../presentation/controllers/password-reset.controller.ts';
import { AccountController } from '../../presentation/controllers/account.controller.ts';
import { InviteController } from '../../presentation/controllers/invite.controller.ts';
import { UsersController } from '../../presentation/controllers/users.controller.ts';
import { SetupController } from '../../presentation/controllers/setup.controller.ts';
import { AuditLogsController } from '../../presentation/controllers/audit-logs.controller.ts';
import { ListAuditLogsUseCase } from '../../application/use-cases/audit/list-audit-logs.usecase.ts';
import { GetAuditLogUseCase } from '../../application/use-cases/audit/get-audit-log.usecase.ts';
import { ExportAuditLogsUseCase } from '../../application/use-cases/audit/export-audit-logs.usecase.ts';
import { SmtpEmailTester } from '../services/smtp-email-tester.service.ts';
import { GetEmailSettingsUseCase } from '../../application/use-cases/email-settings/get-email-settings.usecase.ts';
import { UpdateEmailSettingsUseCase } from '../../application/use-cases/email-settings/update-email-settings.usecase.ts';
import { TestEmailSettingsUseCase } from '../../application/use-cases/email-settings/test-email-settings.usecase.ts';
import { DisableEmailSettingsUseCase } from '../../application/use-cases/email-settings/disable-email-settings.usecase.ts';
import { EmailSettingsController } from '../../presentation/controllers/email-settings.controller.ts';
import type { IEnvSmtpConfig } from '../../application/types/use-case/email-settings.types.ts';
import { HealthCheckService } from '../services/health-check.service.ts';
import { HealthController } from '../../presentation/controllers/health.controller.ts';
import { env } from '../../config/env.config.ts';
import { TypeOrmAgentRepository } from '../database/repositories/agent.repository.ts';
import { WazuhApiClient, createHttpTransport } from '../integrations/wazuh/wazuh-api.client.ts';
import { WazuhAgentManager } from '../integrations/wazuh/wazuh-agent-manager.ts';
import { WazuhAgentInventory } from '../integrations/wazuh/wazuh-agent-inventory.ts';
import { CachedAgentInventory } from '../integrations/wazuh/cached-agent-inventory.ts';
import { GetAgentUseCase } from '../../application/use-cases/agents/get-agent.usecase.ts';
import { GetAgentInventoryUseCase } from '../../application/use-cases/agents/get-agent-inventory.usecase.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type { IAgentEnrollmentConfig } from '../../application/types/use-case/agent.types.ts';
import { ListAgentsUseCase } from '../../application/use-cases/agents/list-agents.usecase.ts';
import { ListAgentGroupsUseCase } from '../../application/use-cases/agents/list-agent-groups.usecase.ts';
import { GenerateEnrollCommandUseCase } from '../../application/use-cases/agents/generate-enroll-command.usecase.ts';
import { CheckEnrollmentUseCase } from '../../application/use-cases/agents/check-enrollment.usecase.ts';
import { CheckServerAddressUseCase } from '../../application/use-cases/agents/check-server-address.usecase.ts';
import { TcpHostReachability } from '../services/tcp-host-reachability.service.ts';
import { CreateEnrollmentLinkUseCase } from '../../application/use-cases/agents/create-enrollment-link.usecase.ts';
import { ListEnrollmentLinksUseCase } from '../../application/use-cases/agents/list-enrollment-links.usecase.ts';
import { RevokeEnrollmentLinkUseCase } from '../../application/use-cases/agents/revoke-enrollment-link.usecase.ts';
import { RemoveAgentUseCase } from '../../application/use-cases/agents/remove-agent.usecase.ts';
import { TypeOrmPendingAgentRepository } from '../database/repositories/pending-agent.repository.ts';
import { SyncPendingAgentsUseCase } from '../../application/use-cases/agents/sync-pending-agents.usecase.ts';
import { ReissueEnrollmentLinkUseCase } from '../../application/use-cases/agents/reissue-enrollment-link.usecase.ts';
import { PendingAgentSyncJob } from '../jobs/pending-agent-sync.job.ts';
import { AlertCreationJob } from '../jobs/alert-creation.job.ts';
import { TypeOrmDetectionRuleRepository } from '../database/repositories/detection-rule.repository.ts';
import {
  GetDetectionRuleUseCase,
  ListDetectionRulesUseCase,
} from '../../application/use-cases/detection-rules/detection-rule-queries.usecases.ts';
import {
  ArchiveDetectionRuleUseCase,
  CreateDetectionRuleUseCase,
  SetDetectionRuleEnabledUseCase,
  UpdateDetectionRuleUseCase,
} from '../../application/use-cases/detection-rules/detection-rule-changes.usecases.ts';
import { GetRuleCoverageUseCase } from '../../application/use-cases/detection-rules/get-rule-coverage.usecase.ts';
import { DetectionRulesController } from '../../presentation/controllers/detection-rules.controller.ts';
import { DetectionRulesJob } from '../jobs/detection-rules.job.ts';
import { PreviewDetectionRuleUseCase } from '../../application/use-cases/detection-rules/preview-detection-rule.usecase.ts';
import { PostgresRulePreviewRepository } from '../database/repositories/rule-preview.repository.ts';
import { PostgresRuleEvaluationRepository } from '../database/repositories/rule-evaluation.repository.ts';
import { ProcessDetectionRulesUseCase } from '../../application/use-cases/detection-rules/process-detection-rules.usecase.ts';
import { PostgresAlertCreationRepository } from '../database/repositories/alert-creation.repository.ts';
import { TypeOrmAlertSettingsRepository } from '../database/repositories/alert-settings.repository.ts';
import { ProcessAlertEventsUseCase } from '../../application/use-cases/alerts/process-alert-events.usecase.ts';
import { CountAlertTechniquesUseCase } from '../../application/use-cases/alerts/count-alert-techniques.usecase.ts';
import { PostgresAlertRepository } from '../database/repositories/alert.repository.ts';
import {
  GetAlertHistoryUseCase,
  GetAlertSummaryUseCase,
  GetAlertUseCase,
  ListAlertAssigneesUseCase,
  ListAlertEventsUseCase,
  ListAlertsUseCase,
} from '../../application/use-cases/alerts/alert-queries.usecases.ts';
import {
  AddAlertNoteUseCase,
  AssignAlertUseCase,
  ChangeAlertStatusUseCase,
  EscalateAlertUseCase,
} from '../../application/use-cases/alerts/alert-changes.usecases.ts';
import { AlertsController } from '../../presentation/controllers/alerts.controller.ts';
import { PostgresAlertNotificationRepository } from '../database/repositories/alert-notification.repository.ts';
import { FetchTelegramClient } from '../integrations/telegram/telegram-client.ts';
import { AlertNotifier } from '../services/alert-notifier.service.ts';
import { DeliverAlertNotificationsUseCase } from '../../application/use-cases/alerts/deliver-alert-notifications.usecase.ts';
import { AlertNotificationJob } from '../jobs/alert-notification.job.ts';
import { ScaScoreSyncJob } from '../jobs/sca-score-sync.job.ts';
import { SyncScaScoresUseCase } from '../../application/use-cases/agents/sync-sca-scores.usecase.ts';
import type {
  IScaScoreRetentionConfig,
  IScaSyncPacing,
} from '../../application/types/use-case/agent-sca.types.ts';
import { ScaScoreCleanupJob } from '../jobs/sca-score-cleanup.job.ts';
import { PurgeScaScoresUseCase } from '../../application/use-cases/agents/purge-sca-scores.usecase.ts';
import { AlertNotificationCleanupJob } from '../jobs/alert-notification-cleanup.job.ts';
import { PurgeAlertNotificationsUseCase } from '../../application/use-cases/alerts/purge-alert-notifications.usecase.ts';
import type { IAlertNotificationRetentionConfig } from '../../application/types/use-case/alert-settings.types.ts';
import {
  GetAlertSettingsUseCase,
  TestAlertNotificationUseCase,
  UpdateAlertSettingsUseCase,
} from '../../application/use-cases/alert-settings/alert-settings.usecases.ts';
import { GetAlertDeliveryStatusUseCase } from '../../application/use-cases/alert-settings/get-alert-delivery-status.usecase.ts';
import { PostgresAlertChannelCheckRepository } from '../database/repositories/alert-channel-check.repository.ts';
import { PostgresAlertChannelStateRepository } from '../database/repositories/alert-channel-state.repository.ts';
import { PostgresScaScoreRepository } from '../database/repositories/sca-score.repository.ts';
import { MonitorChannelHealthUseCase } from '../../application/use-cases/alert-settings/monitor-channel-health.usecase.ts';
import { ChannelHealthMonitorJob } from '../jobs/channel-health-monitor.job.ts';
import { ResendMissedAlertsUseCase } from '../../application/use-cases/alert-settings/resend-missed-alerts.usecase.ts';
import { CheckTelegramTokenUseCase } from '../../application/use-cases/alert-settings/check-telegram-token.usecase.ts';
import { FindTelegramChatsUseCase } from '../../application/use-cases/alert-settings/find-telegram-chats.usecase.ts';
import { AlertSettingsController } from '../../presentation/controllers/alert-settings.controller.ts';
import { SystemClock } from '../services/system-clock.ts';
import { PostgresEventPartitionRepository } from '../database/repositories/event-partition.repository.ts';
import { MaintainEventPartitionsUseCase } from '../../application/use-cases/events/maintain-event-partitions.usecase.ts';
import { EventPartitionJob } from '../jobs/event-partition.job.ts';
import { PostgresSecurityEventRepository } from '../database/repositories/security-event.repository.ts';
import { ListEventsUseCase } from '../../application/use-cases/events/list-events.usecase.ts';
import { GetEventUseCase } from '../../application/use-cases/events/get-event.usecase.ts';
import { EventsController } from '../../presentation/controllers/events.controller.ts';
import { PostgresHuntRepository } from '../database/repositories/hunt.repository.ts';
import { SearchHuntUseCase } from '../../application/use-cases/hunts/search-hunt.usecase.ts';
import { HuntsController } from '../../presentation/controllers/hunts.controller.ts';
import { TypeOrmSavedHuntRepository } from '../database/repositories/saved-hunt.repository.ts';
import {
  DeleteSavedHuntUseCase,
  ListSavedHuntsUseCase,
  SaveHuntUseCase,
  UnshareSavedHuntUseCase,
  UpdateSavedHuntUseCase,
} from '../../application/use-cases/hunts/saved-hunts.usecases.ts';
import { SavedHuntsController } from '../../presentation/controllers/saved-hunts.controller.ts';
import { ApplyCollectionBaselineUseCase } from '../../application/use-cases/agents/apply-collection-baseline.usecase.ts';
import { CollectionBaselineJob } from '../jobs/collection-baseline.job.ts';
import { PostgresFimChangeRepository } from '../database/repositories/fim-change.repository.ts';
import {
  GetFimChangeUseCase,
  ListFimChangesUseCase,
} from '../../application/use-cases/fim/fim-changes.usecases.ts';
import { FimController } from '../../presentation/controllers/fim.controller.ts';
import { PostgresMalwareEventRepository } from '../database/repositories/malware-event.repository.ts';
import { ListMalwareFindingsUseCase } from '../../application/use-cases/malware/list-malware-findings.usecase.ts';
import { MalwareController } from '../../presentation/controllers/malware.controller.ts';
import { WazuhAgentFim } from '../integrations/wazuh/wazuh-agent-fim.ts';
import { CachedAgentFim } from '../integrations/wazuh/cached-agent-fim.ts';
import type { IAgentSca } from '../../application/interfaces/services/agent-sca.interface.ts';
import type { IScaPolicy } from '../../domain/types/agent-sca.types.ts';
import { WazuhAgentSca } from '../integrations/wazuh/wazuh-agent-sca.ts';
import { CachedAgentSca } from '../integrations/wazuh/cached-agent-sca.ts';
import { WazuhRuleset } from '../integrations/wazuh/wazuh-ruleset.ts';
import { CachedWazuhRuleset } from '../integrations/wazuh/cached-wazuh-ruleset.ts';
import {
  GetAgentFimCapabilitiesUseCase,
  GetAgentFimScanUseCase,
  ListAgentFimFilesUseCase,
  StartAgentFimScanUseCase,
} from '../../application/use-cases/agents/agent-fim.usecases.ts';
import { AgentFimController } from '../../presentation/controllers/agent-fim.controller.ts';
import {
  GetScaScoreHistoryUseCase,
  ListAgentScaChecksUseCase,
  ListAgentScaPoliciesUseCase,
} from '../../application/use-cases/agents/agent-sca.usecases.ts';
import { GetAgentOverviewUseCase } from '../../application/use-cases/agents/get-agent-overview.usecase.ts';
import { AgentOverviewController } from '../../presentation/controllers/agent-overview.controller.ts';
import { AgentScaController } from '../../presentation/controllers/agent-sca.controller.ts';
import { TypeOrmFimSettingsRepository } from '../database/repositories/fim-settings.repository.ts';
import { GetFimSettingsUseCase } from '../../application/use-cases/fim-settings/get-fim-settings.usecase.ts';
import { UpdateFimSettingsUseCase } from '../../application/use-cases/fim-settings/update-fim-settings.usecase.ts';
import { FimSettingsController } from '../../presentation/controllers/fim-settings.controller.ts';
import type { IEventRetentionConfig } from '../../application/types/use-case/event.types.ts';
import { readCertificateFingerprint } from '../services/certificate-fingerprint.ts';
import { defaultEnrollPublicUrl } from '../../domain/policies/enrollment-link.policy.ts';
import type { IEnrollmentLinkConfig } from '../../application/types/use-case/agent.types.ts';
import { AgentsController } from '../../presentation/controllers/agents.controller.ts';

container.bind(TYPES.DataSource).toConstantValue(AppDataSource);
container.bind(TYPES.Logger).toConstantValue(logger);

const redisClient = createRedisClient(logger.child({ module: 'redis' }));
container.bind(TYPES.RedisClient).toConstantValue(redisClient);

container.bind(TYPES.HealthCheckService).toConstantValue(
  new HealthCheckService({
    pingDatabase: () => AppDataSource.query('SELECT 1'),
    redis: redisClient,
    redisRequired: env.NODE_ENV === 'production',
    logger,
  }),
);

container.bind(TYPES.UserMapper).to(UserMapper);
container.bind(TYPES.UserRepository).to(TypeOrmUserRepository);
container.bind(TYPES.AuditLogRepository).to(TypeOrmAuditLogRepository);
container.bind(TYPES.SystemSettingsMapper).to(SystemSettingsMapper);
container.bind(TYPES.SystemSettingsRepository).to(TypeOrmSystemSettingsRepository);
container.bind(TYPES.AuthTokenRepository).to(TypeOrmAuthTokenRepository);
container.bind(TYPES.EmailSettingsRepository).to(TypeOrmEmailSettingsRepository);
container.bind(TYPES.FimSettingsRepository).to(TypeOrmFimSettingsRepository);
container
  .bind(TYPES.SecretCipher)
  .toConstantValue(new AesGcmSecretCipher(env.SETTINGS_ENCRYPTION_KEY));
const envSmtp: IEnvSmtpConfig | null = env.SMTP_HOST
  ? {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
      from: env.SMTP_FROM,
    }
  : null;
container.bind(TYPES.EnvSmtpConfig).toConstantValue(envSmtp);
export const mailTransports: IMailTransportProvider = new MailTransportProvider(
  envSmtp,
  container.get<IEmailSettingsRepository>(TYPES.EmailSettingsRepository),
  container.get<ISecretCipher>(TYPES.SecretCipher),
  logger,
);
container.bind(TYPES.MailTransportProvider).toConstantValue(mailTransports);

container.bind(TYPES.HashService).to(BcryptHashService);
container.bind(TYPES.CacheService).to(RedisCacheService);
container.bind(TYPES.EmailService).to(EmailService);
container.bind(TYPES.TokenService).to(JwtTokenService);
container.bind(TYPES.SessionService).to(RefreshSessionService);
container.bind(TYPES.AuthTokenService).to(AuthTokenService);
container.bind(TYPES.AuthMailer).to(AuthMailer);
container.bind(TYPES.VerificationCodeService).to(VerificationCodeService);
// Tests bind a fake first to see the notices.
if (!container.isBound(TYPES.SecurityMailer)) {
  container.bind(TYPES.SecurityMailer).to(SecurityMailer);
}
container.bind(TYPES.OpaqueTokenService).to(OpaqueTokenService);
container.bind(TYPES.RequestContextProvider).to(AsyncRequestContext);
container.bind(TYPES.AuditService).to(AuditService);

container.bind(TYPES.RequestPasswordResetUseCase).to(RequestPasswordResetUseCase);
container.bind(TYPES.GetPasswordResetUseCase).to(GetPasswordResetUseCase);
container.bind(TYPES.IssueResetLinkUseCase).to(IssueResetLinkUseCase);
container.bind(TYPES.CreateRecoveryLinkUseCase).to(CreateRecoveryLinkUseCase);
container.bind(TYPES.LoginUseCase).to(LoginUseCase);
container.bind(TYPES.GetCurrentUserUseCase).to(GetCurrentUserUseCase);
container.bind(TYPES.ResetPasswordUseCase).to(ResetPasswordUseCase);
container.bind(TYPES.UpdateProfileUseCase).to(UpdateProfileUseCase);
container.bind(TYPES.ListUsersUseCase).to(ListUsersUseCase);
container.bind(TYPES.ChangeUserRoleUseCase).to(ChangeUserRoleUseCase);
container.bind(TYPES.SetUserStatusUseCase).to(SetUserStatusUseCase);
container.bind(TYPES.InviteUserUseCase).to(InviteUserUseCase);
container.bind(TYPES.ResendInviteUseCase).to(ResendInviteUseCase);
container.bind(TYPES.RevokeInviteUseCase).to(RevokeInviteUseCase);
container.bind(TYPES.ListPendingInvitesUseCase).to(ListPendingInvitesUseCase);
container.bind(TYPES.GetInviteUseCase).to(GetInviteUseCase);
container.bind(TYPES.AcceptInviteUseCase).to(AcceptInviteUseCase);
container.bind(TYPES.RefreshSessionUseCase).to(RefreshSessionUseCase);
container.bind(TYPES.LogoutUseCase).to(LogoutUseCase);
container.bind(TYPES.ResolveSessionUserUseCase).to(ResolveSessionUserUseCase);
container.bind(TYPES.ChangePasswordUseCase).to(ChangePasswordUseCase);
container.bind(TYPES.RequestEmailChangeUseCase).to(RequestEmailChangeUseCase);
container.bind(TYPES.ChangeEmailUseCase).to(ChangeEmailUseCase);
container.bind(TYPES.IssueSetupTokenUseCase).to(IssueSetupTokenUseCase);
container.bind(TYPES.GetSetupStatusUseCase).to(GetSetupStatusUseCase);
container.bind(TYPES.VerifySetupTokenUseCase).to(VerifySetupTokenUseCase);
container.bind(TYPES.CompleteSetupUseCase).to(CompleteSetupUseCase);
container.bind(TYPES.ListAuditLogsUseCase).to(ListAuditLogsUseCase);
container.bind(TYPES.GetAuditLogUseCase).to(GetAuditLogUseCase);
container.bind(TYPES.ExportAuditLogsUseCase).to(ExportAuditLogsUseCase);
container.bind(TYPES.EmailTester).to(SmtpEmailTester);
container.bind(TYPES.GetEmailSettingsUseCase).to(GetEmailSettingsUseCase);
container.bind(TYPES.UpdateEmailSettingsUseCase).to(UpdateEmailSettingsUseCase);
container.bind(TYPES.TestEmailSettingsUseCase).to(TestEmailSettingsUseCase);
container.bind(TYPES.DisableEmailSettingsUseCase).to(DisableEmailSettingsUseCase);

const wazuhApiConfig = {
  baseUrl: env.WAZUH_API_URL,
  username: env.WAZUH_API_USER,
  password: env.WAZUH_API_PASSWORD,
  caFile: env.WAZUH_API_CA_FILE,
  tlsInsecure: env.WAZUH_API_TLS_INSECURE,
};
// One client (one connection pool and token) for everything that talks to the Wazuh API, built
// only if something below needs it.
let wazuhApi: WazuhApiClient | undefined;
const wazuhApiClient = (): WazuhApiClient =>
  (wazuhApi ??= new WazuhApiClient(
    wazuhApiConfig,
    container.get<ICacheService>(TYPES.CacheService),
    logger,
    createHttpTransport(wazuhApiConfig, logger),
  ));
// Integration tests bind a fake manager, inventory and config before importing the app.
if (!container.isBound(TYPES.AgentManager)) {
  container.bind(TYPES.AgentManager).toConstantValue(new WazuhAgentManager(wazuhApiClient()));
}
if (!container.isBound(TYPES.AgentInventory)) {
  container
    .bind(TYPES.AgentInventory)
    .toConstantValue(
      new CachedAgentInventory(
        new WazuhAgentInventory(wazuhApiClient()),
        container.get<ICacheService>(TYPES.CacheService),
      ),
    );
}
if (!container.isBound(TYPES.AgentFim)) {
  container
    .bind(TYPES.AgentFim)
    .toConstantValue(
      new CachedAgentFim(
        new WazuhAgentFim(wazuhApiClient()),
        container.get<ICacheService>(TYPES.CacheService),
      ),
    );
}
if (!container.isBound(TYPES.AgentSca)) {
  const cache = container.get<ICacheService>(TYPES.CacheService);
  // listChecks looks the policy up through the cached reader, so a page costs one Wazuh call.
  const sca: IAgentSca = new WazuhAgentSca(
    wazuhApiClient(),
    { listPolicies: (id): Promise<IScaPolicy[]> => cachedSca.listPolicies(id) },
    logger,
  );
  const cachedSca: IAgentSca = new CachedAgentSca(sca, cache);
  container.bind(TYPES.AgentSca).toConstantValue(cachedSca);
}
if (!container.isBound(TYPES.WazuhRuleset)) {
  container
    .bind(TYPES.WazuhRuleset)
    .toConstantValue(
      new CachedWazuhRuleset(
        new WazuhRuleset(wazuhApiClient()),
        container.get<ICacheService>(TYPES.CacheService),
      ),
    );
}
if (!container.isBound(TYPES.AgentEnrollmentConfig)) {
  container.bind<IAgentEnrollmentConfig>(TYPES.AgentEnrollmentConfig).toConstantValue({
    publicAddress: env.WAZUH_PUBLIC_ADDRESS,
    enrollmentPassword: env.WAZUH_ENROLLMENT_PASSWORD,
    fallbackAgentVersion: env.WAZUH_AGENT_VERSION,
  });
}
container.bind(TYPES.AgentRepository).to(TypeOrmAgentRepository);
container.bind(TYPES.ListAgentsUseCase).to(ListAgentsUseCase);
container.bind(TYPES.ListAgentGroupsUseCase).to(ListAgentGroupsUseCase);
container.bind(TYPES.GetAgentUseCase).to(GetAgentUseCase);
container.bind(TYPES.GetAgentInventoryUseCase).to(GetAgentInventoryUseCase);
container.bind(TYPES.GenerateEnrollCommandUseCase).to(GenerateEnrollCommandUseCase);
container.bind(TYPES.CheckEnrollmentUseCase).to(CheckEnrollmentUseCase);
// Tests bind a fake before importing the app, so they never open a real connection.
if (!container.isBound(TYPES.HostReachability)) {
  container.bind(TYPES.HostReachability).to(TcpHostReachability);
}
container.bind(TYPES.CheckServerAddressUseCase).to(CheckServerAddressUseCase);
if (!container.isBound(TYPES.EnrollKeyCipher)) {
  container
    .bind(TYPES.EnrollKeyCipher)
    .toConstantValue(new AesGcmSecretCipher(env.ENROLL_KEY_SECRET, 'ENROLL_KEY_SECRET'));
}
if (!container.isBound(TYPES.EnrollmentLinkConfig)) {
  container.bind<IEnrollmentLinkConfig>(TYPES.EnrollmentLinkConfig).toConstantValue({
    publicUrl: env.ENROLL_PUBLIC_URL ?? defaultEnrollPublicUrl(env.WAZUH_PUBLIC_ADDRESS),
    managerAddress: env.WAZUH_PUBLIC_ADDRESS,
    fallbackAgentVersion: env.WAZUH_AGENT_VERSION,
    certificateFingerprint: () => readCertificateFingerprint(env.ENROLL_TLS_CERT_FILE),
  });
}
container.bind(TYPES.PendingAgentRepository).to(TypeOrmPendingAgentRepository);
container.bind(TYPES.CreateEnrollmentLinkUseCase).to(CreateEnrollmentLinkUseCase);
container.bind(TYPES.ListEnrollmentLinksUseCase).to(ListEnrollmentLinksUseCase);
container.bind(TYPES.RevokeEnrollmentLinkUseCase).to(RevokeEnrollmentLinkUseCase);
container.bind(TYPES.RemoveAgentUseCase).to(RemoveAgentUseCase);
// Tests bind a clock they can move before importing the app.
if (!container.isBound(TYPES.Clock)) container.bind(TYPES.Clock).to(SystemClock);
container.bind(TYPES.SyncPendingAgentsUseCase).to(SyncPendingAgentsUseCase);
container.bind(TYPES.ReissueEnrollmentLinkUseCase).to(ReissueEnrollmentLinkUseCase);
container.bind(TYPES.PendingAgentSyncJob).to(PendingAgentSyncJob).inSingletonScope();
container.bind(TYPES.AlertCreationRepository).to(PostgresAlertCreationRepository);
container.bind(TYPES.AlertSettingsRepository).to(TypeOrmAlertSettingsRepository);
container.bind(TYPES.ProcessAlertEventsUseCase).to(ProcessAlertEventsUseCase);
container.bind(TYPES.AlertCreationJob).to(AlertCreationJob).inSingletonScope();
container.bind(TYPES.RuleEvaluationRepository).to(PostgresRuleEvaluationRepository);
container.bind(TYPES.RulePreviewRepository).to(PostgresRulePreviewRepository);
container.bind(TYPES.ProcessDetectionRulesUseCase).to(ProcessDetectionRulesUseCase);
container.bind(TYPES.DetectionRuleRepository).to(TypeOrmDetectionRuleRepository);
container.bind(TYPES.ListDetectionRulesUseCase).to(ListDetectionRulesUseCase);
container.bind(TYPES.GetRuleCoverageUseCase).to(GetRuleCoverageUseCase);
container.bind(TYPES.GetDetectionRuleUseCase).to(GetDetectionRuleUseCase);
container.bind(TYPES.CreateDetectionRuleUseCase).to(CreateDetectionRuleUseCase);
container.bind(TYPES.PreviewDetectionRuleUseCase).to(PreviewDetectionRuleUseCase);
container.bind(TYPES.UpdateDetectionRuleUseCase).to(UpdateDetectionRuleUseCase);
container.bind(TYPES.SetDetectionRuleEnabledUseCase).to(SetDetectionRuleEnabledUseCase);
container.bind(TYPES.ArchiveDetectionRuleUseCase).to(ArchiveDetectionRuleUseCase);
container.bind(TYPES.DetectionRulesController).to(DetectionRulesController);
container.bind(TYPES.DetectionRulesJob).to(DetectionRulesJob).inSingletonScope();
container.bind(TYPES.AlertRepository).to(PostgresAlertRepository);
container.bind(TYPES.ListAlertsUseCase).to(ListAlertsUseCase);
container.bind(TYPES.CountAlertTechniquesUseCase).to(CountAlertTechniquesUseCase);
container.bind(TYPES.GetAlertSummaryUseCase).to(GetAlertSummaryUseCase);
container.bind(TYPES.GetAlertUseCase).to(GetAlertUseCase);
container.bind(TYPES.ListAlertEventsUseCase).to(ListAlertEventsUseCase);
container.bind(TYPES.GetAlertHistoryUseCase).to(GetAlertHistoryUseCase);
container.bind(TYPES.ListAlertAssigneesUseCase).to(ListAlertAssigneesUseCase);
container.bind(TYPES.ChangeAlertStatusUseCase).to(ChangeAlertStatusUseCase);
container.bind(TYPES.AssignAlertUseCase).to(AssignAlertUseCase);
container.bind(TYPES.EscalateAlertUseCase).to(EscalateAlertUseCase);
container.bind(TYPES.AddAlertNoteUseCase).to(AddAlertNoteUseCase);
container.bind(TYPES.AlertsController).to(AlertsController);
container.bind(TYPES.AlertNotificationRepository).to(PostgresAlertNotificationRepository);
// Tests bind a fake before importing this module.
if (!container.isBound(TYPES.TelegramClient)) {
  container.bind(TYPES.TelegramClient).toConstantValue(new FetchTelegramClient());
}
container.bind(TYPES.AlertNotifier).to(AlertNotifier);
container.bind(TYPES.DeliverAlertNotificationsUseCase).to(DeliverAlertNotificationsUseCase);
container.bind(TYPES.AlertNotificationJob).to(AlertNotificationJob).inSingletonScope();
if (!container.isBound(TYPES.AlertNotificationRetentionConfig)) {
  container
    .bind<IAlertNotificationRetentionConfig>(TYPES.AlertNotificationRetentionConfig)
    .toConstantValue({ retentionDays: env.ALERT_NOTIFICATION_RETENTION_DAYS });
}
container.bind(TYPES.PurgeAlertNotificationsUseCase).to(PurgeAlertNotificationsUseCase);
container
  .bind(TYPES.AlertNotificationCleanupJob)
  .to(AlertNotificationCleanupJob)
  .inSingletonScope();
container.bind(TYPES.GetAlertSettingsUseCase).to(GetAlertSettingsUseCase);
container.bind(TYPES.UpdateAlertSettingsUseCase).to(UpdateAlertSettingsUseCase);
container.bind(TYPES.TestAlertNotificationUseCase).to(TestAlertNotificationUseCase);
container.bind(TYPES.GetAlertDeliveryStatusUseCase).to(GetAlertDeliveryStatusUseCase);
container.bind(TYPES.FindTelegramChatsUseCase).to(FindTelegramChatsUseCase);
container.bind(TYPES.CheckTelegramTokenUseCase).to(CheckTelegramTokenUseCase);
container.bind(TYPES.ResendMissedAlertsUseCase).to(ResendMissedAlertsUseCase);
container.bind(TYPES.AlertChannelStateRepository).to(PostgresAlertChannelStateRepository);
container.bind(TYPES.ScaScoreRepository).to(PostgresScaScoreRepository);
if (!container.isBound(TYPES.ScaSyncPacing)) {
  container.bind<IScaSyncPacing>(TYPES.ScaSyncPacing).toConstantValue({
    pause: (ms) => sleep(ms),
    pickStart: (count) => randomInt(count),
  });
}
container.bind(TYPES.SyncScaScoresUseCase).to(SyncScaScoresUseCase);
container.bind(TYPES.ScaScoreSyncJob).to(ScaScoreSyncJob).inSingletonScope();
if (!container.isBound(TYPES.ScaScoreRetentionConfig)) {
  container
    .bind<IScaScoreRetentionConfig>(TYPES.ScaScoreRetentionConfig)
    .toConstantValue({ retentionDays: env.SCA_SCORE_RETENTION_DAYS });
}
container.bind(TYPES.PurgeScaScoresUseCase).to(PurgeScaScoresUseCase);
container.bind(TYPES.ScaScoreCleanupJob).to(ScaScoreCleanupJob).inSingletonScope();
container.bind(TYPES.MonitorChannelHealthUseCase).to(MonitorChannelHealthUseCase);
container.bind(TYPES.ChannelHealthMonitorJob).to(ChannelHealthMonitorJob).inSingletonScope();
container.bind(TYPES.AlertChannelCheckRepository).to(PostgresAlertChannelCheckRepository);
container.bind(TYPES.AlertSettingsController).to(AlertSettingsController);

// Agent events: daily partitions of security_events, kept for EVENTS_RETENTION_DAYS.
container.bind(TYPES.EventPartitionRepository).to(PostgresEventPartitionRepository);
if (!container.isBound(TYPES.EventRetentionConfig)) {
  container
    .bind<IEventRetentionConfig>(TYPES.EventRetentionConfig)
    .toConstantValue({ retentionDays: env.EVENTS_RETENTION_DAYS });
}
container.bind(TYPES.MaintainEventPartitionsUseCase).to(MaintainEventPartitionsUseCase);
container.bind(TYPES.EventPartitionJob).to(EventPartitionJob).inSingletonScope();
container.bind(TYPES.SecurityEventRepository).to(PostgresSecurityEventRepository);
container.bind(TYPES.ListEventsUseCase).to(ListEventsUseCase);
container.bind(TYPES.GetEventUseCase).to(GetEventUseCase);
container.bind(TYPES.EventsController).to(EventsController);
container.bind(TYPES.HuntRepository).to(PostgresHuntRepository);
container.bind(TYPES.SearchHuntUseCase).to(SearchHuntUseCase);
container.bind(TYPES.HuntsController).to(HuntsController);
container.bind(TYPES.SavedHuntRepository).to(TypeOrmSavedHuntRepository);
container.bind(TYPES.ListSavedHuntsUseCase).to(ListSavedHuntsUseCase);
container.bind(TYPES.SaveHuntUseCase).to(SaveHuntUseCase);
container.bind(TYPES.UpdateSavedHuntUseCase).to(UpdateSavedHuntUseCase);
container.bind(TYPES.UnshareSavedHuntUseCase).to(UnshareSavedHuntUseCase);
container.bind(TYPES.DeleteSavedHuntUseCase).to(DeleteSavedHuntUseCase);
container.bind(TYPES.SavedHuntsController).to(SavedHuntsController);
// What agents collect: SIEMple's block in the 'default' group's agent.conf.
container.bind(TYPES.ApplyCollectionBaselineUseCase).to(ApplyCollectionBaselineUseCase);
container.bind(TYPES.CollectionBaselineJob).to(CollectionBaselineJob).inSingletonScope();
// File integrity: the FIM alerts among the agent events.
container.bind(TYPES.FimChangeRepository).to(PostgresFimChangeRepository);
container.bind(TYPES.ListFimChangesUseCase).to(ListFimChangesUseCase);
container.bind(TYPES.GetFimChangeUseCase).to(GetFimChangeUseCase);
container.bind(TYPES.FimController).to(FimController);
container.bind(TYPES.ListAgentFimFilesUseCase).to(ListAgentFimFilesUseCase);
container.bind(TYPES.GetAgentFimScanUseCase).to(GetAgentFimScanUseCase);
container.bind(TYPES.StartAgentFimScanUseCase).to(StartAgentFimScanUseCase);
container.bind(TYPES.GetAgentFimCapabilitiesUseCase).to(GetAgentFimCapabilitiesUseCase);
container.bind(TYPES.AgentFimController).to(AgentFimController);
// Malware findings: the rootcheck and Defender detections among the agent events.
container.bind(TYPES.MalwareEventRepository).to(PostgresMalwareEventRepository);
container.bind(TYPES.ListMalwareFindingsUseCase).to(ListMalwareFindingsUseCase);
container.bind(TYPES.MalwareController).to(MalwareController);
container.bind(TYPES.ListAgentScaPoliciesUseCase).to(ListAgentScaPoliciesUseCase);
container.bind(TYPES.ListAgentScaChecksUseCase).to(ListAgentScaChecksUseCase);
container.bind(TYPES.GetScaScoreHistoryUseCase).to(GetScaScoreHistoryUseCase);
container.bind(TYPES.AgentScaController).to(AgentScaController);
container.bind(TYPES.GetAgentOverviewUseCase).to(GetAgentOverviewUseCase);
container.bind(TYPES.AgentOverviewController).to(AgentOverviewController);
container.bind(TYPES.GetFimSettingsUseCase).to(GetFimSettingsUseCase);
container.bind(TYPES.UpdateFimSettingsUseCase).to(UpdateFimSettingsUseCase);
container.bind(TYPES.FimSettingsController).to(FimSettingsController);

container.bind(TYPES.SessionController).to(SessionController);
container.bind(TYPES.PasswordResetController).to(PasswordResetController);
container.bind(TYPES.AccountController).to(AccountController);
container.bind(TYPES.InviteController).to(InviteController);
container.bind(TYPES.UsersController).to(UsersController);
container.bind(TYPES.SetupController).to(SetupController);
container.bind(TYPES.AuditLogsController).to(AuditLogsController);
container.bind(TYPES.EmailSettingsController).to(EmailSettingsController);
container.bind(TYPES.HealthController).to(HealthController);
container.bind(TYPES.AgentsController).to(AgentsController);

export const sessionController = container.get<SessionController>(TYPES.SessionController);
export const passwordResetController = container.get<PasswordResetController>(
  TYPES.PasswordResetController,
);
export const accountController = container.get<AccountController>(TYPES.AccountController);
export const inviteController = container.get<InviteController>(TYPES.InviteController);
export const usersController = container.get<UsersController>(TYPES.UsersController);
export const auditLogsController = container.get<AuditLogsController>(TYPES.AuditLogsController);
export const eventsController = container.get<EventsController>(TYPES.EventsController);
export const huntsController = container.get<HuntsController>(TYPES.HuntsController);
export const savedHuntsController = container.get<SavedHuntsController>(TYPES.SavedHuntsController);
export const fimController = container.get<FimController>(TYPES.FimController);
export const malwareController = container.get<MalwareController>(TYPES.MalwareController);
export const agentFimController = container.get<AgentFimController>(TYPES.AgentFimController);
export const agentScaController = container.get<AgentScaController>(TYPES.AgentScaController);
export const agentOverviewController = container.get<AgentOverviewController>(
  TYPES.AgentOverviewController,
);
export const fimSettingsController = container.get<FimSettingsController>(
  TYPES.FimSettingsController,
);
export const emailSettingsController = container.get<EmailSettingsController>(
  TYPES.EmailSettingsController,
);
export const healthController = container.get<HealthController>(TYPES.HealthController);
export const agentsController = container.get<AgentsController>(TYPES.AgentsController);
export const pendingAgentSyncJob = container.get<PendingAgentSyncJob>(TYPES.PendingAgentSyncJob);
export const alertCreationJob = container.get<AlertCreationJob>(TYPES.AlertCreationJob);
export const detectionRulesJob = container.get<DetectionRulesJob>(TYPES.DetectionRulesJob);
export const detectionRulesController = container.get<DetectionRulesController>(
  TYPES.DetectionRulesController,
);
export const alertsController = container.get<AlertsController>(TYPES.AlertsController);
export const alertSettingsController = container.get<AlertSettingsController>(
  TYPES.AlertSettingsController,
);
export const alertNotificationJob = container.get<AlertNotificationJob>(TYPES.AlertNotificationJob);
export const alertNotificationCleanupJob = container.get<AlertNotificationCleanupJob>(
  TYPES.AlertNotificationCleanupJob,
);
export const channelHealthMonitorJob = container.get<ChannelHealthMonitorJob>(
  TYPES.ChannelHealthMonitorJob,
);
export const scaScoreSyncJob = container.get<ScaScoreSyncJob>(TYPES.ScaScoreSyncJob);
export const scaScoreCleanupJob = container.get<ScaScoreCleanupJob>(TYPES.ScaScoreCleanupJob);
export const eventPartitionJob = container.get<EventPartitionJob>(TYPES.EventPartitionJob);
export const collectionBaselineJob = container.get<CollectionBaselineJob>(
  TYPES.CollectionBaselineJob,
);
export const tokenService = container.get<ITokenService>(TYPES.TokenService);
export const auditService = container.get<IAuditService>(TYPES.AuditService);
export const requestContextProvider = container.get<IRequestContextProvider>(
  TYPES.RequestContextProvider,
);
export const authMiddleware = authenticate(
  tokenService,
  container.get<IResolveSessionUserUseCase>(TYPES.ResolveSessionUserUseCase),
  requestContextProvider,
);
export const createRecoveryLink = container.get<ICreateRecoveryLinkUseCase>(
  TYPES.CreateRecoveryLinkUseCase,
);
export const setupController = container.get<SetupController>(TYPES.SetupController);
export const issueSetupToken = container.get<IIssueSetupTokenUseCase>(TYPES.IssueSetupTokenUseCase);
const getSetupStatus = container.get<IGetSetupStatusUseCase>(TYPES.GetSetupStatusUseCase);
export const setupGuardMiddleware = setupGuard(
  async () => (await getSetupStatus.execute()).completed,
);

export { redisClient };

export const di = {
  sessionController,
  passwordResetController,
  accountController,
  inviteController,
  usersController,
  auditLogsController,
  emailSettingsController,
  healthController,
  agentsController,
  eventsController,
  huntsController,
  savedHuntsController,
  fimController,
  malwareController,
  agentFimController,
  agentScaController,
  agentOverviewController,
  fimSettingsController,
  alertsController,
  detectionRulesController,
  alertSettingsController,
  setupController,
  authMiddleware,
  auditService,
  requestContextProvider,
  setupGuardMiddleware,
  issueSetupToken,
  createRecoveryLink,
  tokenService,
  redisClient,
  container,
};
