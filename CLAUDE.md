# 學生收費核對工具 (student-billing) 開發指南

本文件是專案事實、架構約定與流程政策的最高權威來源。所有參與本專案的 Agent (Lead, Implementer, Reviewer) 均須嚴格遵守。

---

## 1. 專案定位與現況

本專案為「學生收費核對工具」之 **localhost P1 原型工具**。
主要用途：供校務人員上傳 ERP 學生名單 XLSX，依班級、學生等欄位篩選（欄位清單見 09 §5.1；科別入口已由 D36 移除），核對人數、適用折扣、每週收費級距、ERP 登記級距差異與警示，供人工開立繳費單及核對財務報表使用。

### P1 核心功能 (In Scope)
- 任意檔名之學生名單 XLSX 匯入，依必要標頭解析（支援欄位重排與隱藏），相容非 Excel 原生之 inlineStr OOXML。
- 真實名單預覽、去重人數統計、班級與學生篩選、本地 SQLite 持久化（單一現況留存模型：1 筆最新啟用計算 Run、1 筆最新啟用學生名單、1 筆最新課表設定版本；上傳預覽保留與現況名單之逐人異動明細 `rosterDiff`）。
- 天數計算（安親天數、課輔天數；點名表專用之 6 項非收費天數欄位已依 D60 退役）。
- 課程適用折扣計算、ERP 登記級距比對、差異提示與計算過程解釋。
- 課程類型（安親課輔班／美語班／數學班／其他班／不排課，D61）、課程、老師與每週時段維護，以及班名同步（以米豆奶班名為準，逐列合併至既有班級或新增為課表班級）；既有別名仍由計算端讀取，UI 不建立新別名。設定支援 Preview（影響評估）與 Apply（原子套用與重算）。
- 本地最小唯讀 API 供查詢當前 Run 之計算結果（全站收斂為 4 條 Agent 查帳 GET API + 7 條 Web 流程路由）。

### P1 負向範圍 (Negative Scope - 絕對禁止在 P1 實作)
- 不匯入財務報表、不自動對帳、不計算應收帳款金額。（此為**產品功能**之限制。另有 §9 的產品外離線輔助工具 `billing:compare`（國小輔導）與 `billing:compare:sessions`（按堂計價），可手動產出差異報告供人工核對帳務——它們不是產品功能，見 §9.0）
- 不直連 ERP 系統、不自動開單。
- 不實作使用者登入、RBAC 權限管理、Firestore、雲端部署 (Vercel) 或 Tunnel。
- 不輸出點名表模板、不實作 A4 報表列印（此屬 P3 範圍，見 `specs/05-attendance-templates.md`）。
- 不建立通用動態公式編輯器或 DSL 引擎。

### 系統術語表 (Glossary: 米豆奶與 ERP)
依 2026-09-30 決策 `d-20260929163653995243-9`：
- **米豆奶**：本專案之外部學生名冊來源系統正名為「米豆奶」。所有使用者可見之 UI 畫面、操作指引、API 上傳錯誤與計算提示，統一使用「米豆奶」（例如「上傳米豆奶名單」、「米豆奶登記級距」、「米豆奶匯入班名」）。
- **技術識別保留**：程式碼、資料庫與既有規格文件中之 `ERP` / `erp` 技術識別（如資料庫欄位 `erp_billing_tier`、API 參數 `erpBillingTier`、規則集版本 `erp-tag-v1` / `erp-tag-v2`、模組名 `erp-reader.ts`、測試資產 `conforming-erp-fixture.xlsx` 等）均維持原樣，作為米豆奶系統之內部技術識別，不進行破壞性更名或全面替換，亦不改寫歷史規格與歷史 Run 紀錄。

---

## 2. 規格文件權威順序 (Authority Hierarchy)

若文件內容或要求出現衝突，依下列優先順序判定：

1. **使用者最新明確決策**：`specs/06-handoff-decisions.md`（D01–D66，特別是 D17、D24、D33 UI 重設方向、D52 雙審查與解耦裁決、D57 #159 PR-2 現行 v4-only runtime、D58 #148 PR-3 bounded class semantics data contract、D59 PR-4 semantic consumers、D60 系統全面減法與單一現況留存、D61 五種課程類型重構、單選統一與 1c 待補時間雙重警示，D62 班名同步：以米豆奶班名為準、逐列人工合併或新增，以及 D63 課表 UI 精簡與輸入一致性（已接受；PR-1 R05–R08、PR-2 R01–R04 與 PR-3 R09–R10 已全數交付並合併（PR #211、PR #214、PR #215，Close #208）；進度見 09 §3.1.1、驗收見 04 UX115–UX120）），以及 D64 匯入頁重設（啟用前不導向班名同步、步驟條、單張確認卡＋異動／名單浮動視窗）與 D65 表頭排序＋共用表頭元件（client 表排序、學生總表 server 排序＋keyset cursor；已接受，實作拆分見 19），與 D66 表頭篩選與排序統一比照 Excel（一套規則一份實作：篩選依顯示文字、排序依底層值、文字筆畫序、「(空白)」最後；UI 用 `col.*` 參數、Agent 語意參數保留；取代 D65 C1 與 D36 布林篩選；已接受，Issue #253／#255）。
2. **正式規則與契約規格**：
   - `specs/02-calculation-rules.md`（收費規則 R01–R18、§9A erp-tag-v4 解耦段、D60 規則減法與 D61 2×2 解耦與其他班扣天、欄位契約、結構化班名）
   - `specs/03-architecture-api.md`（單一現況留存模型、不可變快照、資料模型、交易與 11 條 API 契約）
   - `specs/04-tdd-acceptance.md`（U01–U74、I01–I20、UX01–UX133（含 D63 課表 UI 精簡與輸入一致性、D64／D65 匯入頁重設與表頭排序 UX121–UX128、D66 表頭篩選排序統一 UX129–UX133）、原生 Excel 實測錨點）
   - `specs/09-ui-workflow-redesign-spec.md`（先課表→匯入→核對 3 頁 UI 流程，及其必要 API／設定生命週期放寬；授權來源為 D33、D60 與 D61，不改 02 計費規則）
