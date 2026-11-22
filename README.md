# 驾考通

基于 React、TypeScript 和 Vite 的科目一练习与模拟考试 Web 应用，支持顺序练习、随机练习、专项练习、错题本、收藏夹和模拟考试。

## 开发

```bash
npm ci
npm run dev
```

## 常用命令

```bash
npm run test
npm run validate:bank
npm run build
```

## 题库与媒体

题库导入脚本读取项目根目录的 `question_bank.csv`、`imgmap.csv`、`img/` 和 `audio/`，并生成标准化数据到 `src/data/questions.json`。媒体文件通过 `public/` 下的资源提供给应用。

更新题库后运行：

```bash
npm run import:questions
npm run validate:bank
```
