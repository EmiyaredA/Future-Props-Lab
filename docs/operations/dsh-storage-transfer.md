# FPL 到 DSH-FPL 的显式数据交接

此流程只导出正在使用的独立服务；不修改源数据库、迁移账本或受保护文档中心。目标 Core 与每个工坊由自己的维护入口导入，不能直接通过脚本改目标数据库。

先正常停写原生开发实例，并保存原启动方式的回执：

```sh
PYTHONPATH=backend uv run python -m scripts.storage_transfer pause --lifecycle-file .runtime/storage-source/lifecycle.json
```

`pause` 验证进程归属，正常退出后持有原生启动锁，防止导出期间重复启动。无活动任务才可交接。`resume --lifecycle-file <回执>` 释放维护锁，按回执恢复手动进程或 LaunchAgent，并验证本机健康。恢复可重复执行，不启动第二份服务。

`info --state-root <独立服务根> --models-root <本地模型根>` 只读统计范围。`export` 显式接受这两个根目录，以及 `--service core|visual|video|presentation|thought|galgame|annotation`、`--config`、`--transfer-key-file` 和 `--output`。密钥文件必须仅当前用户可读；不要把密钥放在命令行或输出中。配置用于由来源提供方解密并重新封装凭据，不输出原密钥。

Core 快照包含账号、全素材库、模型目录、历史、集成与本地权重/下载。工坊快照包含自己的业务、引用闭包内的素材及渲染记录。完整素材库是本次跨存储交接的必要封存范围：未引用原件、删除恢复文件和升级保留文件也需要保留。模型解释器与 uv 缓存属于可再生成环境，不作为用户数据复制，目标由所属安装器重建。

公开包格式为 v1；每个数据集保存行数和 SHA-256，原件逐文件保存长度和 SHA-256。表声明由各提供方显式给出，不读取全局 ORM 元数据。`complete-bundle --bundle <工坊包> --core-bundle <同一来源的完整包> --output <新空目录>` 可在不接触数据库的情况下补齐素材引用闭包，生成自包含的新包，不改写输入包。

目标映射必须明确主要来源账号，其他账号保持隔离。旧浏览器会话不迁入。旧任务、会话与日志只作为历史导入，不自动重放模型、Agent 或外部同步。原项目已经清理的临时上传不能重建，目标保留结果与缺失说明。

正式交接前，在隔离副本检查源/目标 SQLite 完整性、外键、迁移登记、记录数与原件摘要，并确认当前目标项目仍在。正式切换由 Core 的存储迁移任务执行，保留回执、切换前定位配置和原目录；就绪验证完成前不接收新写入。提交切换检查点之后不能自动回退新数据，应恢复任务完成服务核验。

源快照、传输密钥、演练数据和恢复点均为私有运行数据，放在忽略的 `.runtime/`，不提交。正式服务不能依赖 `.local/`。按[备份与恢复](production-deployment.md#备份与恢复)只保留当前已验证的恢复点；清理失败导出或演练副本前，先确认正式进程、导入任务和回退流程不再引用它们。原站恢复后与新应用不进行双向同步。

本机独立模型 Worker 通常使用 `.runtime/independent-services/host/local-models`，应从实际启动登记确认；旧的 `.runtime/local-models` 可能只属于已停用装配。来源 `info` 与 Core 导出先按已安装清单验证目录及权重，目录选错会在复制前拒绝。`export-models --models-root <实际 Worker 根> --output <新目录>` 可产生独立的模型补充快照，由停写的 Core 自有 `storage-import-models` 入口接收，保留版本与摘要回执。
