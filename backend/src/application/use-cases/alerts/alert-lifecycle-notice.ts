import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { IUserRepository } from '../../interfaces/repositories/user.repository.interface.ts';
import type { IAlert, ILifecycleNotice } from '../../types/use-case/alert.types.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { AlertLifecycleEvent } from '../../../domain/types/alert.types.ts';
import {
  enabledChannels,
  isLifecycleNotified,
} from '../../../domain/policies/alert-notification.policy.ts';

export interface ILifecycleNoticeDeps {
  settings: IAlertSettingsRepository;
  users: IUserRepository;
}

export interface ILifecycleNoticeDetail {
  assigneeName?: string | null;
  status?: string;
}

// What to queue with a change, or nothing when the event isn't announced or no channel is on.
// Nothing here touches the cooldown: that only governs new alerts.
export const planLifecycleNotice = async (
  deps: ILifecycleNoticeDeps,
  event: AlertLifecycleEvent | null,
  alert: IAlert,
  actor: IActor,
  detail: ILifecycleNoticeDetail = {},
): Promise<ILifecycleNotice | undefined> => {
  if (!event) return undefined;
  const settings = await deps.settings.get();
  if (!isLifecycleNotified(event, alert.severity, settings)) return undefined;
  const channels = enabledChannels(settings);
  if (channels.length === 0) return undefined;
  const user = await deps.users.findById(actor.userId);
  return {
    event,
    channels,
    context: {
      actorName: user?.displayName ?? null,
      assigneeName: detail.assigneeName ?? null,
      status: detail.status ?? null,
    },
  };
};