3. **執行計畫**：
   - `specs/07-p1-implementation-plan.md`（T00–T07 依序執行，展示 A/B/C 交付節點）
   - `specs/10-ui-workflow-redesign-plan.md`（UI 重設 R0–R5 分批；驗收矩陣在 04 §8，本檔不定義規則）
   - `specs/11-ui-acceptance-fix-plan.md`（第一次人工驗收修正 PR-0、A、S、B1、B2、C、D 分批；決策 D34–D39 在 06，驗收列 UX25 起在 04 §8，本檔不定義規則）
   - `specs/12-round2-acceptance-fix-plan.md`（第二次人工驗收修正 R2-F01／R2-F02 與驗收工具 T1／T2／T3；驗收列 UX74 起在 04 §8，工具指令在該檔 §4，本檔不定義規則）
   - `specs/14-class-type-settings-plan.md`（課程類型分類與課表設定重構規格與拆分計畫：依課程類型分頁、固定 5 天旗標與課程學費折扣解耦；授權來源為 2026-10-18 operator 裁決，實作時同步更新 02／03／04／09，拆分見該檔 §6）
   - `specs/17-class-name-sync-plan.md`（班名同步重構：嚴格同名比對、逐列同步／新增、不建立新別名；授權來源為 2026-10-29 operator D62 裁決）
   - `specs/19-import-redesign-and-table-sort-plan.md`（D64／D65 執行計畫：P0 docs、A1／A2 匯入頁、B1／B2／B3 表頭排序；驗收在 04 UX121–UX128，本檔不定義規則）
   - `specs/18-nightly-e2e-d61-recovery-plan.md`（Issue #188 D61 契約落差之夜間全量 E2E 復原計畫：族 A 導覽 helper、族 B 淘汰選取器、族 C 幾何前提、族 D 空白星期契約；由 coordinator 依 Issue #188 派工，非獨立 D 決策條目）
4. **歷史 Review 與交接記錄**：`specs/reviews/*`（僅供脈絡參考，若有數字或推論與 04 §3 或 D24 衝突，以最新正式規格為準）。

第 2 層各文件各管其域：02 管計費規則、03 管資料模型與交易不變式、04 管驗收、09 管 UI 流程。09 對 01／03 的 UI 流程與設定生命週期放寬，僅限 D33/D60 授權且 09 §8 明列的範圍；02 計費規則與 03 §4 的不可變快照／交易不變式不因 09 改變。

### 核心業務決策原則
- **D17（最高原則）**：系統職責在於**照實呈現計算結果**與**顯眼標記不一致處**。ERP 登記可能有人為錯誤，正是需要藉由工具發現；嚴禁為了使計算結果吻合 ERP 而修改課表或扭曲計算公式。特例狀況交由人工開單處理。
- **D24（最新取整規則）**：衝堂扣天取整：同班各時段重疊先相加得出正扣天量 $d$，依其小數部分判斷：
  - $< 0.3$：不扣天
  - $0.3 \le \text{frac} < 0.8$：扣 $0.5$ 天
  - $\ge 0.8$：扣 $1.0$ 天
  最後轉為負扣天。原 Excel 負數 INT/MOD 公式導致實質門檻變為 0.2 / 0.7，屬歷史缺陷。
- **正式規則與單一現況留存模型（D60）**：
  - **單一現行規則**：系統計算全面採用 `erp-tag-v4`；舊版相容層、升級勾選橫幅與廢表已由 Migration 0012/0013 全數清除；優惠標記只讀「標籤」欄，不從備註 fallback，備註原文完整保留。
  - **單一現況模型**：SQLite 資料庫永遠只保留 1 筆最新啟用計算 Run、1 筆最新啟用學生名單與 1 筆最新課表設定版本；上傳名單預覽嚴格保留與前次現況名單之逐人異動明細 (`rosterDiff`)；在 `activateImport` 及 `applySettingsPreview` 交易內自動清理舊資料；全站移除 `/history` 路由，收斂為 3 頁 UI 與 11 條 API。
- **規則參數化**：每日 180 分鐘、0.3/0.8 門檻、課輔整日特例集中於 `ruleSet` 參數；變更參數需建立新版本並重算，舊 Run 結果不可變。P1 不做參數編輯 UI。

---

## 3. 資料保護與安全性邊界 (Data Privacy & Hard Boundaries)

- **敏感個資安全邊界**（2026-12-06 operator 對話裁決：個資不可上傳 repo 或公開介面，但 agent 對話輸出與本機儲存不受此限）：
  - **絕對禁止（零容忍）**：真實學生名單、學生代碼 (`personCode`)、姓名、電話、備註、身分證等個資，**絕對禁止**出現在 Git commit／commit message、任何納入版本控制的 repo 檔案（含測試、fixture、規格與報告；已 `.gitignore` 排除之本機 `/data/` 等除外）、PR／Issue 的標題、內文與留言（**本 repo 為公開庫**）、CI 輸出與產物（artifacts），或任何公開／第三方雲端介面。於上述公開或入庫管道指涉案例時，僅能以來源座標（如「列 205」）或匿名代碼指涉。
  - **允許**：agent 與 operator 的對話回覆（例如對帳核對結果直接輸出學生姓名與明細）、本機終端機 stdout（如工具 TUI 明細），以及儲存在 operator 本機且不入版控的檔案（例如 `~/Downloads/`、已被 `.gitignore` 排除的專案根目錄 `/data/`）。
