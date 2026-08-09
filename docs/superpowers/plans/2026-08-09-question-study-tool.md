# 电力交易员高级工背题工具 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 10 套 PDF 样卷转换为 1700 题结构化题库，并交付一个部署在 Vercel、通过 Supabase 同步 `YDC` 学习进度的手机端背题网站。

**Architecture:** Python 导入脚本在开发期解析 PDF 并生成静态 JSON；React 单页应用只读取已校验题库。学习状态以 Supabase 为唯一正式数据源，客户端通过带版本号的 RPC 保存，遇到并发更新时拉取、按记录时间合并并重试。

**Tech Stack:** React 19、TypeScript、Vite 6、React Router、Supabase JS、Vitest、Testing Library、Playwright、Python 3、pdfplumber、Vercel。

---

## File map

### Project and quality tooling

- `package.json`: scripts and pinned JavaScript dependencies.
- `vite.config.ts`: Vite, React and Vitest configuration.
- `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`: strict TypeScript configuration.
- `eslint.config.js`: React and TypeScript lint rules.
- `playwright.config.ts`: mobile Chromium end-to-end configuration.
- `.env.example`: required public Supabase settings.
- `.gitignore`: generated, secret and local-only paths.

### Question import

- `requirements.txt`: pinned `pdfplumber` dependency.
- `scripts/extract_questions.py`: PDF text extraction, normalization, parsing and JSON output.
- `scripts/validate_questions.py`: independent structural validation and report generation.
- `scripts/tests/test_extract_questions.py`: parser unit tests using compact text fixtures.
- `public/data/questions.json`: generated question bank consumed by the app.
- `reports/question-import-report.json`: reproducible import counts and warnings.

### Database and data access

- `supabase/migrations/001_study_state.sql`: table, RLS policies and optimistic-save RPC.
- `src/lib/supabase.ts`: configured Supabase client.
- `src/data/studyRepository.ts`: load, save, conflict retry and reset operations.
- `src/data/studyRepository.test.ts`: repository tests with a fake Supabase adapter.

### Domain

- `src/domain/types.ts`: question, progress, exam and persisted-state types.
- `src/domain/grading.ts`: answer normalization and grading.
- `src/domain/grading.test.ts`: single, multiple and judgment grading tests.
- `src/domain/wrongAnswers.ts`: wrong-answer state transition.
- `src/domain/wrongAnswers.test.ts`: two-consecutive-correct rule tests.
- `src/domain/state.ts`: empty state, timestamp merge and progress update helpers.
- `src/domain/state.test.ts`: merge and update tests.

### Application UI

- `src/main.tsx`: React entry point.
- `src/App.tsx`: routes and application shell.
- `src/styles.css`: responsive tokens, layout and touch styles.
- `src/state/StudyProvider.tsx`: initial cloud load and mutation/save coordination.
- `src/components/AppShell.tsx`: header, content region and bottom navigation.
- `src/components/LoadingView.tsx`: loading state.
- `src/components/ErrorView.tsx`: retryable error state.
- `src/components/QuestionCard.tsx`: question and option interaction shared by practice and wrong-answer review.
- `src/components/ProgressBar.tsx`: accessible progress indicator.
- `src/pages/HomePage.tsx`: continue, paper chooser, exam, wrong book and overview entries.
- `src/pages/PracticePage.tsx`: immediate-feedback practice workflow.
- `src/pages/ExamSetupPage.tsx`: paper selection.
- `src/pages/ExamPage.tsx`: draft, navigation and submission workflow.
- `src/pages/ExamResultPage.tsx`: score and per-type result.
- `src/pages/WrongAnswersPage.tsx`: filter, view and review workflows.
- `src/pages/SettingsPage.tsx`: `YDC` status, refresh and reset.
- `src/test/*`: UI fixtures, Supabase fake and Testing Library setup.
- `e2e/study-flow.spec.ts`: mobile end-to-end flow.
- `README.md`: local setup, Supabase migration, GitHub and Vercel deployment.

## Task 1: Scaffold the tested React application

**Files:**
- Create: `package.json`
- Create: `vite.config.ts`
- Create: `tsconfig.json`
- Create: `tsconfig.app.json`
- Create: `tsconfig.node.json`
- Create: `index.html`
- Create: `src/main.tsx`
- Create: `src/App.tsx`
- Create: `src/test/setup.ts`
- Create: `.gitignore`

