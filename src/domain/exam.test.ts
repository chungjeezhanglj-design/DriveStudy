import { describe, expect, it } from 'vitest';
import { calculateScore, isPassed } from './exam';

describe('考试规则', () => {
  const weights = { single: 1, multiple: 2, judgment: 1 };

  it('按题型分值累加成绩', () => {
    const score = calculateScore(
      [
        { isCorrect: true, questionType: 'single' },
        { isCorrect: true, questionType: 'multiple' },
        { isCorrect: false, questionType: 'judgment' },
      ],
      weights,
    );

    expect(score).toBe(3);
  });

  it('达到及格分时通过', () => {
    expect(isPassed(90, 90)).toBe(true);
    expect(isPassed(89, 90)).toBe(false);
  });
});