- **本機資料嚴格隔離**：
  - 專案根目錄之來源 Excel 檔（`嘉義縣私立資優生文教機構.xlsx` 等）保留在本地，不可修改、不可 stage。
  - `~$*.xlsx` 鎖定暫存檔、`2026夏令營/`、`/data/`（含 SQLite 資料庫、來源副本與私有 evidence/）已被 `.gitignore` 排除，嚴禁強行加入。
- **測試資料規範**：
  - Git/CI 測試一律採用保形、匿名或合成 fixture。
  - ERP 檔案具有 100% `inlineStr`、無 `sharedStrings.xml`、缺 `<dimension>` 之特殊 OOXML 結構，測試 fixture 必須保留此原形特徵，避免因自製 fixture 掩蓋相容性問題。

---

## 4. 目錄結構與路徑約定 (Directory & Path Conventions)

- **規格文件目錄**：`specs/` 位於專案根目錄，保持單一權威來源，不複製多份，維持公開乾淨。
- **應用程式目錄**：所有產品程式碼位於 `web/` 子目錄（即 `/Users/cheerc/Projects/student-billing/web/`）。
- **資料儲存目錄**：專案根目錄 `/data/` 存放 SQLite 資料庫 (`app.sqlite`)、來源副本、私有 fixture、私有 evidence 與報告（被 `.gitignore` 排除）。
- **開發指令路徑**：所有 `npm`、建置、測試指令皆必須在 `web/` 目錄內執行。

---

## 5. 技術選型與環境 (Tech Stack & Environment)

- **Runtime**：Node.js 24 (本機使用 Node v24.21.0)。
- **Language**：TypeScript (啟用 strict 模式)。
- **Web Framework**：Next.js 16 (App Router)。
- **Database**：SQLite (使用 `better-sqlite3` native module，支援交易 rollback 與 migration)。
- **Data Validation & Parsing**：Zod (型別與 API 驗證), ExcelJS (串流讀取大型試算表)。
- **Testing Framework**：Vitest (單元與整合測試), Playwright Chromium (E2E 流程驗收)。
- **伺服器網路安全**：開發與測試伺服器一律僅監聽 `127.0.0.1` (localhost)，禁止綁定 `0.0.0.0` 或開啟公網 tunnel。

---

## 6. Git 工作流程與分支政策 (Git & Branching Policy)

- **短分支原則**：每個任務建立獨立短分支（如 `feat/t00-bootstrap`, `feat/t01-import`, `fix/issue-description`），自 `main` 簽出。
- **PR 與合併方式**：
  - 所有變更必須經由 GitHub Pull Request 提交。
  - 合併方式一律採 **Squash and merge**，維持 `main` 分支線性的任務交付歷史。
  - GitHub 免費方案之 private repo 無法開啟原生 Branch Protection，因此所有合併須經 **merge gate** 把關：**CI 通過**，且**審查裁決所指的 commit 等於要合併的 HEAD**（current-head 審查）。
- **Attribution 規範**：
  - Git Commit Message 結尾必須包含：
    `Co-Authored-By: Claude Code <noreply@anthropic.com>`
  - GitHub Pull Request 描述結尾必須包含：
    `🤖 Generated with [Claude Code](https://claude.com/claude-code)`

---

## 7. 團隊角色分工與審查政策 (Roles & Code Review Policy)

### 團隊角色與職責
- **Team Lead**：負責任務拆解、派工、Review 與 CI 收斂、最終 Merge 與階段交付；不直接修改產品程式碼。
- **Implementer**：負責功能實作、TDD 測試撰寫、PR 建立與 Rework 修正。
- **Reviewer**：負責獨立唯讀審查、驗證技術事實與規則落實，提出具體證據的 Verdict。

### 審查等級 (Review Class)
- **`dual` 審查（雙審查人）**：
  - 適用範圍：計算核心邏輯任務（**T03** 純規則計算 R01–R18、**T04** 啟用 Run 與雙軌差異報告）。
  - 要求：必須由**兩位不同的 Reviewer** 各自提交獨立的 `VERIFIED` 裁決。
- **`single` 審查（單審查人）**：
  - 適用範圍：基礎架構、資料匯入、UI 介面、設定維護、工具與文件（**T00, T01, T02, T05, T06, T07, docs**）。
  - 要求：由**一位 Reviewer** 審查並提交 `VERIFIED`。

### 審查作業標準
- **Reviewer** 必須在隔離的唯讀 worktree 中審查指定的 exact HEAD commit。
- 審查報告裁決僅能為 `VERIFIED`、`REJECTED` 或 `UNVERIFIED`。
- `VERIFIED` 與 `REJECTED` 必須包含 `### Evidence` 區塊，具體列出執行命令 (`ran:`) 與程式碼引文 (`cited:`)。

---

## 8. 測試與驗收門檻 (Testing & Acceptance Criteria)

### Full E2E 唯一執行契約（Issue #101；本機 = GitHub Nightly）

