import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import questionDataUrl from './data/questions.json?url';
import { filterQuestionsByLicense, filterQuestionsByType, isQuestionAnswerCorrect } from './domain/practice';
import type { LicenseType, Question, QuestionType } from './domain/question';
import { getExamRule } from './data/examRules';
import './App.css';

const STORAGE_KEY = 'drive-study-progress-v1';
const licenseTypes: LicenseType[] = ['C1', 'C2', 'A1', 'A2', 'B1', 'B2', 'D', 'E', 'F'];

interface Progress {
  licenseType: LicenseType;
  currentIndex: number;
  favoriteIds: string[];
  wrongIds: string[];
}

interface PracticeSettings {
  autoNextOnCorrect: boolean;
  autoReadQuestion: boolean;
  autoPlayExplanation: boolean;
}

const SETTINGS_KEY = 'drive-study-settings-v1';

function loadSettings(): PracticeSettings {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as Partial<PracticeSettings>;
      return {
        autoNextOnCorrect: typeof parsed.autoNextOnCorrect === 'boolean' ? parsed.autoNextOnCorrect : true,
        autoReadQuestion: typeof parsed.autoReadQuestion === 'boolean' ? parsed.autoReadQuestion : false,
        autoPlayExplanation: typeof parsed.autoPlayExplanation === 'boolean' ? parsed.autoPlayExplanation : false,
      };
    }
  } catch {
    // Browser storage may be unavailable in private or restricted contexts.
  }

  return {
    autoNextOnCorrect: true,
    autoReadQuestion: false,
    autoPlayExplanation: false,
  };
}

function AudioPlayer({
  src,
  label,
  autoPlay,
  playKey,
  speechText,
  onAutoPlayComplete,
  stopPlayback = false,
}: {
  src?: string;
  label: string;
  autoPlay: boolean;
  playKey: string;
  speechText?: string;
  onAutoPlayComplete?: () => void;
  stopPlayback?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playbackMessage, setPlaybackMessage] = useState('');
  useLayoutEffect(() => {
    if (stopPlayback) audioRef.current?.pause();
  }, [stopPlayback]);

  const speakText = useCallback((text: string, onComplete?: () => void) => {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      setPlaybackMessage('当前浏览器不支持语音朗读。');
      onComplete?.();
      return;
    }

    const speech = window.speechSynthesis;
    speech.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-CN';
    const chineseVoice = speech.getVoices().find((voice) => /^zh(-|_)/i.test(voice.lang));
    if (chineseVoice) utterance.voice = chineseVoice;
    utterance.onstart = () => setPlaybackMessage('正在朗读讲解…');
    utterance.onend = () => {
      setPlaybackMessage('');
      onComplete?.();
    };
    utterance.onerror = (event) => {
      if (event.error === 'canceled' || event.error === 'interrupted') return;
      setPlaybackMessage(
        event.error === 'not-allowed'
          ? '浏览器阻止了自动朗读，请点击“朗读讲解”尝试。'
          : '语音朗读失败，请检查浏览器或系统语音服务。',
      );
      onComplete?.();
    };
    speech.speak(utterance);
  }, []);

  useEffect(() => {
    setPlaybackMessage('');
    const audio = audioRef.current;

    if (src) {
      if (!audio) return;
      if (!autoPlay || stopPlayback) {
        if (stopPlayback) audio.pause();
        return () => audio.pause();
      }

      let active = true;
      void audio.play().catch((error: unknown) => {
        if (!active || (error instanceof DOMException && error.name === 'AbortError')) return;
        setPlaybackMessage('无法自动播放，请使用播放器手动播放。');
        onAutoPlayComplete?.();
      });

      return () => {
        active = false;
        audio.pause();
      };
    }

    if (!speechText?.trim()) return;
    if (autoPlay) speakText(speechText, onAutoPlayComplete);
    return () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, [autoPlay, onAutoPlayComplete, playKey, speakText, speechText, src, stopPlayback]);

  if (!src && !speechText?.trim()) return null;

  return (
    <div className="audio-row">
      <span>{label}</span>
      <div>
        {src ? (
          <audio
            ref={audioRef}
            controls
            preload="none"
            src={src}
            onEnded={onAutoPlayComplete}
            onError={() => {
              setPlaybackMessage('讲解音频播放失败。');
              onAutoPlayComplete?.();
            }}
          />
        ) : (
          <button
            type="button"
            className="speech-play-button"
            onClick={() => speakText(speechText?.trim() ?? '', onAutoPlayComplete)}
          >
            朗读讲解
          </button>
        )}
        {playbackMessage && <small role="status">{playbackMessage}</small>}
      </div>
    </div>
  );
}

interface ExamResult {
  score: number;
  passScore: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  elapsedSeconds: number;
  reason: 'submitted' | 'timeout';
}

interface ExamHistoryRecord {
  id: string;
  licenseType: LicenseType;
  score: number;
  passScore: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  elapsedSeconds: number;
  reason: 'submitted' | 'timeout';
  createdAt: string;
}

const EXAM_HISTORY_KEY = 'drive-study-exam-history-v1';

