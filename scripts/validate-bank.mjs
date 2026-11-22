import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const questionsPath = path.join(projectRoot, 'src', 'data', 'questions.json');

if (!fs.existsSync(questionsPath)) {
  throw new Error('未找到 src/data/questions.json，请先运行 npm run import:questions');
}

const questions = JSON.parse(fs.readFileSync(questionsPath, 'utf8'));
const ids = new Set();
const problems = [];
let missingImages = 0;
let missingAudio = 0;

for (const question of questions) {
  if (ids.has(question.id)) {
    problems.push(`重复题目 ID：${question.id}`);
  }
  ids.add(question.id);

  if (!question.stem) problems.push(`题干为空：${question.id}`);
  if (!question.explanation) problems.push(`解析为空：${question.id}`);
  if (!question.answers?.length) problems.push(`答案为空：${question.id}`);
  if (!question.licenseTypes?.length) problems.push(`驾照类型为空：${question.id}`);

  if (question.media?.stemImage) {
    const imagePath = path.join(projectRoot, 'public', question.media.stemImage.replace(/^\/+/, ''));
    if (!fs.existsSync(imagePath)) missingImages += 1;
  }

  if (question.media?.narrationAudio) {
    const audioPath = path.join(projectRoot, 'public', question.media.narrationAudio.replace(/^\/+/, ''));
    if (!fs.existsSync(audioPath)) missingAudio += 1;
  }
}

const chapterCounts = {};
const licenseCounts = {};
for (const question of questions) {
  chapterCounts[question.chapter] = (chapterCounts[question.chapter] ?? 0) + 1;
  for (const license of question.licenseTypes) {
    licenseCounts[license] = (licenseCounts[license] ?? 0) + 1;
  }
}

console.log(JSON.stringify({
  total: questions.length,
  duplicateIds: problems.filter((item) => item.startsWith('重复题目')).length,
  missingImages,
  missingAudio,
  chapters: chapterCounts,
  licenseTypes: licenseCounts,
  problemCount: problems.length,
}, null, 2));

if (problems.length > 0) {
  console.log(problems.slice(0, 30).join('\n'));
  process.exitCode = 1;
}
