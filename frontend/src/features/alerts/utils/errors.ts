import axios from 'axios';
import { apiErrorMessage } from '@/lib/errors.ts';

const STALE = 'ALERT_CHANGED_ELSEWHERE';

export const isStale = (err: unknown): boolean =>
  axios.isAxiosError<{ code?: string }>(err) && err.response?.data?.code === STALE;

export const changeErrorMessage = (err: unknown): string =>
  isStale(err)
    ? 'Someone else changed this alert while you had it open. It now shows their change: check it, then try again.'
    : apiErrorMessage(err, 'The change could not be saved.');