function loadExamHistory(): ExamHistoryRecord[] {
  try {
    const stored = localStorage.getItem(EXAM_HISTORY_KEY);
    if (stored) return JSON.parse(stored) as ExamHistoryRecord[];
  } catch {
    // Browser storage may be unavailable in private or restricted contexts.
  }
  return [];
}

type PracticeList = 'sequence' | 'random' | 'wrong' | 'favorite' | 'special';
const questionTypeOptions: Array<{ type: QuestionType; label: string }> = [
  { type: 'single', label: '单选题' },
  { type: 'multiple', label: '多选题' },
  { type: 'judgment', label: '判断题' },
];

function PracticeNavigation({
  mode,
  practiceMode,
  specialQuestionType,
  wrongCount,
  favoriteCount,
  onSelectPractice,
  onSelectRandom,
  onSelectExam,
}: {
  mode: 'practice' | 'exam';
  practiceMode: PracticeList;
  specialQuestionType: QuestionType;
  wrongCount: number;
  favoriteCount: number;
  onSelectPractice: (list: Exclude<PracticeList, 'random'>) => void;
  onSelectRandom: () => void;
  onSelectExam: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const selectedLabel = mode === 'exam'
    ? '模拟考试'
    : {
        sequence: '顺序练习',
        random: '随机练习',
        wrong: '错题本',
        favorite: '收藏夹',
        special: `专项练习 · ${questionTypeOptions.find((option) => option.type === specialQuestionType)?.label}`,
      }[practiceMode];

  function choose(action: () => void) {
    action();
    setIsOpen(false);
  }

  return (
    <nav
      className={`main-nav${isOpen ? ' is-open' : ''}`}
      aria-label="练习导航"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setIsOpen(false);
      }}
    >
      <button
        type="button"
        className="nav-menu-toggle"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        <span>{selectedLabel}</span>
        <span className="nav-chevron" aria-hidden="true">{isOpen ? '▲' : '▼'}</span>
      </button>
      <div className="nav-items" role="menu">
        <button type="button" className={mode === 'practice' && practiceMode === 'sequence' ? 'active' : ''} onClick={() => choose(() => onSelectPractice('sequence'))} role="menuitem">顺序练习</button>
        <button type="button" className={mode === 'practice' && practiceMode === 'random' ? 'active' : ''} onClick={() => choose(onSelectRandom)} role="menuitem">随机练习</button>
        <button type="button" className={mode === 'practice' && practiceMode === 'wrong' ? 'active' : ''} onClick={() => choose(() => onSelectPractice('wrong'))} role="menuitem">错题本 <span className="nav-count">{wrongCount}</span></button>
        <button type="button" className={mode === 'practice' && practiceMode === 'favorite' ? 'active' : ''} onClick={() => choose(() => onSelectPractice('favorite'))} role="menuitem">收藏夹 <span className="nav-count">{favoriteCount}</span></button>
        <button type="button" className={mode === 'practice' && practiceMode === 'special' ? 'active' : ''} onClick={() => choose(() => onSelectPractice('special'))} role="menuitem">专项练习</button>
        <button type="button" className={mode === 'exam' ? 'active' : ''} onClick={() => choose(onSelectExam)} role="menuitem">模拟考试</button>
      </div>
    </nav>
  );
}

function SpecialPracticePicker({
  selectedType,
  counts,
  onSelect,
}: {
  selectedType: QuestionType;
  counts: Record<QuestionType, number>;
  onSelect: (questionType: QuestionType) => void;
}) {
  return (
    <section className="special-practice-picker" aria-label="专项练习题型">
      <div>
        <strong>选择练习题型</strong>
        <span>仅练习当前驾照类型对应的题目</span>
      </div>
      <div className="special-practice-options" role="group" aria-label="选择专项题型">
        {questionTypeOptions.map(({ type, label }) => (
          <button
            key={type}
            type="button"
            className={selectedType === type ? 'active' : ''}
            aria-pressed={selectedType === type}
            disabled={counts[type] === 0}
            onClick={() => onSelect(type)}
          >
            <span>{label}</span>
            <small>{counts[type]} 题</small>
          </button>
        ))}
      </div>
    </section>
  );
}