- [ ] **Step 1: Create the package manifest and strict tool configuration**

Use these scripts in `package.json`:

```json
{
  "name": "power-trader-study",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:python": "python -m unittest discover -s scripts/tests -v",
    "lint": "eslint .",
    "e2e": "playwright test"
  },
  "dependencies": {
    "@supabase/supabase-js": "^2.55.0",
    "react": "^19.1.1",
    "react-dom": "^19.1.1",
    "react-router-dom": "^7.8.0"
  },
  "devDependencies": {
    "@eslint/js": "^9.33.0",
    "@playwright/test": "^1.54.2",
    "@testing-library/jest-dom": "^6.6.4",
    "@testing-library/react": "^16.3.0",
    "@testing-library/user-event": "^14.6.1",
    "@types/node": "^22.17.1",
    "@types/react": "^19.1.10",
    "@types/react-dom": "^19.1.7",
    "@vitejs/plugin-react": "^4.7.0",
    "eslint": "^9.33.0",
    "eslint-plugin-react-hooks": "^5.2.0",
    "eslint-plugin-react-refresh": "^0.4.20",
    "globals": "^16.3.0",
    "jsdom": "^26.1.0",
    "typescript": "~5.8.3",
    "typescript-eslint": "^8.39.1",
    "vite": "^6.4.1",
    "vitest": "^3.2.4"
  }
}
```

