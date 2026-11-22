import type { Question, QuestionType } from './question';

export function isQuestionAnswerCorrect(question: Question, selectedIds: string[]): boolean {
  const selected = new Set(selectedIds);
  const answers = new Set(question.answers);

  if (selected.size !== answers.size) return false;
  return [...selected].every((answer) => answers.has(answer as Question['answers'][number]));
}

export function filterQuestionsByLicense(
  questions: Question[],
  licenseType: Question['licenseTypes'][number],
): Question[] {
  return questions.filter((question) => question.licenseTypes.includes(licenseType));
}

export function filterQuestionsByType(questions: Question[], questionType: QuestionType): Question[] {
  return questions.filter((question) => question.type === questionType);
}
