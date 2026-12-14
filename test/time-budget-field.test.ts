import { expect, it } from 'vitest';
import { budgetHoursProblem, minutesOf } from '../src/ui/time-budget';
import { validBudget } from '../src/time-budget';

it('reads hours like Task fleet and saves whole minutes', () => {
  expect(minutesOf('')).toBeUndefined();
  expect(minutesOf('0.1')).toBe(6);
  expect(minutesOf('1.5')).toBe(90);
  expect(minutesOf('72')).toBe(72 * 60);
  for (const value of ['0.1', '1.5', '72']) expect(validBudget(minutesOf(value))).toBe(true);
});

it('explains values outside 0.1 to 72 hours and saves nothing for them', () => {
  for (const value of ['0', '0.05', '73', 'abc', '-1']) {
    expect(budgetHoursProblem(value)).toBe('Enter a time budget from 0.1 to 72 hours, or leave it empty for no limit.');
    expect(minutesOf(value)).toBeUndefined();
  }
  expect(budgetHoursProblem('  ')).toBeUndefined();
});
