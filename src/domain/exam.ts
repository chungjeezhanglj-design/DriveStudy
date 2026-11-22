import type { LicenseType, QuestionType } from './question';

export interface ExamConfig {
  licenseType: LicenseType;
  questionCount: number;
  durationMinutes: number;
  passScore: number;
  maxScore: number;
  questionWeights: Record<QuestionType, number>;
  ruleStatus: 'confirmed' | 'pending-confirmation';
}

export function calculateScore(
  answers: ReadonlyArray<{ isCorrect: boolean; questionType: QuestionType }>,
  weights: Record<QuestionType, number>,
): number {
  return answers.reduce(
    (total, answer) => total + (answer.isCorrect ? weights[answer.questionType] : 0),
    0,
  );
}

export function isPassed(score: number, passScore: number): boolean {
  return score >= passScore;
}