- **任何人或 Agent 執行「全量 Full E2E」時，唯一正式入口是在 `web/` 執行 `npm run test:e2e:full`。** `.github/workflows/nightly-e2e.yml` 必須呼叫**完全相同**的命令；本機和 CI 不得各自維護測試檔清單、skip、SQLite seed、`.next` 清理、retries、reporter、測試結果聚合與 coverage gate。
- `web/scripts/e2e-full.mjs` 是 full E2E orchestration SSOT：動態掃描 `web/tests/e2e/*.spec.ts`，檔案透過 `test:e2e:isolated` 每檔獨立 DB+server；最後合併 Blob/HTML/JUnit/JSON 並執行 fail-closed verifier。任何失敗／漏跑／未經核准 skip／報告缺失都不是 PASS。
- `npm run test:e2e:isolated`（無 args）及單檔命令僅供既有功能測試與針對性除錯，**不得**作為 full E2E merge/review/nightly 的驗收證據。針對性驗證必須明列檔名與測試數。
- 目前 E2E 使用 Chromium、serial、`retries: 0`，禁止以 rerun-to-green、測試隔離黑名單、blanket skip 或 `continue-on-error` 掩蓋 flaky。每檔隔離 SQLite 與 Next server；`.next` 在全量執行前清理；本機和 nightly 同一行為。
- CI/本機的 Node/OS、瀏覽器 shared libraries 前置安裝可以不同，但 **full E2E 測試執行入口與 coverage 驗收不能不同**。本機綠燈不代表 hosted Ubuntu 已驗證，必須記錄 exact HEAD/Node/Playwright/規格檔數/測試案例數/失敗證據。
- Nightly 固定 GitHub-hosted Ubuntu，schedule + 手動 `workflow_dispatch`，不在每個 PR 增加 full E2E gate；scheduled run 若紅，需追蹤原始失敗、run URL 與負責人，不得以手動重跑綠燈取消首次失敗證據。
- **開發 E2E、新增/刪除 spec、修改 runner、reporter、seed 或 CI workflow 前，一律先讀** `web/tests/e2e/CLAUDE.md`。如變更 full 流程，必須同時維護 root `CLAUDE.md`、`web/CLAUDE.md` 指引以及測試文件，確保本機／nightly 不分岔。

- **測試先行 (TDD)**：所有功能修改必須先建立重現問題或驗證規格之失敗測試 (RED)，實作完成後達到通過 (GREEN)。
- **Gate 工具與結果核實**：新 worktree 執行 gate 前，先確認 `web/node_modules` 存在且 TypeScript／Vitest 版本輸出符合工具身份；缺依賴時不得把 `npx` 的 exit code 0 當成通過。Gate 報告附實際執行的 test 數；未執行測試明確標示，不以空殼結果交付。
- **node 依賴不可 symlink**：新 worktree 需要 `node_modules` 時，只能 `npm ci`（約 1 分鐘），**或**以 `cp -Rc` 由既有副本共用。`cp -Rc` 的 `-c` 是 **macOS／APFS 專屬**（`clonefile(2)`，見 `man cp`；跨檔案系統或不支援 clone 的目標會自動退回完整複製），**GNU coreutils 的 `cp` 沒有這個選項**（實測 `cp: invalid option -- 'c'`）。因此：**僅限本機 APFS 上的 macOS；會在 `ubuntu-latest` 執行的測試或 script 一律不可使用**——CI 上請改用 `npm ci`（或 `cp -R`，代價是完整複製而非 clone 加速）。兩者都不可用 `-a`、不可用 `--symbolic-link`。本機 `cp -Rc` 的建議保留：它與 `npm ci` 產出的樹狀結構相同，差別只在 clone 共用區塊而非真複製，那個加速是本機開發實際需要的。

  ```bash
  # macOS／APFS：clone 加速（本機 worktree 準備）
  cp -Rc <既有副本>/node_modules <新 worktree>/web/node_modules
  # 跨平台（CI、任何會在 ubuntu-latest 執行的 script）：完整複製
  cp -R  <既有副本>/node_modules <新 worktree>/web/node_modules
  ```

  若 symlink 指向 filesystem root 之外的路徑，Turbopack 會 panic `Error [TurbopackInternalError]: Symlink [project]/node_modules is invalid, it points out of the filesystem root`，但 `test:e2e:isolated` 只會回 `Process from config.webServer was not able to start. Exit code: 1`，不指出真因——易誤判為測試失敗或依賴損壞而徒勞重灌。遇到 `webServer ... Exit code: 1` 且無測試失敗輸出時，先比對 `web/node_modules` 是否為 symlink，再懷疑其他原因。
- **禁止反向產生測試 Expected**：測試之預期結果必須依據規格獨立手算或驗證，絕對不可使用待測函式的輸出直接作為黃金標準。
  - **狹義 baseline 差異特徵化例外（operator 決策 `d-20260930131128030911-29` A 授權）**：僅允許不可變、pre-change baseline（如 D1 之 `8961c03`）之輸出資料用於鎖定重構前後業務欄位「未發生非預期改變」；此類 golden 嚴禁作算法正確性 oracle，且不得從新 HEAD 更新以掩蓋失敗；新規則／新行為／bug 修正之預期結果仍必須依規格獨立手算或外部驗證（詳細 provenance 見 `specs/04-tdd-acceptance.md` §8 UX34）。
- **真實樣本驗證**：477 筆真實學生資料之驗證僅於本機執行，驗收報告保存於私有報告中，不納入版本控制。
- **效能驗收標準 (477 人資料量)**：
  - 匯入解析至可查詢：$\le 3$ 秒
  - 完整重算：$\le 1$ 秒
  - 班級/學生篩選反應時間：$\le 200$ ms (經 07 指定暖機後 10 次 p95 評估)
