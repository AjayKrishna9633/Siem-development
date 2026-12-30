import type { IRuleEventReader } from '../../interfaces/repositories/rule-evaluation.repository.interface.ts';
import type { IRuleHit } from '../../../domain/types/detection-rule.types.ts';

// Judges a rule on matches already read, as if it had never raised an alert: with its real alerts,
// matches would join those and the count come out too low. Nothing is looked back for either: the
// matches are the whole period, so it could only bring in what is too old or over the cap.
export const previewReader = (hits: IRuleHit[]): IRuleEventReader => ({
  readHits: () => Promise.resolve(hits),
  lookBack: () => Promise.resolve([]),
  openAlerts: () => Promise.resolve([]),
  lastClosed: () => Promise.resolve(new Map()),
});
