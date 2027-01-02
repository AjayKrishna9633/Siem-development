import type {
  IListSavedHuntsInput,
  ISavedHunt,
  ISavedHuntInput,
  ISaveHuntInput,
  IUpdateSavedHuntInput,
} from '../../types/use-case/saved-hunt.types.ts';

export interface IListSavedHuntsUseCase {
  execute(input: IListSavedHuntsInput): Promise<ISavedHunt[]>;
}

export interface ISaveHuntUseCase {
  execute(input: ISaveHuntInput): Promise<ISavedHunt>;
}

export interface IUpdateSavedHuntUseCase {
  execute(input: IUpdateSavedHuntInput): Promise<ISavedHunt>;
}

export interface IUnshareSavedHuntUseCase {
  execute(input: ISavedHuntInput): Promise<void>;
}

export interface IDeleteSavedHuntUseCase {
  execute(input: ISavedHuntInput): Promise<void>;
}
