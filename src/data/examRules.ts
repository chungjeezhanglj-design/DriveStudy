import type { LicenseType } from '../domain/question';

export interface ExamRule {
  questionCount: number;
  durationMinutes: number;
  passScore: number;
  maxScore: number;
  ruleStatus: 'pending-confirmation';
}

const defaultRule: ExamRule = {
  questionCount: 100,
  durationMinutes: 45,
  passScore: 90,
  maxScore: 100,
  ruleStatus: 'pending-confirmation',
};

export const examRules: Partial<Record<LicenseType, ExamRule>> = {
  C1: defaultRule,
  C2: defaultRule,
  A1: defaultRule,
  A2: defaultRule,
  B1: defaultRule,
  B2: defaultRule,
  D: defaultRule,
  E: defaultRule,
  F: defaultRule,
};

export function getExamRule(licenseType: LicenseType): ExamRule {
  return examRules[licenseType] ?? defaultRule;
}
