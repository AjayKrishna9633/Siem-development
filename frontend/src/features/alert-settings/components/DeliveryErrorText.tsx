import React from 'react';
import { NO_REASON_RECORDED, TECHNICAL_DETAIL_LABEL } from '../constants/delivery.ts';
import type { IDeliveryErrorExplanation } from '../types/alertSettings.types.ts';

interface IDeliveryErrorTextProps {
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}

// The plain cause and hint first; Telegram's own wording stays visible for support.
export const DeliveryErrorText: React.FC<IDeliveryErrorTextProps> = ({ error, explanation }) => {
  if (!explanation) {
    return <p className="break-words text-xs text-high">{error ?? NO_REASON_RECORDED}</p>;
  }
  return (
    <div className="space-y-0.5 break-words">
      <p className="text-sm font-medium text-high">{explanation.cause}</p>
      <p className="text-xs text-muted">{explanation.hint}</p>
      {error && (
        <p className="text-[11px] text-subtle">
          {TECHNICAL_DETAIL_LABEL}: {error}
        </p>
      )}
    </div>
  );
};
