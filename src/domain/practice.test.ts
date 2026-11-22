import { describe, expect, it } from 'vitest';
import { filterQuestionsByType, isQuestionAnswerCorrect } from './practice';
import type { Question } from './question';

const question: Question = {
  id: 'test',
  sourceType: '1',
  type: 'multiple',
  stem: '请选择正确答案',
  options: [
    { id: 'A', text: '答案一' },
    { id: 'B', text: '答案二' },
  ],
  answers: ['A', 'B'],
  explanation: 'A 和 B 都正确',
  chapter: 1,
  categories: ['test'],
  licenseTypes: ['C1'],
  media: {},
};

describe('练习答题规则', () => {
  it('专项练习只包含所选题型', () => {
    const singleQuestion = { ...question, id: 'single', type: 'single' as const };
    const judgmentQuestion = { ...question, id: 'judgment', type: 'judgment' as const };

    expect(filterQuestionsByType([question, singleQuestion, judgmentQuestion], 'single')).toEqual([singleQuestion]);
    expect(filterQuestionsByType([question, singleQuestion, judgmentQuestion], 'judgment')).toEqual([judgmentQuestion]);
  });

  it('答案顺序不同但集合相同时仍应正确', () => {
    expect(isQuestionAnswerCorrect(question, ['B', 'A'])).toBe(true);
  });

  it('漏选或多选都应错误', () => {
    expect(isQuestionAnswerCorrect(question, ['A'])).toBe(false);
    expect(isQuestionAnswerCorrect(question, ['A', 'B', 'C'])).toBe(false);
  });
});
