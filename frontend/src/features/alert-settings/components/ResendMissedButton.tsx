import React, { useState } from 'react';
import { RotateCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { apiErrorMessage } from '@/lib/errors.ts';
import { alertSettingsService } from '../api/alertSettingsApi.ts';
import { CHANNEL_LABELS } from '../constants/delivery.ts';
import {
  RESEND_CONFIRM,
  RESEND_FAILED,
  RESEND_NEEDS_TEST,
  RESEND_TITLE,
  resendBody,
  resendDone,
  resendLabel,
} from '../constants/resend.ts';
import type { IAlertChannelDelivery } from '../types/alertSettings.types.ts';

interface IResendMissedButtonProps {
  delivery: IAlertChannelDelivery;
  onDone: () => void;
}

// Once a channel works again: queues the recent new-alert notices it missed, for alerts still open.
export const ResendMissedButton: React.FC<IResendMissedButtonProps> = ({ delivery, onDone }) => {
  const [confirming, setConfirming] = useState(false);
  const { willSend, open, closed } = delivery.resendable;
  if (delivery.health === 'off' || open === 0) return null;

  const channel = CHANNEL_LABELS[delivery.channel];
  const failing = delivery.health === 'failing';

  const send = async () => {
    try {
      const result = await alertSettingsService.resendMissed(delivery.channel);
      toast.success(resendDone(channel, result.queued));
      onDone();
    } catch (err) {
      toast.error(apiErrorMessage(err, RESEND_FAILED));
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="space-y-1">
      <Button
        size="sm"
        variant="outline"
        icon={<RotateCw className="size-3.5" />}
        disabled={failing}
        onClick={() => setConfirming(true)}
      >
        {resendLabel(willSend, open)}
      </Button>
      {failing && <p className="text-xs text-muted">{RESEND_NEEDS_TEST}</p>}
      {confirming && (
        <ConfirmDialog
          title={`${RESEND_TITLE} to ${channel}`}
          tone="primary"
          confirmLabel={RESEND_CONFIRM}
          onConfirm={send}
          onCancel={() => setConfirming(false)}
        >
          {resendBody(channel, willSend, closed)}
        </ConfirmDialog>
      )}
    </div>
  );
};