Configure Vitest with `environment: "jsdom"`, `setupFiles: ["./src/test/setup.ts"]`, and include `src/**/*.test.{ts,tsx}`. Configure TypeScript with `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, and `noUnusedParameters` enabled.

- [ ] **Step 2: Install dependencies**

Run: `pnpm install --store-dir D:\.pnpm-store\v11`

Expected: exit code 0 and a generated `pnpm-lock.yaml`.

- [ ] **Step 3: Write the failing smoke test**

Create `src/App.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("App", () => {
  it("renders the product name", () => {
    render(<MemoryRouter><App /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "电力交易员背题" })).toBeInTheDocument();
  });
});
```

- [ ] **Step 4: Run the test and verify the expected failure**

Run: `pnpm test -- src/App.test.tsx`

Expected: FAIL because `App` does not yet export the required heading.

- [ ] **Step 5: Implement the minimal app shell**

Export `App` as:

```tsx
export function App() {
  return <main><h1>电力交易员背题</h1></main>;
}
```

Render it from `src/main.tsx` inside `BrowserRouter` and `StrictMode`.

- [ ] **Step 6: Verify and commit**

Run: `pnpm test -- src/App.test.tsx && pnpm build`

Expected: one passing test and a successful `dist/` build.

Commit:

```bash
git add package.json pnpm-lock.yaml vite.config.ts tsconfig*.json index.html src .gitignore
git commit -m "chore: scaffold tested React app"
```

## Task 2: Parse PDF question text with tests

**Files:**
- Create: `requirements.txt`
- Create: `scripts/extract_questions.py`
- Create: `scripts/tests/test_extract_questions.py`

- [ ] **Step 1: Write parser tests before implementation**

The fixture must contain one wrapped single-choice question, one multiple-choice question and one judgment question. Assert the exact normalized output:

```python
EXPECTED = [
    {"id": "paper-1-single-1", "paper": 1, "type": "single", "number": 1,
     "stem": "电能与备用联合出清模式下，主要区别不包括（）。",
     "options": [{"key": "A", "text": "负荷预测更新"}, {"key": "B", "text": "备用品种不同"}],
     "answer": ["B"]},
    {"id": "paper-1-multiple-1", "paper": 1, "type": "multiple", "number": 1,
     "stem": "下列说法正确的是（）。",
     "options": [{"key": "A", "text": "说法一"}, {"key": "B", "text": "说法二"},
                 {"key": "C", "text": "说法三"}], "answer": ["A", "C"]},
    {"id": "paper-1-judgment-1", "paper": 1, "type": "judgment", "number": 1,
     "stem": "电力市场支持资源优化配置。",
     "options": [{"key": "A", "text": "正确"}, {"key": "B", "text": "错误"}],
     "answer": ["A"]}
]
```

Tests call `parse_questions(text, paper=1)` and compare the full list to `EXPECTED`. Add separate tests that wrapped option text is joined with no inserted spaces and that header/noise lines are ignored.

- [ ] **Step 2: Run the parser tests and verify failure**

Run: `python -m unittest scripts.tests.test_extract_questions -v`

Expected: FAIL with `ModuleNotFoundError` or missing `parse_questions`.

- [ ] **Step 3: Implement the parser as a small state machine**

In `scripts/extract_questions.py` define:

```python
TYPE_HEADINGS = {"一、单选题": "single", "二、多选题": "multiple", "三、判断题": "judgment"}
QUESTION_RE = re.compile(r"^(\d+)[、.]\s*(.*)$")
OPTION_RE = re.compile(r"^([A-F])[、.]\s*(.*)$")
ANSWER_RE = re.compile(r"【参考答案】\s*([A-F]+)")
```

`parse_questions(text, paper)` must track the active type, question, and option; append continuation lines to the active option when present, otherwise to the stem; finalize only after an answer line; sort answer letters; and generate the stable ID shown in the fixture. `extract_pdf(path)` must use `pdfplumber.open(path)` and join every page's `extract_text(x_tolerance=2, y_tolerance=3)` output.

- [ ] **Step 4: Verify parser tests pass**

Run: `python -m unittest scripts.tests.test_extract_questions -v`

Expected: all parser tests PASS.

- [ ] **Step 5: Commit the parser**

```bash
git add requirements.txt scripts
git commit -m "feat: add tested PDF question parser"
```

## Task 3: Generate and independently validate all 1700 questions

**Files:**
- Create: `scripts/validate_questions.py`
- Create: `public/data/questions.json`
- Create: `reports/question-import-report.json`
- Test: `scripts/tests/test_validate_questions.py`

- [ ] **Step 1: Write validator failure tests**

Create minimal invalid banks and assert `validate_bank` reports these exact codes: `paper-count`, `question-count`, `type-count`, `missing-stem`, `missing-answer`, `answer-not-in-options`, `duplicate-id`, and `number-gap`.

- [ ] **Step 2: Run validator tests and verify failure**

Run: `python -m unittest scripts.tests.test_validate_questions -v`

Expected: FAIL because `validate_bank` is undefined.

- [ ] **Step 3: Implement validation and CLI generation**

`validate_bank(questions)` returns a list of `{code, message, question_id}` dictionaries. The CLI must sort PDFs by the integer in `第N套`, parse all files, fail with exit code 1 on any validation issue, otherwise write UTF-8 JSON with `ensure_ascii=False, indent=2` and write a report containing:

```json
{
  "paperCount": 10,
  "questionCount": 1700,
  "perPaper": {"1": {"single": 100, "multiple": 30, "judgment": 40}},
  "warnings": []
}
```

The actual `perPaper` object must contain keys `1` through `10`.

- [ ] **Step 4: Run unit tests and the real import**

Run:

```bash
python -m unittest discover -s scripts/tests -v
python scripts/extract_questions.py --input . --output public/data/questions.json --report reports/question-import-report.json
python scripts/validate_questions.py public/data/questions.json
```

Expected: tests PASS; validator prints `10 papers, 1700 questions, 0 errors`.

- [ ] **Step 5: Visually compare extracted content against PDFs**

Render page 1, page 18 and page 35 from every PDF to `tmp/pdfs/<paper>/`. Compare visible question text, options and answers to the matching JSON records. Record any parser correction as a regression fixture before changing the parser. Re-run Step 4 until the report contains zero warnings.

- [ ] **Step 6: Commit generated data and report**

```bash
git add scripts public/data/questions.json reports/question-import-report.json
git commit -m "data: import and validate ten sample papers"
```

Do not add the source PDFs to Git unless the user separately confirms they may be published.

## Task 4: Implement grading and wrong-answer domain rules

**Files:**
- Create: `src/domain/types.ts`
- Create: `src/domain/grading.ts`
- Create: `src/domain/grading.test.ts`
- Create: `src/domain/wrongAnswers.ts`
- Create: `src/domain/wrongAnswers.test.ts`

- [ ] **Step 1: Define stable domain types**

Use `QuestionType = "single" | "multiple" | "judgment"`, `Question`, `QuestionProgress`, `PracticeCursor`, `ExamDraft`, `ExamResult`, and `StudyState`. `QuestionProgress` contains `attempts`, `correctAttempts`, `lastAnswer`, `lastCorrect`, `isWrong`, `correctStreak`, and `updatedAt`. `StudyState` contains `schemaVersion: 1`, `practiceByPaper`, `questionProgress`, `examDrafts`, `examHistory`, and `updatedAt`.

- [ ] **Step 2: Write failing grading tests**

Cover exact single-choice match, wrong single choice, unordered multiple-choice equality, rejection of a missing multiple-choice option, and judgment choice. Assert duplicate selected letters are normalized rather than counted twice.

- [ ] **Step 3: Implement and verify grading**

Implement:

```ts
export const normalizeAnswer = (answer: string[]) => [...new Set(answer)].sort();
export const isCorrect = (selected: string[], expected: string[]) =>
  JSON.stringify(normalizeAnswer(selected)) === JSON.stringify(normalizeAnswer(expected));