- **效能門檻量測條件**：使用單檔、不與其他測試檔並行的獨立量測，記錄硬體、Node／瀏覽器版本、build 模式、輪數與統計方式（見 `specs/07` T07）。八條 API 量測路徑（`multivalue`、`options`、`options-mismatch`、`class-mismatch`、D65 排序 `sort-anqin-desc`、D66 `col-filter`、`sort-name`、`options-columns`）以 `npm run test:perf:isolated` 執行 production build／HTTP 量測，單輪 p95 必須 < 200ms；不含 UI render。並行下失敗後重跑到通過不算 PASS，獨立量測的失敗同樣須揭露，不以重試掩蓋。
- **誠實記錄未驗項**：未完成之項目（例如整本 Excel workaround 原生 golden、A4 點名表輸出）必須於驗收報告誠實揭露，嚴禁虛報完成。

---

## 9. 帳務比對輔助工具 (Billing Reconciliation Tools)

### 9.0 定位：side script，非專案組件

本節的兩台工具（`billing:compare`、`billing:compare:sessions`）都是**個人隨手使用的 side script**，供日後開新 session 時能直接取用的核對工具，**目前不屬專案交付方向的一部分**。因此：

- 不視為產品功能、不列入交付範圍、不隨產品版本演進維護。
- 維護優先度等同一般開發工具：能用、能重跑即可，不追求與產品同級別的覆蓋。實際防護只有 `tests/unit/compare-billing-report-parse.test.ts` 與 `tests/unit/compare-session-pricing-report.test.ts`。**不得**宣稱「型別或未定義變數由 lint 守護」：eslint 對 `.mjs` 未啟用 `no-undef`／`no-unused-vars`，且 `tsconfig` 未開 `checkJs`，`.mjs` 內的型別錯誤不會被 `npm run typecheck` 攔下（review F-NEW-5／F-minor-4 已實測確認兩者皆放行）。
- **不得自行推測 Run 語意**：兩支工具都先用 `parseSingleClassToken` 解析原始 token 語法；費率類別取該 Run 的 `classCategories`；課程語意取 `classSemantics`。系統採單一現況留存模型（D60），僅留單一 active run（舊 run 歷史與 `/history` 均已移除）。離班標記取 API 已解析的 `enrollment.withdrawalDate`。複寫解析必然漂移——review F-NEW-2 曾漏 `[5]` 並把 `[Starter]` 默默當成 5 天；F-minor-2 又以自訂 regex 重複偵測離班而與產品錨定行尾的寫法分歧。按堂計價工具的「折扣分派到哪一門課」同樣取 `parseSingleClassToken` 的 `baseName`（去方括號修飾），不自寫剝方括號的 regex。見 [03 §5.8](specs/03-architecture-api.md) 與 [06 D59/D60](specs/06-handoff-decisions.md)。
- 執行一律走 `npm run billing:compare` 或 `npm run billing:compare:sessions`（走既有 `tsx`）。裸 `node` 無法解析產品 TS 內部的無副檔名 import（`./types`），會 `ERR_MODULE_NOT_FOUND`。
- 若日後確認有長期需求，經 operator 決定後**另案**檢討是否正式納入專案；在此之前維持現狀。

### 9.1 什麼時候該想到用這台工具

若使用者提到下列任一情境，**先想到本工具並主動詢問是否要跑**，不要等對方記得指令：

- 要「對帳」「核對帳務」「比對財務報表」「比對帳」「核對實質帳務」。
- 手上有一份米豆奶匯出的**財務報表 XLSX**，想知道與計算結果差在哪。
- 問「某個班／某個學生的天數或折扣對不對」「報表跟我們算的不一樣」。
- 要做期中／期末核對、發單前核對、月中核對。
- **問的是美語或數學的折扣**（該生不在國小輔導的級距制度內）→ 改用 `billing:compare:sessions`。

**先問哪一台**：使用者通常只說「幫我對帳」而不指定科目。判斷依據是報表上開課的是哪一類班——**國小輔導（安親／課輔／寫功課）走 `billing:compare`，兒童美語／國小數學走 `billing:compare:sessions`**。若不確定，兩台都跑（皆為唯讀，互不影響）。

**使用方式**（使用者通常不需知道指令，只要把報表路徑給出即可）：

```bash
cd web
# 國小輔導（級距＋折扣）
npm run billing:compare -- --xlsx "<財務報表.xlsx>" [--out "<報告.html>"] [--base http://127.0.0.1:3000]
# 兒童美語／國小數學（僅折扣）
npm run billing:compare:sessions -- --xlsx "<財務報表.xlsx>" [--out "<報告.html>"] [--base http://127.0.0.1:3000]
```

**跑之前必須先確認兩件事**（缺任一項工具會失敗，細節見 §9.2）：

1. 本機伺服器已啟動（`npm run dev`）。未啟動時錯誤訊息為 `fetch failed`。
2. 已存在**完成的** active run。沒有時工具會明確回報「找不到 active run」。

跑完把產出的 HTML 路徑回報給使用者，並說明各類差異筆數；**不要**代使用者下結論哪一邊才對（D17）。

跑完後 agent 另依 skill「產出二」整理一份**給帳務人員的白話待確認清單 HTML**（三段：請優先處理／只有收費表不同／看一眼就好），與工具報告一併交付。依 operator 2026-12-06 裁決（詳見 §3），清單寫學生真實姓名以免對照出錯，輸出到 `~/Downloads/`（或本機 repo 外路徑）由使用者自行轉交，對話回報亦可直接寫學生姓名與明細協助核對；但**絕對不得**進入專案目錄、Git、PR／Issue、CI 或任何公開／第三方雲端介面。清單同樣不判定哪一邊正確（D17）。

### 9.2 工具細節

#### 兩台工具的差異

