import { EVENT_QUERY_LIMITS } from '../constants/events.ts';
import { SAVED_HUNT_LIMITS } from '../constants/hunts.ts';
import { RuleSource } from '../enums/DetectionRule.ts';
import { HuntRange } from '../enums/HuntRange.ts';
import type { IRuleProblem } from '../types/detection-rule.types.ts';
import type { ISavedHuntContents } from '../types/saved-hunt.types.ts';
import { conditionProblems } from './rule-conditions.policy.ts';

const BAD_CHARACTER = 'The text has a character that is not allowed';

const textProblem = (text: string, min: number, max: number): string | null => {
  if (text.length < min || text.length > max) return `Use ${min} to ${max} characters`;
  // Postgres can't store it in text.
  return text.includes('\0') ? BAD_CHARACTER : null;
};

// Everything wrong with a hunt as it is about to be saved.
export const savedHuntProblems = (hunt: ISavedHuntContents): IRuleProblem[] => {
  const { MIN_SEARCH_LENGTH, MAX_SEARCH_LENGTH } = EVENT_QUERY_LIMITS;
  const problems: IRuleProblem[] = [];
  const name = textProblem(hunt.name.trim(), 1, SAVED_HUNT_LIMITS.NAME);
  if (name) problems.push({ path: ['name'], message: name });
  const q = hunt.q === null ? null : textProblem(hunt.q, MIN_SEARCH_LENGTH, MAX_SEARCH_LENGTH);
  if (q) problems.push({ path: ['q'], message: q });
  if (!Object.values(HuntRange).includes(hunt.range)) {
    problems.push({ path: ['range'], message: 'Choose one of the time ranges' });
  }
  return [...problems, ...conditionProblems(RuleSource.EVENTS, hunt.conditions)];
};

export interface IHuntAccess {
  see: boolean;
  // Change or delete it.
  edit: boolean;
  unshare: boolean;
}

// A private hunt is its owner's alone. People who curate the rules may also take a hunt off the
// team's list, which leaves it with its owner.
export const savedHuntAccess = (
  hunt: { ownerId: string; shared: boolean },
  viewer: { userId: string; canCurate: boolean },
): IHuntAccess => {
  const owns = hunt.ownerId === viewer.userId;
  return {
    see: owns || hunt.shared,
    edit: owns,
    unshare: owns || (hunt.shared && viewer.canCurate),
  };
};
