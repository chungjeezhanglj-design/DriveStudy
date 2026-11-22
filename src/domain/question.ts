export type LicenseType =
  | 'C1'
  | 'C2'
  | 'C3'
  | 'C4'
  | 'C5'
  | 'A1'
  | 'A2'
  | 'A3'
  | 'B1'
  | 'B2'
  | 'D'
  | 'E'
  | 'F';

export type QuestionType = 'single' | 'multiple' | 'judgment';

export interface QuestionOption {
  id: 'A' | 'B' | 'C' | 'D';
  text: string;
  image?: string;
}

export interface QuestionMedia {
  stemImage?: string;
  narrationAudio?: string;
  explanationAudio?: string;
}

export interface Question {
  id: string;
  sourceType: string;
  type: QuestionType;
  stem: string;
  options: QuestionOption[];
  answers: Array<'A' | 'B' | 'C' | 'D' | '对' | '错'>;
  explanation: string;
  chapter: number;
  categories: string[];
  licenseTypes: LicenseType[];
  media: QuestionMedia;
}