| 面向 | `billing:compare`（國小輔導） | `billing:compare:sessions`（按堂計價） |
|---|---|---|
| 比對科目 | 國小輔導（安親／課輔／寫功課） | 兒童美語、國小數學 |
| 計價方式 | 每週收費**級距**（週收費天數） | **堂數 × 單價**，無級距制度 |
| 比對欄位 | 週收費天數 ＋ 適用折扣 | **僅適用折扣** |
| 天數差異分類 | 有（`DAY_DIFF`／`BOTH_DIFF`／`TIER_UNPARSED`） | **不存在，不設該分類** |
| 一名學生 → 紀錄數 | 一筆 | **每筆學費列一筆**（雙科學生兩筆） |
| 報表金額欄 | 不需要 | 需要：欄 9.. 為**每班一欄**，依同名表頭定位 |
| 額外歸納 | 級距不符、重複報名、在席未開單（`ROSTER_NOT_BILLED`）、離班、寫功課 | 非標準折扣（期中補加收）、偏離列（`SESSION_ANOMALY` 與偏離旗標，見下）、在席未開單（`ROSTER_NOT_BILLED`）、班級未分類、系統無適用值 |
| 車資明細 | 無（另案） | HTML 報告獨立「車資明細」區塊：列出科目或明細含「車資」（`isFareItem`）的學生、班級、名目原文、金額，表尾筆數與合計；資訊列，不計入差異筆數／需人工判讀，不判定對錯（#241） |
| 加強班 | 無（另案） | 班名含「加強班」（去修飾後的基礎班名）的學費列**不進比對**，改以 HTML 獨立「加強班折扣」區塊逐生列出（折扣、扣款、在席未開單、並列該生國小數學折扣，僅收 Run 快照類別為 math 的班）；資訊列，不計入差異筆數／需人工判讀，不判定對錯。附加費用**依明細班名前綴歸屬**（前綴須等於該生實際開單的班才算；無前綴或前綴非班名，如「教材費 - 第一冊」，視為無法歸屬、維持掛到每一班，不丟棄） |

#### 按堂計價工具：需人工判讀集合（#236 擁有者裁決、#234）

需人工判讀是**一個集合**（`isNeedsHumanRecord`），統計卡「需人工判讀」、HTML 分頁「需人工判讀」、本機 TUI 待查清單共用同一判斷與同一個集合，三者筆數相等。HTML 歸納群組是該集合的**子集合**：每筆都至少落在一個群組、合起來涵蓋整個集合，但群組之間**可重疊**（例如同帶偏離旗標與非標準待查旗標者會同時出現在兩個群組），故各群組筆數加總可能大於統計卡數字。集合有三個來源：

1. **分類本身屬 needsHuman**（`defineCategories` 宣告）。
2. **偏離旗標 `deviation`**（#236）：學費列有下列任一偏離。檢驗範圍不同，不可一概而論：
   - **僅按堂計價班**（類別取 Run 快照的 `english`／`math`）：**堂數偏離**同班常規眾數（某堂數 ≥ 50% 為常規）、學費除以堂數**無法整除**、同班可整除列的**每堂單價不一致**（#238 暫行例外）。類別為 `care`／`none` 者不檢查；類別無法判定（缺快照或 `unset`）者不檢查並於說明註明「未執行」。**疑似月費班**（#275 擁有者裁決 2026-12-06）：按堂計價班若同班學費眾數為唯一最多、佔有金額與堂數之列 ≥ 50%，且該金額**除不盡堂數**的列 ≥ 3，判為疑似月費班（米豆奶對月費班也寫堂數；依報表數字判定，不以班名猜測，§9.0）。疑似月費班**不做**堂數偏離、整除、每堂單價三項檢驗，改查**同班月費一致**：學費不等於眾數者帶偏離旗標、標籤「月費不一致」；班級層級另於 HTML 頂端「疑似月費班：請確認是否為月費班級」區塊每班列一次（`compare` 回傳 `monthlyFeeClasses`），不計入差異筆數。
   - **報表上所有有學費列的班**（不看類別）：**學雜費（附加費用）偏離同班常模**——同班 ≥ 50% 學生收取同一非零金額即為常模，偏離者帶「<科目>偏離常模」標籤。
   - 原為 `MATCH` 者升級為 `SESSION_ANOMALY`（needsHuman 分類）；已是其他分類者（折扣差異、非標準折扣…）**不改分類**，只帶旗標——不改分類是為了不讓該列從原分類的計數與分頁消失（D17）。統計卡副標以「偏離（分類在他處）」列出。
3. **非標準待查旗標 `nonStandardPending`**（#234）：該學費列有非標準折扣明細，且兩邊折價率皆可判定而**不同**——此時分類歸 `DISCOUNT_DIFF`（硬性差異優先，不被非標準遮蔽），但仍留在需人工判讀集合。統計卡副標以「非標準（分類在他處）」列出；同時帶偏離旗標者只計入「偏離（分類在他處）」，副標各項加總等於卡片數值。

其他規則：

- 學雜費常模與學生合計**排除車資項**：品項的科目或明細文字含「車資」即為車資項（`isFareItem`，`shared/heuristics.ts`）。車資另表呈現（#241，見上表）。
- **需人工判讀 ≠ 全部待查**：未帶旗標的純 `DISCOUNT_DIFF`（兩邊折價率不同）是硬性差異，**不在**需人工判讀集合、也不出現在 TUI 待查清單，但同樣要人工核對。完整待查範圍是 HTML「僅差異」分頁＝「差異筆數」＝紀錄數 − `MATCH`，它涵蓋需人工判讀集合與純折扣差異（偏離的 `MATCH` 已升級，帶旗標者都不是 `MATCH`）。國小輔導工具沒有旗標機制，需人工判讀＝needsHuman 分類，`DAY_DIFF`／`DISCOUNT_DIFF`／`BOTH_DIFF` 同樣只在「僅差異」與各自分頁。

