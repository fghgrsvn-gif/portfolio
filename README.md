# 吴莹莹的项目作品集

本仓库包含作品集网页和两个案例的可复跑样例。

- [作品集网页](docs/index.html) 展示彩镜评测，以及 B 站 SQL 分析与查询 Agent。
- [一页彩镜评测说明](docs/assets/color-mirror-evaluation.pdf) 记录原项目的评分规则、四条真实模型实测与回归结果。
- [样例运行说明](RUNBOOK.md) 包含安装步骤、测试命令和预期结果。

## 代码目录

| 目录 | 内容 |
| --- | --- |
| `color-mirror-evaluation` | 彩镜规则基线、证据校验、回退测试与合成资料 |
| `bilibili-content-ops` | MySQL 建表、去标识样例、数据核对与复核排名 |
| `bilibili-ops-agent` | 固定查询、路由校验和测试，加载同级目录的 SQL 样例 |

静态页面位于 `docs/`，包含样例代码压缩包。网页上的真实联调与离线评测分别标注。合成资料和去标识 SQL 数据用于复跑代码，原项目的真实实测记录见网页和评测说明。