function ExamScreen({
  questions,
  licenseType,
  autoReadQuestion,
  onExit,
  onWrongRecorded,
  onExamRecorded,
  onReviewWrong,
}: {
  questions: Question[];
  licenseType: LicenseType;
  autoReadQuestion: boolean;
  onExit: () => void;
  onWrongRecorded: (wrongIds: string[]) => void;
  onExamRecorded: (record: ExamHistoryRecord) => void;
  onReviewWrong: () => void;
}) {
  const examRule = getExamRule(licenseType);
  const durationMinutes = examRule.durationMinutes;
  const passScore = examRule.passScore;
  const examQuestions = useMemo(() => {
    const pool = [...questions];
    for (let index = pool.length - 1; index > 0; index -= 1) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [pool[index], pool[randomIndex]] = [pool[randomIndex], pool[index]];
    }
    return pool.slice(0, Math.min(examRule.questionCount, pool.length));
  }, [questions]);

  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [markedIds, setMarkedIds] = useState<string[]>([]);
  const [deadline, setDeadline] = useState(() => Date.now() + durationMinutes * 60 * 1000);
  const [remainingSeconds, setRemainingSeconds] = useState(durationMinutes * 60);
  const [result, setResult] = useState<ExamResult | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setRemainingSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  useEffect(() => {
    if (remainingSeconds !== 0 || result) return;

    let correctCount = 0;
    const wrongIds: string[] = [];
    examQuestions.forEach((question) => {
      if (isQuestionAnswerCorrect(question, answers[question.id] ?? [])) {
        correctCount += 1;
      } else {
        wrongIds.push(question.id);
      }
    });
    const unansweredCount = examQuestions.filter((question) => !(answers[question.id]?.length)).length;
    const timeoutResult: ExamResult = {
      score: correctCount,
      passScore,
      correctCount,
      wrongCount: examQuestions.length - unansweredCount - correctCount,
      unansweredCount,
      elapsedSeconds: durationMinutes * 60,
      reason: 'timeout',
    };
    setResult(timeoutResult);
    onWrongRecorded(wrongIds);
    onExamRecorded({
      id: crypto.randomUUID(),
      licenseType,
      ...timeoutResult,
      createdAt: new Date().toISOString(),
    });
  }, [answers, examQuestions, remainingSeconds, result, durationMinutes, passScore, licenseType, onWrongRecorded, onExamRecorded]);

  if (examQuestions.length === 0) {
    return <main className="empty-state">当前驾照类型暂无题目，无法开始模拟考试。</main>;
  }

  function submitExam(reason: ExamResult['reason']) {
    let correctCount = 0;
    const wrongIds: string[] = [];
    examQuestions.forEach((question) => {
      if (isQuestionAnswerCorrect(question, answers[question.id] ?? [])) {
        correctCount += 1;
      } else {
        wrongIds.push(question.id);
      }
    });
    const unansweredCount = examQuestions.filter((question) => !(answers[question.id]?.length)).length;
    const examResult: ExamResult = {
      score: correctCount,
      passScore,
      correctCount,
      wrongCount: examQuestions.length - unansweredCount - correctCount,
      unansweredCount,
      elapsedSeconds: durationMinutes * 60 - remainingSeconds,
      reason,
    };
    setResult(examResult);
    onWrongRecorded(wrongIds);
    onExamRecorded({
      id: crypto.randomUUID(),
      licenseType,
      ...examResult,
      createdAt: new Date().toISOString(),
    });
  }

  function toggleAnswer(optionId: string) {
    if (result) return;
    const question = examQuestions[currentIndex];
    setAnswers((current) => {
      const selected = current[question.id] ?? [];
      if (question.type === 'single' || question.type === 'judgment') {
        return { ...current, [question.id]: [optionId] };
      }
      const next = selected.includes(optionId)
        ? selected.filter((id) => id !== optionId)
        : [...selected, optionId];
      return { ...current, [question.id]: next };
    });
  }

  function restartExam() {
    setAnswers({});
    setMarkedIds([]);
    setCurrentIndex(0);
    setDeadline(Date.now() + durationMinutes * 60 * 1000);
    setRemainingSeconds(durationMinutes * 60);
    setResult(null);
  }

  if (result) {
    const passed = result.score >= result.passScore;
    return (
      <section className="exam-result">
        <div className={passed ? 'result-heading passed' : 'result-heading failed'}>
          <p>{result.reason === 'timeout' ? '考试时间到，已自动交卷' : '考试已交卷'}</p>
          <h2>{passed ? '恭喜通过模拟考试' : '继续练习，再试一次'}</h2>
          <strong>{result.score} 分</strong>
        </div>
        <dl className="result-grid">
          <div><dt>及格分</dt><dd>{result.passScore}</dd></div>
          <div><dt>答对</dt><dd>{result.correctCount}</dd></div>
          <div><dt>答错</dt><dd>{result.wrongCount}</dd></div>
          <div><dt>未答</dt><dd>{result.unansweredCount}</dd></div>
        </dl>
        <div className="result-actions">
          <button type="button" className="secondary-button" onClick={onExit}>返回练习</button>
          {result.wrongCount + result.unansweredCount > 0 && (
            <button type="button" onClick={onReviewWrong}>查看错题本</button>
          )}
          <button type="button" onClick={restartExam}>重新考试</button>
        </div>
      </section>
    );
  }

  const question = examQuestions[currentIndex];
  const selectedIds = answers[question.id] ?? [];
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;

  return (
    <section className="exam-layout">
      <div className="exam-main">
        <div className="exam-status">
          <span>驾驶证：{licenseType}</span>
          <strong className={remainingSeconds <= 300 ? 'time warning' : 'time'}>
            剩余 {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
          </strong>
        </div>
        <article className="question-card">
          <div className="question-heading">
            <span className="question-kind">第 {currentIndex + 1} 题</span>
            <button
              type="button"
              className={markedIds.includes(question.id) ? 'favorite active' : 'favorite'}
              onClick={() => setMarkedIds((current) =>
                current.includes(question.id)
                  ? current.filter((id) => id !== question.id)
                  : [...current, question.id],
              )}
            >
              {markedIds.includes(question.id) ? '⚑ 已标记' : '⚐ 标记'}
            </button>
          </div>
          <h2>{question.stem}</h2>
          {question.media.stemImage && (
            <img className="question-image" src={question.media.stemImage} alt="题目配图" />
          )}
          <AudioPlayer
            src={question.media.narrationAudio}
            label="题目朗读"
            autoPlay={autoReadQuestion}
            playKey={question.id}
          />
          <div className="options" role="group" aria-label="考试答案选项">
            {question.options.length > 0 ? question.options.map((option) => (
              <button
                key={option.id}
                type="button"
                className={selectedIds.includes(option.id) ? 'option selected' : 'option'}
                onClick={() => toggleAnswer(option.id)}
                aria-pressed={selectedIds.includes(option.id)}
              >
                <span className="option-id">{option.id}</span>
                <span>{option.text.replace(/^[A-D]:\s*/, '')}</span>
              </button>
            )) : (
              <div className="judgment-options">
                {['对', '错'].map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={selectedIds.includes(option) ? 'option selected' : 'option'}
                    onClick={() => toggleAnswer(option)}
                    aria-pressed={selectedIds.includes(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            )}
          </div>
        </article>
        <div className="exam-navigation">
          <button type="button" onClick={() => setCurrentIndex((index) => Math.max(0, index - 1))} disabled={currentIndex === 0}>上一题</button>
          <button type="button" onClick={() => setCurrentIndex((index) => Math.min(examQuestions.length - 1, index + 1))} disabled={currentIndex === examQuestions.length - 1}>下一题</button>
        </div>
      </div>

      <aside className="exam-sidebar">
        <div className="exam-submit-info">
          <strong>{Object.keys(answers).length} / {examQuestions.length}</strong>
          <span>已作答题目</span>
        </div>
        <div className="question-grid" aria-label="考试题目导航">
          {examQuestions.map((item, index) => (
            <button
              type="button"
              key={item.id}
              className={[
                index === currentIndex ? 'current' : '',
                answers[item.id]?.length ? 'answered' : '',
                markedIds.includes(item.id) ? 'marked' : '',
              ].filter(Boolean).join(' ')}
              onClick={() => setCurrentIndex(index)}
            >
              {index + 1}
            </button>
          ))}
        </div>
        <button type="button" className="submit-exam" onClick={() => submitExam('submitted')}>交卷</button>
      </aside>
    </section>
  );
}

function loadProgress(): Progress {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored) as Progress;
  } catch {
    // Browser storage may be unavailable in private or restricted contexts.
  }

  return {
    licenseType: 'C1',
    currentIndex: 0,
    favoriteIds: [],
    wrongIds: [],
  };
}

function App() {
  const [progress, setProgress] = useState<Progress>(loadProgress);
  const [settings, setSettings] = useState<PracticeSettings>(loadSettings);
  const [examHistory, setExamHistory] = useState<ExamHistoryRecord[]>(loadExamHistory);
  const [questionData, setQuestionData] = useState<Question[]>([]);
  const [questionBankStatus, setQuestionBankStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [questionBankError, setQuestionBankError] = useState('');
  const [questionBankRetry, setQuestionBankRetry] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [mode, setMode] = useState<'practice' | 'exam'>('practice');
  const [practiceMode, setPracticeMode] = useState<PracticeList>('sequence');
  const [specialQuestionType, setSpecialQuestionType] = useState<QuestionType>('single');
  const [specialIndex, setSpecialIndex] = useState(0);
  const [wrongIndex, setWrongIndex] = useState(0);
  const [favoriteIndex, setFavoriteIndex] = useState(0);
  const [randomQuestions, setRandomQuestions] = useState<Question[]>([]);
  const [randomIndex, setRandomIndex] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showResult, setShowResult] = useState(false);
  const autoNextTimerRef = useRef<number | null>(null);
  const waitingForExplanationRef = useRef(false);

  useEffect(() => {
    let active = true;
    fetch(questionDataUrl)
      .then(async (response) => {
        if (!response.ok) throw new Error(`题库请求失败（${response.status}）`);
        const data: unknown = await response.json();
        if (!Array.isArray(data)) throw new Error('题库文件格式无效');
        return data as Question[];
      })
      .then((data) => {
        if (!active) return;
        setQuestionData(data);
        setQuestionBankStatus('ready');
      })
      .catch((error: unknown) => {
        if (!active) return;
        setQuestionBankError(error instanceof Error ? error.message : '未知错误');
        setQuestionBankStatus('error');
      });

    return () => {
      active = false;
    };
  }, [questionBankRetry]);

  const questions = useMemo(
    () => filterQuestionsByLicense(questionData, progress.licenseType),
    [progress.licenseType, questionData],
  );

  const practiceQuestions = useMemo(() => {
    if (practiceMode === 'wrong') {
      return questions.filter((question) => progress.wrongIds.includes(question.id));
    }
    if (practiceMode === 'favorite') {
      return questions.filter((question) => progress.favoriteIds.includes(question.id));
    }
    if (practiceMode === 'random') {
      return randomQuestions;
    }
    if (practiceMode === 'special') {
      return filterQuestionsByType(questions, specialQuestionType);
    }
    return questions;
  }, [practiceMode, progress.favoriteIds, progress.wrongIds, questions, randomQuestions, specialQuestionType]);

  const requestedIndex = practiceMode === 'random'
    ? randomIndex
    : practiceMode === 'special'
      ? specialIndex
      : practiceMode === 'wrong'
        ? wrongIndex
        : practiceMode === 'favorite'
          ? favoriteIndex
          : progress.currentIndex;
  const activeIndex = practiceQuestions.length === 0
    ? 0
    : Math.min(requestedIndex, practiceQuestions.length - 1);
  const currentQuestion = practiceQuestions[Math.min(activeIndex, practiceQuestions.length - 1)];
  const isFavorite = currentQuestion ? progress.favoriteIds.includes(currentQuestion.id) : false;
  const hasExplanationAudio = useMemo(
    () => questionData.some((question) => question.media.explanationAudio),
    [questionData],
  );
  const specialQuestionCounts = useMemo(() => {
    const counts: Record<QuestionType, number> = { single: 0, multiple: 0, judgment: 0 };
    for (const question of questions) counts[question.type] += 1;
    return counts;
  }, [questions]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  }, [progress]);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    localStorage.setItem(EXAM_HISTORY_KEY, JSON.stringify(examHistory));
  }, [examHistory]);

  const cancelAutoNext = useCallback(() => {
    waitingForExplanationRef.current = false;
    if (autoNextTimerRef.current !== null) {
      window.clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
  }, []);

  const advanceToNextQuestion = useCallback(() => {
    if (activeIndex >= practiceQuestions.length - 1) return;
    if (practiceMode === 'random') {
      setRandomIndex((index) => Math.min(index + 1, practiceQuestions.length - 1));
    } else if (practiceMode === 'special') {
      setSpecialIndex((index) => Math.min(index + 1, practiceQuestions.length - 1));
    } else if (practiceMode === 'wrong') {
      setWrongIndex(activeIndex + 1);
    } else if (practiceMode === 'favorite') {
      setFavoriteIndex(activeIndex + 1);
    } else {
      setProgress((current) => ({
        ...current,
        currentIndex: Math.min(current.currentIndex + 1, practiceQuestions.length - 1),
      }));
    }
  }, [activeIndex, practiceMode, practiceQuestions.length]);

  const scheduleAutoNext = useCallback(() => {
    if (autoNextTimerRef.current !== null) window.clearTimeout(autoNextTimerRef.current);
    autoNextTimerRef.current = window.setTimeout(() => {
      autoNextTimerRef.current = null;
      advanceToNextQuestion();
    }, 900);
  }, [advanceToNextQuestion]);

  const finishExplanationPlayback = useCallback(() => {
    if (!waitingForExplanationRef.current) return;
    waitingForExplanationRef.current = false;
    scheduleAutoNext();
  }, [scheduleAutoNext]);

  useEffect(() => () => cancelAutoNext(), [cancelAutoNext]);

  useEffect(() => {
    if (settings.autoPlayExplanation || !waitingForExplanationRef.current) return;
    waitingForExplanationRef.current = false;
    scheduleAutoNext();
  }, [scheduleAutoNext, settings.autoPlayExplanation]);

  useEffect(() => {
    setSelectedIds([]);
    setShowResult(false);
  }, [progress.currentIndex, progress.licenseType, practiceMode, randomIndex, specialIndex, specialQuestionType]);

  if (questionBankStatus === 'loading') {
    return (
      <main className="study-shell">
        <section className="empty-state-card" role="status">正在加载题库…</section>
      </main>
    );
  }

  if (questionBankStatus === 'error') {
    return (
      <main className="study-shell">
        <section className="empty-state-card question-bank-error" role="alert">
          <div>
            <strong>题库加载失败</strong>
            <p>{questionBankError}</p>
            <button
              type="button"
              onClick={() => {
                setQuestionBankError('');
                setQuestionBankStatus('loading');
                setQuestionBankRetry((retry) => retry + 1);
              }}
            >
              重试
            </button>
          </div>
        </section>
      </main>
    );
  }

  function chooseLicense(licenseType: LicenseType) {
    cancelAutoNext();
    setProgress((current) => ({ ...current, licenseType, currentIndex: 0 }));
    setSpecialIndex(0);
  }

  function startRandomPractice() {
    cancelAutoNext();
    const pool = [...questions];
    for (let index = pool.length - 1; index > 0; index -= 1) {
      const randomIndexValue = Math.floor(Math.random() * (index + 1));
      [pool[index], pool[randomIndexValue]] = [pool[randomIndexValue], pool[index]];
    }
    setRandomQuestions(pool.slice(0, Math.min(100, pool.length)));
    setRandomIndex(0);
    setPracticeMode('random');
    setMode('practice');
  }

  function showPracticeList(list: Exclude<PracticeList, 'random'>) {
    cancelAutoNext();
    if (list === 'special') setSpecialIndex(0);
    if (list === 'wrong') setWrongIndex(0);
    if (list === 'favorite') setFavoriteIndex(0);
    setPracticeMode(list);
    setMode('practice');
  }

  function chooseSpecialQuestionType(questionType: QuestionType) {
    cancelAutoNext();
    setSpecialQuestionType(questionType);
    setSpecialIndex(0);
    setSelectedIds([]);
    setShowResult(false);
    setPracticeMode('special');
    setMode('practice');
  }

  function toggleOption(optionId: string) {
    if (showResult || !currentQuestion) return;

    setSelectedIds((current) => {
      if (currentQuestion.type === 'single' || currentQuestion.type === 'judgment') {
        return [optionId];
      }
      return current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId];
    });
  }

  function submitAnswer() {
    if (!currentQuestion || selectedIds.length === 0) return;
    cancelAutoNext();
    setShowResult(true);

    const answerIsCorrect = isQuestionAnswerCorrect(currentQuestion, selectedIds);
    if (!answerIsCorrect) {
      setProgress((current) => ({
        ...current,
        wrongIds: current.wrongIds.includes(currentQuestion.id)
          ? current.wrongIds
          : [...current.wrongIds, currentQuestion.id],
      }));
    } else if (settings.autoNextOnCorrect && activeIndex < practiceQuestions.length - 1) {
      const hasExplanation = Boolean(currentQuestion.media.explanationAudio || currentQuestion.explanation.trim());
      if (settings.autoPlayExplanation && hasExplanation) {
        waitingForExplanationRef.current = true;
      } else {
        scheduleAutoNext();
      }
    }
  }

  function moveQuestion(offset: number) {
    cancelAutoNext();
    if (practiceMode === 'random') {
      setRandomIndex((index) => Math.max(0, Math.min(index + offset, practiceQuestions.length - 1)));
      return;
    }
    if (practiceMode === 'special') {
      setSpecialIndex((index) => Math.max(0, Math.min(index + offset, practiceQuestions.length - 1)));
      return;
    }
    if (practiceMode === 'wrong') {
      setWrongIndex(Math.max(0, Math.min(activeIndex + offset, practiceQuestions.length - 1)));
      return;
    }
    if (practiceMode === 'favorite') {
      setFavoriteIndex(Math.max(0, Math.min(activeIndex + offset, practiceQuestions.length - 1)));
      return;
    }
    setProgress((current) => ({
      ...current,
      currentIndex: Math.max(0, Math.min(currentIndexForOffset(current.currentIndex, offset), practiceQuestions.length - 1)),
    }));
  }

  function currentIndexForOffset(currentIndex: number, offset: number) {
    return currentIndex + offset;
  }

  function toggleFavorite() {
    if (!currentQuestion) return;
    setProgress((current) => ({
      ...current,
      favoriteIds: current.favoriteIds.includes(currentQuestion.id)
        ? current.favoriteIds.filter((id) => id !== currentQuestion.id)
        : [...current.favoriteIds, currentQuestion.id],
    }));
  }

  function clearLearningData() {
    const confirmed = window.confirm('确定清空本地练习进度、错题、收藏和考试记录吗？此操作无法撤销。');
    if (!confirmed) return;

    cancelAutoNext();
    setProgress((current) => ({
      ...current,
      currentIndex: 0,
      favoriteIds: [],
      wrongIds: [],
    }));
    setExamHistory([]);
    setPracticeMode('sequence');
    setRandomQuestions([]);
    setRandomIndex(0);
    setSpecialIndex(0);
    setSelectedIds([]);
    setShowResult(false);
    setMode('practice');
    setShowSettings(false);
  }

  function startExam() {
    cancelAutoNext();
    setMode('exam');
  }

  if (!currentQuestion) {
    return (
      <main className="study-shell">
        <header className="top-bar">
          <div>
            <p className="eyebrow">驾驶员学习系统</p>
            <h1>驾考通</h1>
          </div>
          <PracticeNavigation
            mode={mode}
            practiceMode={practiceMode}
            specialQuestionType={specialQuestionType}
            wrongCount={progress.wrongIds.length}
            favoriteCount={progress.favoriteIds.length}
            onSelectPractice={showPracticeList}
            onSelectRandom={startRandomPractice}
            onSelectExam={startExam}
          />
          <div className={`top-actions${showSettings ? ' settings-open' : ''}`}>
            <button
              type="button"
              className="settings-button"
              onClick={() => setShowSettings((current) => !current)}
              aria-expanded={showSettings}
              aria-controls="practice-settings"
            >
              设置
            </button>
          </div>
        </header>
        {showSettings && (
          <>
            <button type="button" className="settings-backdrop" aria-label="关闭设置" onClick={() => setShowSettings(false)} />
          <section className="settings-panel" id="practice-settings" aria-label="练习设置">
            <div className="settings-panel-header">
              <h2>设置</h2>
              <button type="button" className="settings-close" onClick={() => setShowSettings(false)}>关闭</button>
            </div>
            <label className="setting-select">
              <span>驾照类型</span>
              <select
                value={progress.licenseType}
                onChange={(event) => chooseLicense(event.target.value as LicenseType)}
              >
                {licenseTypes.map((license) => (
                  <option key={license} value={license}>{license}</option>
                ))}
              </select>
            </label>
            <label className="setting-toggle">
              <span>
                <strong>答对自动下一题</strong>
                <small>答对后等待 0.9 秒自动进入下一题</small>
              </span>
              <input
                type="checkbox"
                checked={settings.autoNextOnCorrect}
                onChange={(event) => setSettings((current) => ({ ...current, autoNextOnCorrect: event.target.checked }))}
              />
            </label>
            <label className="setting-toggle">
              <span>
                <strong>自动阅读题目</strong>
                <small>切换题目时自动播放题目朗读</small>
              </span>
              <input
                type="checkbox"
                checked={settings.autoReadQuestion}
                onChange={(event) => setSettings((current) => ({ ...current, autoReadQuestion: event.target.checked }))}
              />
            </label>
            <label className="setting-toggle">
              <span>
                <strong>自动播放讲解</strong>
                <small>
                  {hasExplanationAudio
                    ? '答题后自动播放讲解音频；没有音频时朗读解析文字'
                    : '答题后使用浏览器语音自动朗读解析文字'}
                </small>
              </span>
              <input
                type="checkbox"
                checked={settings.autoPlayExplanation}
                onChange={(event) => setSettings((current) => ({ ...current, autoPlayExplanation: event.target.checked }))}
              />
            </label>
            <button type="button" className="clear-data-button" onClick={clearLearningData}>清空本地学习数据</button>
          </section>
          </>
        )}
        {practiceMode === 'special' && (
          <SpecialPracticePicker
            selectedType={specialQuestionType}
            counts={specialQuestionCounts}
            onSelect={chooseSpecialQuestionType}
          />
        )}
        <section className="empty-state-card">
          {practiceMode === 'wrong'
            ? '错题本暂为空，答错题目后会自动加入。'
              : practiceMode === 'favorite'
                ? '收藏夹暂为空，请先收藏需要复习的题目。'
                : practiceMode === 'special'
                  ? '当前题型暂无题目，请选择其他专项题型。'
                  : '当前驾照类型暂无题目，请选择其他类型。'}
        </section>
      </main>
    );
  }

  const isCorrect = currentQuestion
    ? isQuestionAnswerCorrect(currentQuestion, selectedIds)
    : false;
  const answerLabel = currentQuestion?.answers.join('、') ?? '';

  return (
    <main className="study-shell">
      <header className="top-bar">
        <div>
          <p className="eyebrow">驾驶员学习系统</p>
          <h1>驾考通</h1>
        </div>
        <PracticeNavigation
          mode={mode}
          practiceMode={practiceMode}
          specialQuestionType={specialQuestionType}
          wrongCount={progress.wrongIds.length}
          favoriteCount={progress.favoriteIds.length}
          onSelectPractice={showPracticeList}
          onSelectRandom={startRandomPractice}
          onSelectExam={startExam}
        />
        <div className={`top-actions${showSettings ? ' settings-open' : ''}`}>
          <button
            type="button"
            className="settings-button"
            onClick={() => setShowSettings((current) => !current)}
            aria-expanded={showSettings}
            aria-controls="practice-settings"
          >
            设置
          </button>
        </div>
      </header>

      {showSettings && (
        <>
        <button type="button" className="settings-backdrop" aria-label="关闭设置" onClick={() => setShowSettings(false)} />
        <section className="settings-panel" id="practice-settings" aria-label="练习设置">
          <div className="settings-panel-header">
            <h2>设置</h2>
            <button type="button" className="settings-close" onClick={() => setShowSettings(false)}>关闭</button>
          </div>
          <label className="setting-select">
            <span>驾照类型</span>
            <select
              value={progress.licenseType}
              disabled={mode === 'exam'}
              onChange={(event) => chooseLicense(event.target.value as LicenseType)}
            >
              {licenseTypes.map((license) => (
                <option key={license} value={license}>{license}</option>
              ))}
            </select>
          </label>
          {mode === 'exam' && <p className="settings-note">考试进行中，暂不能切换驾照类型。</p>}
          <label className="setting-toggle">
            <span>
              <strong>答对自动下一题</strong>
              <small>答对后等待 0.9 秒自动进入下一题</small>
            </span>
            <input
              type="checkbox"
              checked={settings.autoNextOnCorrect}
              onChange={(event) => setSettings((current) => ({ ...current, autoNextOnCorrect: event.target.checked }))}
            />
          </label>
          <label className="setting-toggle">
            <span>
              <strong>自动阅读题目</strong>
              <small>切换题目时自动播放题目朗读</small>
            </span>
            <input
              type="checkbox"
              checked={settings.autoReadQuestion}
              onChange={(event) => setSettings((current) => ({ ...current, autoReadQuestion: event.target.checked }))}
            />
          </label>
          <label className="setting-toggle">
            <span>
              <strong>自动播放讲解</strong>
              <small>
                {hasExplanationAudio
                  ? '答题后自动播放讲解音频；没有音频时朗读解析文字'
                  : '答题后使用浏览器语音自动朗读解析文字'}
              </small>
            </span>
            <input
              type="checkbox"
              checked={settings.autoPlayExplanation}
              onChange={(event) => setSettings((current) => ({ ...current, autoPlayExplanation: event.target.checked }))}
            />
          </label>
          <div className="exam-history">
            <div className="exam-history-heading">
              <strong>考试记录（最近 20 次）</strong>
              {examHistory.length > 0 && (
                <button type="button" onClick={() => setExamHistory([])}>清除记录</button>
              )}
            </div>
            {examHistory.length === 0 ? (
              <p>暂无考试记录</p>
            ) : (
              examHistory.slice(0, 5).map((record) => (
                <div className="exam-history-row" key={record.id}>
                  <span>{record.licenseType} · {record.score} 分</span>
                  <span>{new Date(record.createdAt).toLocaleString()}</span>
                </div>
              ))
            )}
          </div>
          <button type="button" className="clear-data-button" onClick={clearLearningData}>清空本地学习数据</button>
        </section>
        </>
      )}

      {mode === 'exam' ? (
        <ExamScreen
          questions={questions}
          licenseType={progress.licenseType}
          autoReadQuestion={settings.autoReadQuestion}
          onExit={() => setMode('practice')}
          onWrongRecorded={(wrongIds) => setProgress((current) => ({
            ...current,
            wrongIds: [...new Set([...current.wrongIds, ...wrongIds])],
          }))}
          onExamRecorded={(record) => setExamHistory((current) => [record, ...current].slice(0, 20))}
          onReviewWrong={() => {
            setMode('practice');
            setPracticeMode('wrong');
          }}
        />
      ) : (
        <>
          {practiceMode === 'special' && (
            <SpecialPracticePicker
              selectedType={specialQuestionType}
              counts={specialQuestionCounts}
              onSelect={chooseSpecialQuestionType}
            />
          )}
          <section className="progress-row" aria-label="练习进度">
            <span>
              {practiceMode === 'random'
                ? '随机练习'
                : practiceMode === 'wrong'
                  ? '错题本'
                  : practiceMode === 'favorite'
                    ? '收藏夹'
                    : practiceMode === 'special'
                      ? `专项练习 · ${questionTypeOptions.find((option) => option.type === specialQuestionType)?.label}`
                      : '顺序练习'}
            </span>
            <strong>{activeIndex + 1} / {practiceQuestions.length}</strong>
            <span className="progress-track">
              <span style={{ width: `${((activeIndex + 1) / practiceQuestions.length) * 100}%` }} />
            </span>
          </section>

          <section className="question-card" aria-live="polite">
        <div className="question-heading">
          <span className="question-kind">
            {currentQuestion.type === 'judgment' ? '判断题' : currentQuestion.type === 'multiple' ? '多选题' : '单选题'}
          </span>
          <button type="button" className={isFavorite ? 'favorite active' : 'favorite'} onClick={toggleFavorite} aria-pressed={isFavorite}>
            {isFavorite ? '★ 已收藏' : '☆ 收藏'}
          </button>
        </div>

        <h2>{currentQuestion.stem}</h2>

        {currentQuestion.media.stemImage && (
          <img className="question-image" src={currentQuestion.media.stemImage} alt="题目配图" />
        )}

        <AudioPlayer
          src={currentQuestion.media.narrationAudio}
          label="题目朗读"
          autoPlay={settings.autoReadQuestion}
          playKey={currentQuestion.id}
          stopPlayback={showResult}
        />

        <div className="options" role="group" aria-label="答案选项">
          {currentQuestion.options.length > 0 ? currentQuestion.options.map((option) => {
            const isSelected = selectedIds.includes(option.id);
            const isCorrectOption = showResult && currentQuestion.answers.includes(option.id);
            const isWrongSelection = showResult && isSelected && !currentQuestion.answers.includes(option.id);
            return (
              <button
                key={option.id}
                type="button"
                className={[
                  'option',
                  isSelected ? 'selected' : '',
                  isCorrectOption ? 'correct' : '',
                  isWrongSelection ? 'wrong' : '',
                ].filter(Boolean).join(' ')}
                onClick={() => toggleOption(option.id)}
                aria-pressed={isSelected}
              >
                <span className="option-id">{option.id}</span>
                <span>{option.text.replace(/^[A-D]:\s*/, '')}</span>
              </button>
            );
          }) : (
            <div className="judgment-options">
              {['对', '错'].map((option) => (
                <button
                  key={option}
                  type="button"
                  className={selectedIds.includes(option) ? 'option selected' : 'option'}
                  onClick={() => toggleOption(option)}
                  aria-pressed={selectedIds.includes(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
        </div>

        {!showResult ? (
          <button type="button" className="submit-button" onClick={submitAnswer} disabled={selectedIds.length === 0}>
            确认答案
          </button>
        ) : (
          <aside className={isCorrect ? 'answer-feedback correct-feedback' : 'answer-feedback wrong-feedback'}>
            <strong>{isCorrect ? '回答正确' : '回答错误'}</strong>
            <p>正确答案：{answerLabel}</p>
            <p>{currentQuestion.explanation}</p>
            <AudioPlayer
              src={currentQuestion.media.explanationAudio}
              label={currentQuestion.media.explanationAudio ? '讲解音频' : '讲解朗读'}
              autoPlay={settings.autoPlayExplanation}
              playKey={`${currentQuestion.id}-${showResult}`}
              speechText={currentQuestion.explanation}
              onAutoPlayComplete={finishExplanationPlayback}
            />
          </aside>
        )}
          </section>

          <nav className="question-nav" aria-label="题目导航">
            <button type="button" onClick={() => moveQuestion(-1)} disabled={activeIndex === 0}>上一题</button>
            <button type="button" onClick={() => moveQuestion(1)} disabled={activeIndex >= practiceQuestions.length - 1}>下一题</button>
          </nav>
        </>
      )}
    </main>
  );
}

export default App;