#### 計數口徑：紀錄數 vs 報表列數（#235）

- **按堂計價工具**：統計卡「報科學費筆數」＝報表學費列數（排除 `ROSTER_NOT_BILLED` 與 `EXCEL_NO_TUITION`，這兩類沒有對應的學費列），可直接與報表科目為「學費」的列數驗算。**加強班學費列已分流**（見上表），故報表科目為「學費」的列數 ＝ 報科學費筆數 ＋ 加強班學費列數（主控台會印出加強班學生數）。**紀錄數**＝學費列紀錄＋`ROSTER_NOT_BILLED`＋`EXCEL_NO_TUITION`，是分頁「全部」、「差異筆數」、「折扣一致」百分比的分母與主控台 `total` 所用的數字；兩者相差的就是這兩類紀錄。
- **國小輔導工具**：一生一筆；統計卡「報表學生總數」與主控台 `total` 同樣是紀錄數，**包含** `ROSTER_NOT_BILLED`（名單端反查推入，報表上沒有此人）。報表學生數＝`total` − `rosterNotBilled`。

#### 名單與報表的時間差、混合科目報表

- **時間差**：名單是 `asOfDate` 當下的快照，報表是一段期間的開單；HTML 中繼資訊的「網頁系統名單」與「核定發單日」（各生帳單日期的中位數）並列。落差可能表現為在席未開單、折扣差異或名單已無此人，**不預設是哪一種、也不預設哪邊正確**（D17）。工具不自動比較日期，由操作員比對帳單日期範圍與 `asOfDate`（步驟見 skill）。
- **加強班不屬混合雜訊**：按堂計價工具已自動把班名含「加強班」的列分流到「加強班折扣」區塊，不需拆報表。其他非美語／數學的班仍依下述處理。
- **混合科目報表**：兩台工具都**沒有**班別篩選參數（只有 `--xlsx`／`--out`／`--base`）。報表同時含輔導與美語／數學時，另一科目的列會被標為 `TIER_UNPARSED`（輔導工具）或 `UNKNOWN_CLASS`／`WEB_RATE_NOT_CONFIGURED`（按堂計價工具，依快照，見下），並進入差異筆數與需人工判讀；按堂計價工具的在席反查以報表上開單的班為準，但**只含 Run 快照類別不是 `care`／`none` 的班**：快照判為輔導（`care`）或不計費（`none`）的班不納入反查，不會對其在席生產生 `ROSTER_NOT_BILLED`（#251）；類別無法判定（`unset`、快照缺該班）的班仍反查、不靜默。美語與數學同報表時兩科都在範圍內。另一科目學費列的分類依快照：`care` → `UNKNOWN_CLASS`；`none`／`unset`／快照缺該班 → `WEB_RATE_NOT_CONFIGURED`。暫行作法見 skill（拆分報表，或只讀對應科目的列）；工具端篩選另案裁決，不在 #239 範圍。

#### 共通

- 前置條件：需先啟動本機伺服器（`npm run dev`）且已存在完成的 active run；報表工作表名固定為 `班級營收狀況`。
- 預設輸出 `~/Downloads/`，**不得**輸出至專案內或納入版本控制（工具會直接拒絕專案內路徑）。
- 差異分類一律在各自工具的 `defineCategories([...])` 宣告；badge、label、分頁、需人工判讀清單與主控台統計鍵名皆由其推導。新增分類時只改該處，不可各處各列一份。**機制共用、資料各列**：兩台的分類內容本就不同，那是資料而非重複實作。
- **本機 TUI 待查清單與個資安全邊界**：本機執行比對工具時，CLI 會在差異統計後輸出格式化的「需人工確認明細（本機 TUI 檢視）」，直接呈現真實學生姓名、人員代碼、班名與成因，供現場操作員即時核對。依 §3 邊界，本機終端機 stdout、agent 與操作員的對話回覆，以及儲存在本機 repo 外的檔案（如 `~/Downloads/`）**允許**包含真實姓名與明細；但 Git commit／commit message、任何納入版本控制的 repo 檔案（含測試／fixture）、PR／Issue 標題、內文與留言（本 repo 為公開庫）、CI 輸出與產物或任何公開／第三方雲端介面**絕對禁止**出現任何真實個資（個資零容忍），在這些管道中僅能以來源座標（如「列 205」）或匿名代碼指涉。

#### 兩台工具仍需在工具端手寫的表面（尚未接上推導）

- **國小輔導工具**（`compare-billing-report.mjs`）：統計卡的 `count()` 與 `INSIGHT_GROUPS` 的 filter 仍直接比 `statusCategory` 字面值，`insightGroup` 欄位目前只被測試讀取。
- **按堂計價工具**（`compare-session-pricing-report.mjs`）：`INSIGHT_GROUPS` 的**分組成員已改由 `CATEGORIES.groupOf` 推導**（群組的標題與提示仍手寫，那是業務判讀文字）。但統計卡仍是多個 `count('CATEGORY')` 字面值。

> 為何不一次接完：統計卡要決定「哪些分類值得獨立一張卡」，這是**閱讀優先序的判斷**，共用層無從推導；而兩台工具的卡片構成意圖不同。在只有兩個真實使用者的情況下先把機制做對（分組成員已推導），卡片選擇留待日後確有需求再接，避免先猜錯形狀。群組的**內容**（哪些分類屬於「需人工確認」）已由 `needsHuman` 與 `groupOf` 表達，不是漏接。

### 9.3 範圍邊界（維持 §1 負向範圍，不得擴張）

