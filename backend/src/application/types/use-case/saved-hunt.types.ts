import type { ISavedHuntContents } from '../../../domain/types/saved-hunt.types.ts';
import type { IActor } from './actor.types.ts';

export interface ISavedHunt extends ISavedHuntContents {
  id: string;
  owner: { id: string; name: string };
  createdAt: Date;
  updatedAt: Date;
}

export interface IListSavedHuntsInput {
  actor: IActor;
}

export interface ISaveHuntInput {
  actor: IActor;
  contents: ISavedHuntContents;
}

export interface ISavedHuntInput {
  actor: IActor;
  id: string;
}

export interface IUpdateSavedHuntInput extends ISavedHuntInput {
  contents: ISavedHuntContents;
}
