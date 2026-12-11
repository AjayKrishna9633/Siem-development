import type { IActor } from '../../../types/use-case/actor.types.ts';
import type { FimExtras } from '../../../../domain/types/fim-settings.types.ts';

export interface IFimSettingsActorInput {
  actor: IActor;
}

export interface IUpdateFimSettingsInput {
  actor: IActor;
  // The whole set: entries not listed are removed.
  extras: FimExtras;
  // The version the administrator read; refused if someone saved since.
  expectedVersion: number;
}