operator 已裁示本節工具為**產品外的離線輔助工具**，`§1` 之「不匯入財務報表、不自動對帳」**維持不變**。具體界線：

- **唯讀**：只讀取報表檔與本機 API，不寫入產品資料庫、不修改任何 Run 或計算結果。
- **非產品能力**：不屬產品功能，不得據此規劃自動對帳、報表匯入或雲端部署。
- **人工判讀**：報表與名單存在時間差（發單日 vs 匯出日），差異不預設任一來源為正確；成因標註僅列資料可佐證者，最終正確性由人工判定（延續 D17）。
- **不寫死個資**：script 內不得硬編碼任何學生姓名或人員代碼；差異說明一律由資料推導（詳見 `buildNotes`）。
- **不計算金額（暫行例外，失效條件：#118）**：按堂計價工具**不以單價比對系統**——系統端尚無每堂單價欄位（issue #118），金額兩欄仍僅作顯示值並標註不可驗證，不判定報表或系統哪一邊正確（D17）。依 2026-11-15 擁有者裁決（issue #238），**暫時允許**工具以報表自身數字做兩項「需人工檢查」的篩出，僅用於列出待人工確認項目、不作為單價比對依據：
  1. 學費除不盡堂數 → 列為需人工確認（異常）。
  2. 學費可除盡者，**同一班級**（取折扣前的學費列，不含折扣列）每堂單價應相同；不相同 → 列為需人工確認。
  3. 疑似月費班（#275，2026-12-06 擁有者裁決）：同班多數學費相同且除不盡堂數者，改查同班月費是否一致，不做第 1、2 項（判定門檻見 §9.2 偏離旗標）。
  適用範圍僅限**按堂計價班**（類別為兒童美語、國小數學）。安親、課輔為月費，不做「金額 ÷ 堂數」檢查；類別一律取該 Run 的 `classCategories` 快照（不以班名猜測，§9.0），類別為 `care`／`none` 者不檢查，類別無法判定（缺快照或 `unset`）者不執行也不靜默，維持其需人工的分類並於說明註明「未執行檢驗」。**期限**：系統新增每堂單價欄位（#118）後，重新評估本暫行例外（可能改為直接比對系統單價並移除此推算）。

#### D60 單一現況留存模型與快照契約（issue #122 已修正；#112 起語意隨版本而異）

系統依 D60 決策與 Migration 0012/0013 採單一現況留存模型，全站僅留存單一 active run（`erp-tag-v4`）。產品端 `applicableRateForClass` 對具快照能力之 run 走**快照優先**的路徑：以 `run_class_categories` 的快照判斷班級類別；**缺該班快照時回 `not_configured`（無法判定），不退回名稱映射**（03 §5.3.4）。此處嚴禁以當前班名猜測。

**固定 5 天對本班折扣的影響隨規則版本不同（#112）**：v3 下 `fixed_five_days === 1` 會使本班適用折扣回 10000 bps（Q7-A）；**`erp-tag-v4` 起不再如此**，本班折扣完全由 `category` 決定，`none` 班（即使固定 5 天）一律「未設定／無法判定」（02 §9A.3）。因此消費端（畫面 `SummaryTable`、兩台帳務比對工具）**必須把該 run 的 `ruleSetVersion` 一併傳入讀模型**，由 `homeworkDiscountDecoupled` 能力旗標分流；不得由消費端自行字面比較版本。

**原缺陷（已修）**：`GET /api/v1/runs/{id}` 未回傳 `classCategories`，兩台工具因此直接讀 `applicableEnglishBps`／`applicableMathBps` 等學生層欄位，等於**以當前班名重新推導**班級類別，繞過了快照。當快照與名稱映射不一致時，工具讀數會與畫面不同，且**不會產生任何錯誤**。

**分歧面有兩個欄位，不只固定 5 天**：

- `run_class_categories.fixed_five_days` 在 #112 起改由使用者勾選（§3.3 移除班名自動偵測後預設恆為 `false`）；歷史 run 快照保留當時的值，不回寫。
- `run_class_categories.category`（班級類別：care／math／english／none／unset）**同樣可被維護者手動覆寫**。因此不只改固定 5 天旗標會造成偏離，**手動改分類也會**——例如把某個兒童美語班手動改為 `care`，舊行為的工具仍會讀 `applicableEnglishBps`，而畫面會依 `care` 走安親／課輔分支。
- `run_class_categories.category` 在 **#157 起**新增第五個值 **`unset`（使用者尚未指定）**，並**移除班名自動偵測**（06 D53）：類別一律由使用者決定；未對應課表的班一律寫 `unset` 且一律產生 `CLASS_NOT_MAPPED`。舊快照保留當時寫入的值（可能含 `auto`），**讀取時視為 `unset`**，不回寫。

**修正內容**：`getCalculationRun` 載入層一併帶出該 run 的 `classCategories`（`/runs/{id}`、`/runs/current`、`/classes` 兩條以上路徑共用同一讀模型），兩台工具改為把快照傳入 `applicableRateForClass` 的正式路徑。快照形狀契約（底線命名、`fixed_five_days` 為數字 0／1、`undefined` 與 `[]` 語意分離）見 03 §5.3.4。

**工具端在無法判定時不得靜默**：拿到 `not_configured` 時，兩台工具一律標為需人工判讀的獨立分類（顯示為「無法判定」），**不落回「無折扣」、也不略過該筆**（D17：顯眼標記不一致處）。

### 9.4 檔案產出與樣式

報告樣式沿用 `web/src/app/globals.css` 的 design token 與元件版型（`.meta-panel`／`.stat-card`／`.data-table`／`.tabs`），不另立調色盤，以維持與系統一致的視覺語言。
