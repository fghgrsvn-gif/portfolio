# 作品集样例复跑

从压缩包解压后保留三个项目目录的相对位置。本包用 Node.js 24.21 与 MySQL 8.0.46 验证。彩镜需要 Node.js 22.13 或更新版本。Agent 本机启动器使用 Windows，需要把 `mysql.exe`、`mysqld.exe` 和 `mysqladmin.exe` 加入 PATH。

## 彩镜资料解读评测

```powershell
Set-Location color-mirror-evaluation
npm ci
npm test
npm run eval
```

`npm test` 检查 12 条测试，包括用例结构、引用匹配、回退和错配修复。离线报告的规则版预期命中 29/34 个关键片段，8 项模拟系统边界通过。结果会生成到该项目的 `reports/`。

样例保留数据结构、用例要求和校验逻辑。商品与成分文字、成分表和资料来源均为合成内容。网页上的真实模型结果来自原项目实测记录。

## B 站内容运营分析与查询 Agent

回到解压根目录，再运行以下命令。

```powershell
Set-Location bilibili-ops-agent
npm run eval
node src/cli.mjs --sample 85 --json
```

程序用独立的临时 MySQL 实例导入同级 `bilibili-content-ops/sql/` 下的建表 SQL 与样例数据。验收应通过 15 项，名单应有 3 条优先、7 条候补。85 号在校园学习组排第 2/14，日均新增播放 174.75 次。

SQL 样例重设了视频标题、标识、发布时间、快照时刻与初始播放量。对排名和评分覆盖率有影响的采集间隔、播放增量、评分状态均沿用原计算口径。

要在自己的测试库查看数据层，可以依次执行 `01_schema.sql`、`02_seed.sql`、`03_data_checks.sql` 和 `04_review_queue.sql`。已完成导入后，可重复运行后两份查询 SQL。

## 通过自己的账号做模型联调

两个项目都可按各自的 `run-live.ps1` 提示输入 HTTPS Chat Completions 接口地址和 API Key。默认 Agent 只验证一条问题，默认彩镜验证 F01。终端隐藏输入密钥，查询和评测报告保存在各自的 `reports/` 下。
