import { describe, expect, it } from 'vitest';
import { quickProblem, shiftErrorsAfterRemove } from './fimSettings.ts';

describe('quickProblem', () => {
  it('catches empty, too long and duplicate entries', () => {
    expect(quickProblem('   ', [], 'linux', 255)).toBe('Enter a path');
    expect(quickProblem(`/${'a'.repeat(255)}`, [], 'linux', 255)).toMatch(/at most 255/);
    expect(quickProblem(' /opt/a ', ['/opt/a'], 'linux', 255)).toBe(
      'This path is already in the list',
    );
    // Linux paths differ by case; Windows ones don't.
    expect(quickProblem('/OPT/A', ['/opt/a'], 'linux', 255)).toBeNull();
    expect(quickProblem('c:\\tools', ['C:\\Tools'], 'windows', 255)).toBe(
      'This path is already in the list',
    );
  });
});

describe('shiftErrorsAfterRemove', () => {
  it("drops the removed entry's error and moves the ones below it up", () => {
    expect(
      shiftErrorsAfterRemove(
        {
          'linux.ignore.0': 'first',
          'linux.ignore.1': 'removed',
          'linux.ignore.2': 'third',
          'linux.ignore': 'list',
          'linux.watch.1': 'other list',
          'windows.ignore.2': 'other system',
        },
        'linux',
        'ignore',
        1,
      ),
    ).toEqual({
      'linux.ignore.0': 'first',
      'linux.ignore.1': 'third',
      'linux.watch.1': 'other list',
      'windows.ignore.2': 'other system',
    });
  });
});
