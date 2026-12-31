import type { IEventPage } from '../../types/use-case/event.types.ts';
import type { ISearchHuntInput } from '../../types/use-case/hunt.types.ts';

export interface ISearchHuntUseCase {
  execute(input: ISearchHuntInput): Promise<IEventPage>;
}