```

Run: `pnpm test -- src/domain/grading.test.ts`

Expected: all grading tests PASS.

- [ ] **Step 4: Write failing wrong-answer transition tests**

Test these transitions explicitly:

1. Normal practice wrong answer produces `isWrong: true`, `correctStreak: 0`.
2. Wrong-book correct answer produces streak 1 and remains wrong.
3. Second consecutive wrong-book correct answer produces streak 2 and `isWrong: false`.
4. A wrong answer after streak 1 resets the streak to 0.
5. A later wrong answer in practice re-adds a mastered question with streak 0.

- [ ] **Step 5: Implement the transition and verify**

Implement `recordAttempt(progress, selected, correct, source, now)` as a pure function. Only `source === "wrong-book"` can advance the mastery streak; any incorrect attempt from any source sets `isWrong: true` and `correctStreak: 0`.

Run: `pnpm test -- src/domain`

Expected: grading and wrong-answer suites PASS.

- [ ] **Step 6: Commit domain logic**

```bash
git add src/domain
git commit -m "feat: add grading and wrong-answer mastery rules"
```

## Task 5: Add Supabase schema and conflict-safe repository

**Files:**
- Create: `supabase/migrations/001_study_state.sql`
- Create: `.env.example`
- Create: `src/lib/supabase.ts`
- Create: `src/data/studyRepository.ts`
- Create: `src/data/studyRepository.test.ts`
- Create: `src/domain/state.ts`
- Create: `src/domain/state.test.ts`

- [ ] **Step 1: Write state merge tests**

Assert that `mergeStudyStates(local, remote)` selects the newest timestamp for each practice cursor, question-progress entry and exam draft; unions exam history by result ID; selects the newest copy of duplicate result IDs; and returns the larger top-level `updatedAt`.

- [ ] **Step 2: Implement empty and merge helpers**

Export `createEmptyState(now): StudyState` and `mergeStudyStates(a, b): StudyState`. Use a generic record merge helper that compares `updatedAt`; sort merged exam history by `submittedAt` descending so UI output is deterministic.

Run: `pnpm test -- src/domain/state.test.ts`

Expected: state tests PASS.

- [ ] **Step 3: Create database schema and fixed-YDC policies**

The migration creates the table, enables RLS, grants anonymous clients read-only table access, and reserves writes for the RPC:

```sql
create table public.study_states (
  sync_code text primary key check (sync_code = 'YDC'),
  state jsonb not null,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.study_states enable row level security;
create policy "anon reads YDC" on public.study_states for select to anon using (sync_code = 'YDC');
revoke all on table public.study_states from anon;
grant select on table public.study_states to anon;
```

Add `save_study_state(expected_version bigint, next_state jsonb)` as a `security definer set search_path = ''` Postgres function that refers to `public.study_states` by its fully qualified name. It must lock the `YDC` row, insert version 1 when absent and `expected_version = 0`, raise SQLSTATE `40001` when the stored version differs, otherwise update state and increment version. Revoke default function access, then grant execute only to `anon`. This keeps direct browser writes disabled while still intentionally allowing any anonymous caller to invoke the fixed-`YDC` write operation.

- [ ] **Step 4: Write repository tests with a typed fake adapter**

Test initial load creates an empty row, ordinary save increments the version, a `40001` conflict triggers reload/merge/retry, three consecutive conflicts surface `SyncConflictError`, and reset writes `createEmptyState(now)`.

- [ ] **Step 5: Implement repository and verify**

`StudyRepository` exposes:

```ts
export interface LoadedState { state: StudyState; version: number }
export interface StudyRepository {
  load(): Promise<LoadedState>;
  save(current: LoadedState, next: StudyState): Promise<LoadedState>;
  reset(): Promise<LoadedState>;
}
```

Hard-code `const SYNC_CODE = "YDC"`. `save` may retry at most three times; on conflict it loads the newest record, calls `mergeStudyStates(next, remote.state)`, and retries with `remote.version`. Other Supabase errors must preserve the message in a `SyncError`.

Run: `pnpm test -- src/domain/state.test.ts src/data/studyRepository.test.ts`

Expected: all merge and repository tests PASS.

- [ ] **Step 6: Commit database and repository**

```bash
git add supabase .env.example src/lib src/data src/domain/state*
git commit -m "feat: add Supabase study-state synchronization"
```

## Task 6: Build cloud-backed app shell and home page

**Files:**
- Create: `src/state/StudyProvider.tsx`
- Create: `src/components/AppShell.tsx`
- Create: `src/components/LoadingView.tsx`
- Create: `src/components/ErrorView.tsx`
- Create: `src/pages/HomePage.tsx`
- Create: `src/pages/HomePage.test.tsx`
- Modify: `src/App.tsx`
- Modify: `src/styles.css`

- [ ] **Step 1: Write failing provider and home tests**

Use a fake repository. Assert loading is visible before `load()` resolves, a load failure shows “重新加载”, an empty state shows “开始第 1 套”, and a saved cursor shows “继续第 3 套 · 第 42 题”.

- [ ] **Step 2: Implement `StudyProvider`**

The context exposes `{ loaded, saving, error, state, version, reload, update, reset }`. `update(recipe)` computes a new immutable `StudyState`, sets `saving`, awaits repository save, then commits the returned merged state. On failure it retains the last loaded state and exposes the error.

- [ ] **Step 3: Implement routes and responsive shell**

Create routes `/`, `/practice/:paperId`, `/exam`, `/exam/:paperId`, `/exam-result/:resultId`, `/wrong-answers`, and `/settings`. Use a centered content width of 720px, minimum touch target 44px, 16px base mobile text, and safe-area bottom padding.

- [ ] **Step 4: Implement the home cards**

Render the four agreed entries, a progress summary derived from `questionProgress`, and a primary continue action from the most recently updated practice cursor or exam draft. Do not infer progress from browser storage.

- [ ] **Step 5: Verify UI state behavior**

Run: `pnpm test -- src/pages/HomePage.test.tsx && pnpm build`

Expected: home tests PASS and production build succeeds.

- [ ] **Step 6: Commit app shell**

```bash
git add src
git commit -m "feat: add cloud-backed app shell and home page"
```

## Task 7: Implement immediate-feedback practice

**Files:**
- Create: `src/data/questionBank.ts`
- Create: `src/components/QuestionCard.tsx`
- Create: `src/components/QuestionCard.test.tsx`
- Create: `src/components/ProgressBar.tsx`
- Create: `src/pages/PracticePage.tsx`
- Create: `src/pages/PracticePage.test.tsx`

- [ ] **Step 1: Write question-bank and card tests**

Assert paper filtering preserves type order `single`, `multiple`, `judgment`; single options act as radio buttons; multiple options act as checkboxes; and “确认答案” is disabled with no selection.

- [ ] **Step 2: Implement question bank and shared card**

`loadQuestionBank()` fetches `/data/questions.json`, validates it is an array with non-empty IDs, and caches the resolved promise in memory. `QuestionCard` receives `question`, `selected`, `locked`, `onChange`, and optional `result`; it must expose semantic radio/checkbox controls and show correct/wrong styles only when `result` exists.

- [ ] **Step 3: Write failing practice-flow tests**

Assert the page resumes from the cloud cursor, immediate grading appears after confirmation, a failed save retains selected answers and shows “重新保存”, successful save enables “下一题”, and previous submitted questions are read-only.

- [ ] **Step 4: Implement `PracticePage`**

On confirmation, call `isCorrect`, update `QuestionProgress` through `recordAttempt` with source `practice`, and update the paper cursor in the same `StudyProvider.update` call. Only render “下一题” after that cloud save resolves successfully.

- [ ] **Step 5: Verify practice behavior**

Run: `pnpm test -- src/components/QuestionCard.test.tsx src/pages/PracticePage.test.tsx`

Expected: all card and practice tests PASS.

- [ ] **Step 6: Commit practice flow**

```bash
git add src/data/questionBank.ts src/components src/pages/PracticePage*
git commit -m "feat: add immediate-feedback paper practice"
```

## Task 8: Implement untimed simulated exams

**Files:**
- Create: `src/domain/exam.ts`
- Create: `src/domain/exam.test.ts`
- Create: `src/pages/ExamSetupPage.tsx`
- Create: `src/pages/ExamPage.tsx`
- Create: `src/pages/ExamPage.test.tsx`
- Create: `src/pages/ExamResultPage.tsx`

- [ ] **Step 1: Write exam scoring tests**

`scoreExam(questions, answers, submittedAt)` must return total count, answered count, correct count, percentage rounded to one decimal, per-type totals/correct counts, and wrong question IDs including unanswered questions.

- [ ] **Step 2: Implement scoring and verify**

Reuse `isCorrect`; never duplicate answer comparison. Generate result IDs with `crypto.randomUUID()` outside the pure scorer and pass the ID into the final result builder.

Run: `pnpm test -- src/domain/exam.test.ts`

Expected: all exam scoring tests PASS.

- [ ] **Step 3: Write failing simulated-exam UI tests**

Test paper selection, no visible timer, answer changes saved to `examDrafts`, restored draft selections, question navigation state, unanswered-count confirmation, no answers revealed before submission, and post-submit navigation to the result route.

- [ ] **Step 4: Implement setup, exam and result pages**

Every answer change saves the draft before navigation. Submission creates one `ExamResult`, updates every affected `QuestionProgress` using source `exam`, removes the draft, and appends history in one cloud mutation. The result page reads by result ID and displays total, per-type accuracy and wrong-question links.

- [ ] **Step 5: Verify simulated exams**

Run: `pnpm test -- src/domain/exam.test.ts src/pages/ExamPage.test.tsx`

Expected: all exam tests PASS.

- [ ] **Step 6: Commit exam flow**

```bash
git add src/domain/exam* src/pages/Exam*
git commit -m "feat: add untimed simulated exams"
```

## Task 9: Implement wrong-answer viewing and two-hit mastery

**Files:**
- Create: `src/pages/WrongAnswersPage.tsx`
- Create: `src/pages/WrongAnswersPage.test.tsx`

- [ ] **Step 1: Write failing wrong-book page tests**

Test filtering by paper and type, read-only display of the latest wrong answer and correct answer, empty-state copy, streak `0/2` and `1/2`, reset to `0/2` on a wrong review answer, and automatic removal after the second consecutive correct review.

- [ ] **Step 2: Implement view and review modes**

Derive the list from `questionProgress[id].isWrong`; never keep a second wrong-ID list. Review mode calls `recordAttempt` with source `wrong-book` and waits for cloud save before advancing.

- [ ] **Step 3: Verify mastery behavior through the UI**

Run: `pnpm test -- src/domain/wrongAnswers.test.ts src/pages/WrongAnswersPage.test.tsx`

Expected: both pure transition and page-level suites PASS.

- [ ] **Step 4: Commit wrong-answer book**

```bash
git add src/pages/WrongAnswersPage*
git commit -m "feat: add two-hit wrong-answer mastery"
```

## Task 10: Implement settings, sync visibility and destructive reset

**Files:**
- Create: `src/pages/SettingsPage.tsx`
- Create: `src/pages/SettingsPage.test.tsx`

- [ ] **Step 1: Write failing settings tests**

Assert `YDC` is visible and not editable; latest save time is rendered; “立即刷新云端数据” calls `reload`; the first reset click opens confirmation; cancel preserves data; confirm calls `reset`; and reset failure leaves the current state visible with an error.

- [ ] **Step 2: Implement settings page**

Use an accessible dialog with explicit “取消” and “确认清空” buttons. Disable both refresh and reset while any save is active. After successful reset, navigate home and show the empty-state start action.

- [ ] **Step 3: Verify settings behavior**

Run: `pnpm test -- src/pages/SettingsPage.test.tsx`

Expected: all settings tests PASS.

- [ ] **Step 4: Commit settings**

```bash
git add src/pages/SettingsPage*
git commit -m "feat: add sync status and confirmed reset"
```

## Task 11: Add mobile end-to-end coverage and accessibility polish

**Files:**
- Create: `playwright.config.ts`
- Create: `e2e/study-flow.spec.ts`
- Create: `e2e/exam-flow.spec.ts`
- Modify: `src/styles.css`
- Modify: affected UI files identified by Playwright failures

- [ ] **Step 1: Configure deterministic mobile tests**

Use Playwright's `devices["iPhone 13"]`, start Vite with `pnpm dev --host 127.0.0.1`, and intercept Supabase requests with an in-memory state fixture so tests never mutate the real `YDC` row.

- [ ] **Step 2: Write failing study-flow test**

The test opens home, starts paper 1, answers one question incorrectly, verifies immediate feedback, opens the wrong book, answers correctly once and confirms `1/2`, answers incorrectly and confirms `0/2`, then answers correctly twice and verifies the wrong-book empty state.

- [ ] **Step 3: Write failing exam-flow test**

The test selects paper 1, verifies there is no timer, answers questions, reloads and verifies the draft, opens the question navigator, submits with unanswered confirmation, and verifies result totals and the wrong-question entry.

- [ ] **Step 4: Run tests and fix only observed issues**

Run: `pnpm e2e`

Expected before fixes: failures pinpoint missing selectors, inaccessible names, touch sizing or flow defects. Apply focused fixes, preserving the agreed design.

- [ ] **Step 5: Verify the complete frontend**

Run:

```bash
pnpm lint
pnpm test
pnpm build
pnpm e2e
```

Expected: all commands exit 0; no console errors; mobile viewport has no horizontal overflow.

- [ ] **Step 6: Commit end-to-end quality work**

```bash
git add playwright.config.ts e2e src
git commit -m "test: cover mobile study and exam journeys"
```

## Task 12: Document Supabase and Vercel deployment

**Files:**
- Create: `README.md`
- Modify: `.env.example`
- Create: `vercel.json`

- [ ] **Step 1: Write exact local setup instructions**

Document Python environment setup, `pip install -r requirements.txt`, `pnpm install`, question import, `pnpm dev`, and every verification command. Explain that source PDFs are local inputs and are not published by default.

- [ ] **Step 2: Document Supabase setup**

Give exact dashboard steps to create a project, run `supabase/migrations/001_study_state.sql`, and copy Project URL and anon key into:

```dotenv
VITE_SUPABASE_URL=https://project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=public-anon-key
```

State plainly that the anon key is intended for browser use, RLS must remain enabled, and `YDC` has no secrecy protection by explicit product decision.

- [ ] **Step 3: Configure Vercel SPA routing and deployment**

Create:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "rewrites": [{"source": "/(.*)", "destination": "/index.html"}]
}
```

Document GitHub import, build command `pnpm build`, output directory `dist`, and the two Vercel environment variables. Require a production redeploy after adding variables.

- [ ] **Step 4: Run the final verification suite from a clean dependency state**

Run:

```bash
python -m unittest discover -s scripts/tests -v
python scripts/validate_questions.py public/data/questions.json
pnpm lint
pnpm test
pnpm build
pnpm e2e
git status --short
```

Expected: Python tests PASS; validator reports 10 papers and 1700 questions with 0 errors; lint, unit, build and E2E commands exit 0; Git status lists only intentionally untracked local PDFs and `.superpowers/` unless ignored.

- [ ] **Step 5: Commit documentation and deployment configuration**

```bash
git add README.md .env.example vercel.json
git commit -m "docs: add Supabase and Vercel deployment guide"
```

## Final acceptance checklist

- [ ] `public/data/questions.json` contains exactly 1700 validated questions across 10 papers.
- [ ] Every paper has 100 single-choice, 30 multiple-choice and 40 judgment questions.
- [ ] Practice saves before advancing and resumes from Supabase after refresh.
- [ ] Exam drafts survive refresh, reveal no answers before submission and produce correct statistics.
- [ ] Wrong answers leave the book only after two consecutive correct wrong-book attempts.
- [ ] Mobile and desktop both read and write the fixed `YDC` state.
- [ ] Failure states never silently discard or pretend to save an answer.
- [ ] Vercel production build loads nested routes and `/data/questions.json` successfully.
- [ ] Supabase RLS exposes only the deliberately public `YDC` row.
- [ ] README contains reproducible local, Supabase and Vercel instructions.
