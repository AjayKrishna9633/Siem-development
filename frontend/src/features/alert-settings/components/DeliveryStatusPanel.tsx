import React from 'react';
import { Link } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { StatusBadge } from '@/components/ui/Badge.tsx';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import {
  CHANNEL_LABELS,
  HELD_HINT,
  HELD_LABEL,
  HEALTH_LABELS,
  HEALTH_TONES,
  LAST_TEST_LABEL,
} from '../constants/delivery.ts';
import { DeliveryErrorText } from './DeliveryErrorText.tsx';
import { ResendMissedButton } from './ResendMissedButton.tsx';
import type { IAlertChannelDelivery, IAlertDeliveryStatus } from '../types/alertSettings.types.ts';

interface IDeliveryStatusPanelProps {
  status: IAlertDeliveryStatus | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

const Stat: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <dt className="font-mono text-[10px] uppercase tracking-[0.5px] text-muted">{label}</dt>
    <dd className="text-sm text-ink">{children}</dd>
  </div>
);

// The last failed test already says why, so the same error isn't shown a second time below it.
const repeatsLastTest = (delivery: IAlertChannelDelivery): boolean =>
  delivery.lastTest !== null &&
  !delivery.lastTest.ok &&
  delivery.lastTest.error === delivery.lastError;

const ChannelCard: React.FC<{ delivery: IAlertChannelDelivery; onRefresh: () => void }> = ({
  delivery,
  onRefresh,
}) => (
  <li
    aria-label={CHANNEL_LABELS[delivery.channel]}
    className="space-y-3 rounded border border-line px-4 py-3"
  >
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm font-medium text-ink">{CHANNEL_LABELS[delivery.channel]}</span>
      <StatusBadge tone={HEALTH_TONES[delivery.health]} dot>
        {HEALTH_LABELS[delivery.health]}
      </StatusBadge>
    </div>
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label="Sent">{delivery.sent}</Stat>
      <Stat label="Failed">{delivery.failed}</Stat>
      <Stat label="Retrying">{delivery.retrying}</Stat>
      {delivery.held > 0 && (
        <Stat label={HELD_LABEL}>
          <span title={HELD_HINT}>{delivery.held}</span>
        </Stat>
      )}
      <Stat label="Last sent">
        {delivery.lastSentAt ? <RelativeTime value={delivery.lastSentAt} /> : 'Never'}
      </Stat>
    </dl>
    {delivery.lastTest && (
      <div className="text-xs text-muted">
        <span>{LAST_TEST_LABEL}: </span>
        <span className={delivery.lastTest.ok ? 'text-success' : 'text-high'}>
          {delivery.lastTest.ok ? 'sent' : 'failed'}
        </span>{' '}
        <RelativeTime value={delivery.lastTest.at} />
        {!delivery.lastTest.ok && (
          <DeliveryErrorText
            error={delivery.lastTest.error}
            explanation={delivery.lastTest.explanation}
          />
        )}
      </div>
    )}
    {delivery.health === 'failing' && !repeatsLastTest(delivery) && (
      <DeliveryErrorText error={delivery.lastError} explanation={delivery.explanation} />
    )}
    <ResendMissedButton delivery={delivery} onDone={onRefresh} />
  </li>
);

// What the outbox recorded, so a channel that stopped delivering is visible here.
export const DeliveryStatusPanel: React.FC<IDeliveryStatusPanelProps> = ({
  status,
  loading,
  error,
  onRefresh,
}) => (
  <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted">
        {status
          ? `Notifications from the last ${status.windowHours} hours.`
          : 'Whether notifications are reaching people.'}
      </p>
      <Button
        variant="outline"
        size="sm"
        icon={<RefreshCw className="size-3.5" />}
        disabled={loading}
        onClick={onRefresh}
      >
        Refresh
      </Button>
    </div>

    {error && (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-high">
        <span>{error}</span>
        <Button size="sm" variant="outline" onClick={onRefresh}>
          Try again
        </Button>
      </div>
    )}
    {loading && !status && <p className="font-mono text-xs text-muted">LOADING...</p>}

    {status && (
      <>
        <ul className="space-y-3" aria-label="Channel delivery">
          {status.channels.map((c) => (
            <ChannelCard key={c.channel} delivery={c} onRefresh={onRefresh} />
          ))}
        </ul>

        <div className="overflow-x-auto">
          <Table aria-label="Recent failed notifications" className="min-w-[40rem]">
            <THead>
              <tr>
                <Th>Channel</Th>
                <Th>Failed</Th>
                <Th>Attempts</Th>
                <Th>Reason</Th>
                <Th>Alert</Th>
              </tr>
            </THead>
            <tbody>
              {status.failures.length === 0 ? (
                <TableStatusRow colSpan={5}>No failed notifications.</TableStatusRow>
              ) : (
                status.failures.map((f) => (
                  <Tr key={f.id}>
                    <Td>{CHANNEL_LABELS[f.channel]}</Td>
                    <Td>
                      <RelativeTime value={f.failedAt} />
                    </Td>
                    <Td>{f.attempts}</Td>
                    <Td className="max-w-[24rem]">
                      <DeliveryErrorText error={f.error} explanation={f.explanation} />
                    </Td>
                    <Td>
                      <Link
                        to={`/alerts?alert=${f.alertId}`}
                        className="text-accent hover:underline"
                      >
                        Open alert
                      </Link>
                    </Td>
                  </Tr>
                ))
              )}
            </tbody>
          </Table>
        </div>
      </>
    )}
  </div>
);
