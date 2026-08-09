# 电力交易员高级工背题工具

一个面向手机浏览器的无登录背题工具。题库来自 10 套本地 PDF，练习、模拟考试、错题集和上次进度统一保存到 Supabase 的固定同步码 `YDC`，前端可部署到 Vercel。

## 功能

- 10 套试题逐题练习，云端保存成功后立即反馈并记录进度
- 不限时模拟考试，支持刷新恢复草稿、未答确认和分题型成绩
- 错题集按云端进度实时派生；错题复习连续答对 2 次后移除，答错归零
- 无账号系统；手机和电脑通过同一个公开同步码 `YDC` 共享进度
- 320px 起的移动端布局、键盘焦点、保存中离开保护和稳定失败重试

## 技术栈

- React 19、TypeScript、Vite
- Supabase Postgres、RLS 和原子保存 RPC
- Vitest、Testing Library、Playwright WebKit
- Vercel 静态部署

## 本地启动

需要 Node.js 20 或更高版本、pnpm，以及 Python 3.11 或更高版本。

```powershell
git clone <你的 GitHub 仓库地址>
cd <仓库目录>

python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt

pnpm install
Copy-Item .env.example .env.local
```

macOS/Linux 激活 Python 环境时使用：

```bash
source .venv/bin/activate
```

编辑 `.env.local`，填入自己的 Supabase 项目值：

```dotenv
VITE_SUPABASE_URL=https://project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=public-anon-key
```

启动开发服务器：

```powershell
pnpm dev
```

## 从本地 PDF 生成题库

PDF 只是本地导入源，不会被 Vite 放进 `dist`，也不应提交到公开 GitHub 仓库。程序部署时只需要已生成的 `public/data/questions.json`。源文件名须包含“第1套”至“第10套”。

把 `--input` 改为 10 个 PDF 所在目录：

```powershell
python -m scripts.extract_questions `
  --input "C:\path\to\pdf-folder" `
  --output public/data/questions.json `
  --report reports/question-import-report.json

python scripts/validate_questions.py public/data/questions.json
```

成功时验证器输出：

```text
10 papers, 1700 questions, 0 errors
```

每套应包含 100 道单选题、30 道多选题、40 道判断题，共 170 道；10 套总计 1700 道。

## Supabase 配置

1. 在 [Supabase Dashboard](https://supabase.com/dashboard) 新建一个项目并等待数据库初始化完成。
2. 打开项目的 **SQL Editor**，新建查询，完整粘贴并执行 [`supabase/migrations/001_study_state.sql`](supabase/migrations/001_study_state.sql)。此迁移应在新的空项目中执行一次。
3. 打开项目的 **Connect** 对话框，或进入 **Settings → API Keys**，复制 Project URL 和 Publishable key。旧项目也可以使用 legacy `anon` key。
4. 将它们分别填入 `.env.local` 的 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_ANON_KEY`。
5. 启动应用。第一次读取时，客户端会通过受控 RPC 自动创建 `YDC` 行；不需要手动插入数据。

Supabase 官方说明：Publishable/`anon` key 本来就用于浏览器客户端，真正的数据边界由 Postgres RLS 和最小权限控制。不要把 Secret key 或 legacy `service_role` key 放进任何 `VITE_` 变量；它们会绕过 RLS。参见 [Understanding API keys](https://supabase.com/docs/guides/getting-started/api-keys) 和 [Securing your data](https://supabase.com/docs/guides/database/secure-data)。

### 本项目的公开同步模型

- `YDC` 没有保密能力，这是明确的产品选择，不是登录凭证。
- 知道站点地址的人可以读取或通过受控 RPC 更新同一份 `YDC` 学习数据。
- 必须保持 RLS 开启，保留迁移中的 `YDC` 单行策略、anon 只读表权限和 RPC 写入权限。
- 不要向 anon 角色授予 `study_states` 的直接 `INSERT`、`UPDATE` 或 `DELETE` 权限。
- 如果未来需要不同用户之间的数据隔离，应改为 Supabase Auth 与按用户 ID 的 RLS，而不是继续增加公开同步码。

## GitHub 与 Vercel 部署

仓库根目录的 [`vercel.json`](vercel.json) 将所有 SPA 路由回写到 `index.html`，所以手机直接打开 `/practice/1`、`/exam/1` 或刷新结果页不会得到 404；`public/data/questions.json` 仍作为静态文件发布。该写法来自 Vercel 的 [SPA rewrite 配置](https://vercel.com/docs/project-configuration/vercel-json#rewrites)。

1. 将当前分支推送到 GitHub。
2. 在 [Vercel Dashboard](https://vercel.com/dashboard) 选择 **Add New → Project**，导入该 GitHub 仓库。
3. 设置 Framework Preset 为 **Vite**（无法识别时可选 Other），Build Command 为 `pnpm build`，Output Directory 为 `dist`。
4. 在项目 **Settings → Environment Variables** 中添加：

   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`

   至少为 Production 添加；如需 Preview 部署也连接同一数据，再同时勾选 Preview。
5. 点击 Deploy。若变量是在首次部署后添加或修改，必须到 **Deployments** 对最新生产部署执行 **Redeploy**，让 Vite 在构建时写入新值。

Vercel 的 Git 导入、构建设置和环境变量说明见 [Deploying Git Repositories](https://vercel.com/docs/git) 与 [Configuring a Build](https://vercel.com/docs/builds/configure-a-build)。

部署完成后至少验证：

- 首页能读取云端进度，设置页显示同步码 `YDC`
- `/data/questions.json` 返回 JSON 而不是 HTML
- 直接打开并刷新 `/practice/1`、`/exam`、`/wrong-answers`、`/settings`
- 在电脑答一题后，手机刷新能看到相同进度

## 验证命令

首次运行 Playwright 前安装 WebKit：

```powershell
pnpm exec playwright install webkit
```

完整验证：

```powershell
python -m unittest discover -s scripts/tests -v
python scripts/validate_questions.py public/data/questions.json
pnpm lint
pnpm test
pnpm build
pnpm e2e
git status --short
```

端到端测试把题库和 Supabase REST/RPC 都拦截为进程内数据，不会读取或改写真实 `YDC` 行。

## 数据文件与安全提醒

- 会发布：`public/data/questions.json`、前端代码和浏览器可见的 Publishable/anon key。
- 不会发布：未加入 Git 的源 PDF、`.env.local`、Secret/service-role key。
- `.env*` 默认被 Git 忽略，仅 `.env.example` 可提交。
- 清空云端数据会影响所有使用 `YDC` 的设备，设置页会要求二次确认。
