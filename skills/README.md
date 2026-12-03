# 项目 Skills

本目录保存项目维护的 Skill 原件。当前从 `fpl-workspace/fpl-resources/skills` 迁入
25 个完整包，共 53 个 `SKILL.md`，其中自动化总包包含 28 个可独立使用的子 Skill。

每个包保留原目录、相对引用、附件、脚本、资源描述、来源与许可声明。包内脚本不会因迁入而执行。
文件来源、字节数、SHA-256 与可执行标记见 [迁入清单](import-manifest.json)。清单记录本次导入基线，
后续正常维护 Skill 时不改写为新的导入原件。缓存与系统目录信息不属于 Skill 内容。

`future-props-lab-automation/` 继续是现有自动化 Skill 包的源码位置，其余包按原名称并列存放。
迁入保留资源原有草稿及许可状态，不代表公开发布。二进制附件使用 Git LFS。

在应用中使用时，通过「集成中心 → Skills」的 ZIP 导入入口安装到对应账号。
单个子 Skill 的 ZIP 以它自己的 `SKILL.md` 为根；总包 ZIP 保留其完整嵌套结构。
