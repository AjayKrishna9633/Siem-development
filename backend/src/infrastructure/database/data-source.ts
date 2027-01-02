import { DataSource } from 'typeorm';
import { env } from '../../config/env.config.ts';
import { UserModel } from './models/user.model.ts';
import { AuditLogModel } from './models/audit-log.model.ts';
import { SystemSettingsModel } from './models/system-settings.model.ts';
import { AuthTokenModel } from './models/auth-token.model.ts';
import { AgentModel } from './models/agent.model.ts';
import { EmailSettingsModel } from './models/email-settings.model.ts';
import { PendingAgentModel } from './models/pending-agent.model.ts';
import { EnrollmentTokenModel } from './models/enrollment-token.model.ts';
import { FimSettingsModel } from './models/fim-settings.model.ts';
import { DetectionRuleModel } from './models/detection-rule.model.ts';
import { AlertModel } from './models/alert.model.ts';
import { AlertNoteModel } from './models/alert-note.model.ts';
import { AlertSettingsModel } from './models/alert-settings.model.ts';
import { AlertNotificationModel } from './models/alert-notification.model.ts';
import { AlertChannelCheckModel } from './models/alert-channel-check.model.ts';
import { AlertChannelStateModel } from './models/alert-channel-state.model.ts';
import { ScaScoreModel } from './models/sca-score.model.ts';
import { SavedHuntModel } from './models/saved-hunt.model.ts';
import { Baseline1793404800000 } from './migrations/1793404800000-Baseline.ts';
import { RemoveTenancy1793491200000 } from './migrations/1793491200000-RemoveTenancy.ts';
import { CreateAuditLogs1793577600000 } from './migrations/1793577600000-CreateAuditLogs.ts';
import { CreateSystemSettings1793664000000 } from './migrations/1793664000000-CreateSystemSettings.ts';
import { CreateAuthTokens1793750400000 } from './migrations/1793750400000-CreateAuthTokens.ts';
import { DropSettingsTimezone1793836800000 } from './migrations/1793836800000-DropSettingsTimezone.ts';
import { ExtendAuditLogs1793923200000 } from './migrations/1793923200000-ExtendAuditLogs.ts';
import { CreateIngestKeys1794009600000 } from './migrations/1794009600000-CreateIngestKeys.ts';
import { DropIngestKeys1794096000000 } from './migrations/1794096000000-DropIngestKeys.ts';
import { CreateAgents1794182400000 } from './migrations/1794182400000-CreateAgents.ts';
import { CreateEmailSettings1794268800000 } from './migrations/1794268800000-CreateEmailSettings.ts';
import { CreateEnrollmentLinks1794355200000 } from './migrations/1794355200000-CreateEnrollmentLinks.ts';
import { AddPendingAgentVersion1794441600000 } from './migrations/1794441600000-AddPendingAgentVersion.ts';
import { AddEnrollAttemptAudit1794528000000 } from './migrations/1794528000000-AddEnrollAttemptAudit.ts';
import { CreateSecurityEvents1794614400000 } from './migrations/1794614400000-CreateSecurityEvents.ts';
import { AddSecurityEventSearch1794700800000 } from './migrations/1794700800000-AddSecurityEventSearch.ts';
import { AddFimChangeIndexes1794787200000 } from './migrations/1794787200000-AddFimChangeIndexes.ts';
import { AddFimChangeTypeIndex1794873600000 } from './migrations/1794873600000-AddFimChangeTypeIndex.ts';
import { CreateFimSettings1794960000000 } from './migrations/1794960000000-CreateFimSettings.ts';
import { CreateAlerts1795046400000 } from './migrations/1795046400000-CreateAlerts.ts';
import { AddAlertNotifySeverity1795132800000 } from './migrations/1795132800000-AddAlertNotifySeverity.ts';
import { AddAlertNotificationFailedAt1795218000000 } from './migrations/1795218000000-AddAlertNotificationFailedAt.ts';
import { AddAlertLifecycleNotifications1795304400000 } from './migrations/1795304400000-AddAlertLifecycleNotifications.ts';
import { AddAlertTelegramBotUsername1795390800000 } from './migrations/1795390800000-AddAlertTelegramBotUsername.ts';
import { CreateAlertChannelChecks1795477200000 } from './migrations/1795477200000-CreateAlertChannelChecks.ts';
import { CreateAlertChannelState1795563600000 } from './migrations/1795563600000-CreateAlertChannelState.ts';
import { AddAlertDigestSettings1795650000000 } from './migrations/1795650000000-AddAlertDigestSettings.ts';
import { PrepareRuleAlerts1795736400000 } from './migrations/1795736400000-PrepareRuleAlerts.ts';
import { CreateDetectionRules1795822800000 } from './migrations/1795822800000-CreateDetectionRules.ts';
import { CreateScaScores1795909200000 } from './migrations/1795909200000-CreateScaScores.ts';
import { CreateSavedHunts1795995600000 } from './migrations/1795995600000-CreateSavedHunts.ts';

export const AppDataSource = new DataSource({
  type: 'postgres',
  url: env.DATABASE_URL,
  synchronize: false,
  logging: false,
  entities: [
    UserModel,
    AuditLogModel,
    SystemSettingsModel,
    AuthTokenModel,
    AgentModel,
    EmailSettingsModel,
    PendingAgentModel,
    EnrollmentTokenModel,
    FimSettingsModel,
    AlertModel,
    AlertNoteModel,
    AlertSettingsModel,
    AlertNotificationModel,
    AlertChannelCheckModel,
    AlertChannelStateModel,
    DetectionRuleModel,
    ScaScoreModel,
    SavedHuntModel,
  ],
  migrations: [
    Baseline1793404800000,
    RemoveTenancy1793491200000,
    CreateAuditLogs1793577600000,
    CreateSystemSettings1793664000000,
    CreateAuthTokens1793750400000,
    DropSettingsTimezone1793836800000,
    ExtendAuditLogs1793923200000,
    CreateIngestKeys1794009600000,
    DropIngestKeys1794096000000,
    CreateAgents1794182400000,
    CreateEmailSettings1794268800000,
    CreateEnrollmentLinks1794355200000,
    AddPendingAgentVersion1794441600000,
    AddEnrollAttemptAudit1794528000000,
    CreateSecurityEvents1794614400000,
    AddSecurityEventSearch1794700800000,
    AddFimChangeIndexes1794787200000,
    AddFimChangeTypeIndex1794873600000,
    CreateFimSettings1794960000000,
    CreateAlerts1795046400000,
    AddAlertNotifySeverity1795132800000,
    AddAlertNotificationFailedAt1795218000000,
    AddAlertLifecycleNotifications1795304400000,
    AddAlertTelegramBotUsername1795390800000,
    CreateAlertChannelChecks1795477200000,
    CreateAlertChannelState1795563600000,
    AddAlertDigestSettings1795650000000,
    PrepareRuleAlerts1795736400000,
    CreateDetectionRules1795822800000,
    CreateScaScores1795909200000,
    CreateSavedHunts1795995600000,
  ],
});
