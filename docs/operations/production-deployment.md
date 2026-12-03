# Mac 单机网站部署

Future Props Lab 使用单台 Mac、一个后端进程和 SQLite；浏览器为唯一客户端。正式数据库与素材位于项目 `.runtime/`，配置固定在 `backend/config.toml`，两者均不提交 Git。

## 构建与运行

1. 安装 Node.js 24、npm 11、Python 3.11+、uv、Git LFS 与支持 H.264/AAC 的 FFmpeg/FFprobe，运行 `npm run setup`。验收结果为依赖安装与 LFS 资产检查成功。
2. 新安装按 README 创建配置与管理员；已有桌面数据必须使用原配置和原密钥，不能生成替代密钥。桌面数据整体迁入使用 `scripts/website/data_transfer.py`，要求显式提供源、项目和报告目录；在原实例正常停机、释放锁及迁移状态定稿后使用。整体迁入保留完整恢复快照，核验 SHA256、SQLite 与原数据，不执行 SQL 写入。
3. 将 `[website].web_root` 设为 `.runtime/website/current`，运行 `uv run python scripts/website/frontend.py` 建立并校验首个共享构建。运行 `npm start`（或 `npm run dev`），本机固定通过 `http://127.0.0.1:3000` 登录，API 后端为 9001。
4. 运行 `npm run website:service -- install` 安装用户级 LaunchAgent。正式 Studio 的手动启动入口是 `npm run website:service -- start`。Mac 登录时使用同一份 LaunchAgent，`status` 显示实际运行路径。已固定线上版本的主机使用本机私有的启动登记，手动启动先核对登记、已安装定义和已加载定义，再复用或加载后台。两种启动方式都直接使用已有数据和构建。服务状态和 `/ready` 均成功才算启动完成。

正式入口在导入数据库前读取配置并持有 `.runtime/website.lock`。迁入后还持有原桌面目录的数据锁，阻止旧客户端误启动。存在待执行或漂移迁移时拒绝启动；迁移必须先在隔离数据验证，再按停机备份流程执行。服务不自动执行尚未核准的正式迁移。

使用 `npm run build:studio` 构建静态资源。主机可信监听和静态服务归 `studio/runtime/http/website.py`，
网站预检由 `scripts/website/serve.py` 执行。手动启动、停止、状态查询及安装管理使用 `npm run website:service`
的 `start`、`stop`、`status`、`install`、`uninstall` 子命令。历史桌面程序保留在归档分支。

日常开发和本机运行统一使用 `backend/config.toml` 与现有 `.runtime/`，不复制数据库、不生成替代密钥。`npm start`、`npm run dev` 以及兼容的 `dev:web` / `dev:backend` 都进入同一个进程管理器；后台服务也启动该入口。前端只监听回环 3000，后端固定回环 9001；端口占用时拒绝启动，不自动切换。后端 `/ready` 成功后才启动构建监听；任一子进程退出会清理整套服务。自动测试仍必须显式使用临时隔离数据库，不能读取现有数据。

前端源码变化触发串行构建。校验成功后原子切换，失败时继续服务当前构建。已打开的页面提示刷新；Uvicorn 只监视 `backend/` 与 `scripts/website/` 的 Python 代码，不监视数据目录。重载父进程持续持有数据锁，每个新 worker 在导入数据库运行时之前重新核验迁移；有未核准迁移时拒绝加载。重载会中断在途请求，不重新提交未知结果的模型任务。常规 TOML 或依赖变更需要正常停止并重新启动整套服务。可信本机的云控设置保存后，云控和编程智能体连接读取更新后的相关分组。

`scripts/website/development.py` 是共用单例启动器。本机前端、本机 API 与公网回环使用同一个 ASGI 应用和 Runner 生命周期。
`studio/assembly/website/public_access.py` 管理公网监听与专用 SSH，在网站生命周期结束时关闭。Compose 基础与叠加清单归
`deploy/compose/`。仓库清单的相对挂载以 `deploy/` 解析，封存清单以各自目录解析。管理装配继续识别迁移前登记的仓库基础清单路径。

正式部署文件放在 `.runtime/deployment/`：`releases/` 保存与线上镜像匹配的 Mac 代码副本，
`compose/`、`web-releases/`、`tools/`、`tls/` 和 `agent-admission/` 分别保存部署清单、网页版本、
工具运行环境、证书和发布门禁；`active-launch.plist` 是当前用户独占的 0600 启动登记。
正式数据库、素材及 Worker 回执继续使用 `.runtime/independent-services/`。`.local/` 仅用于可清理的
构建与验收中间结果，正式启动参数、工作目录、导入路径、挂载和符号链接不得引用其中的文件。
路径迁移保留线上代码及构建字节，备份受影响的配置与 LaunchAgent，更新登记和已安装定义；
涉及 Agent 后端时使用下文的空闲门禁，完成后核验容器实际挂载、已加载的 Worker 和本机／公网就绪。

## Mac 接电防休眠

需要 Mac 闲置时持续提供公网或云控服务的部署，可显式运行 `npm run host:awake -- install`。
此用户级 LaunchAgent 运行系统 `/usr/bin/caffeinate -s`，仅阻止接电时的系统空闲睡眠；
不阻止熄屏或锁屏，不保证合盖运行。它在用户登录时启动，独立于网站与云控连接的生命周期。

`npm run host:awake -- status` 查看运行状态，`stop` 停止当前登录会话的任务，`start` 重新加载。
`stop` 不撤销下次登录自启动；永久停用需先 `stop`，再移走
`~/Library/LaunchAgents/com.futureprops.mac-host-awake.plist`。该任务不会随网站默认安装或自动启用。

安装器保留历史任务标识，接管相邻 `remote-control` 的同名防休眠任务；其他目录的同名定义拒绝覆盖。
工作目录、启动登记和日志位于 `.runtime/host-awake/`，运行时仅依赖系统命令。
原启动配置及权限保存在该目录的 `rollback/<批次>/`，加载或运行核验失败时恢复原定义和原运行状态。
手动回退先 `stop`，用对应批次中的原 plist 恢复用户 LaunchAgent，再通过
`launchctl bootstrap gui/$(id -u) <原 plist 的安装路径>` 加载并核验 `launchctl print`。
整个操作只改防休眠任务，不重启业务服务，不迁移或删除任何业务数据。

## 公网

独立服务的本机热加载可通过 `npm run dev -- --public` 显式复用现有公网接入；
管理端需要额外指定 `--public-management`。参数仅影响当前开发进程，不修改持久开关或正式发布目录。
它沿用公网身份和权限边界，将页面与 HMR 转发到 Vite；启动条件、状态与退出方式见
[开发与验证流程](development-workflow.md)。下文的正式构建要求仍适用于正式部署。

`[website]` 配置正式 `web_root` 和 `public_enabled`；统一启动入口对当前进程固定使用后端 9001，不改写持久配置和密钥。`[remote_web]` 保留精确 HTTPS origin、回环 28081、SSH 专用连接及导入凭据标识；`enabled` 为旧兼容字段，自动公网启动由 `website.public_enabled` 控制。

本机与公网共享同一份静态构建和业务进程。部署 `scripts/website/Caddyfile.shared`，先用 Caddy 校验再重载。网关只终止 HTTPS，并通过现有 SSH 隧道代理页面、静态资源与 API。公网探针核对实际转发到的实例与构建。确认两边的 `/ready` 和 `/build.json` 后，再清理旧本地发布快照与云端静态程序目录。专用凭据在 `backend/web-access/credentials/`，目录 0700、文件 0600。

本机与公网根据实际监听 socket 分流。浏览器使用 Session 并保留 Cookie、Origin、CSRF 和账号归属校验；CLI／SDK／MCP 使用 Management API Key，仅能调用明确登记的业务白名单和自动化发现／资源链接接口。公网管理员也不能管理主机目录、Codex 配置、磁盘或隧道设置。转发头不能授予本机权限。

`/v1`、私人媒体和 SSE 不进入共享缓存。Hash 程序资源长期缓存，HTML 和清单重新验证。Mac 离线时公网返回离线响应。WebSocket、SSE、上传、Range 和无缓存策略均需验证。

公网要求匹配的正式构建清单、哈希与压缩资源。网关转发网站和程序资源，Vite 只用于本地工具链。
HTML 回退仅适用于页面导航，未知 API 和缺失程序资源返回原错误。主机管理菜单只在可信本机入口显示。

## Schema 迁移与账号恢复

- 网站 SQLite 默认位于 `.runtime/future-props.db`。用 `npm run db:migrate:check` 查看迁移状态。
  待执行迁移先在隔离库验证并定稿，停机备份后显式执行 `npm run db:migrate`，再启动正式网站。
- `0126_retire_visual_conversations` 永久清理兼容网站的旧视觉对话、附件引用、审批和该助手的模型日志。先在旧版本完成或取消旧对话并正常结算，再停机备份数据库；迁移报 `unsettled = 0` 时停止切换，回到旧版本完成结算后重试。独立部署还需按[服务迁移顺序](independent-services.md)统一升级。
- `0127_video_enhancement` 新增本地视频增强任务与片段检查点表。RelayVSR 入口要求目标 Mac 的 Metal 验收报告和固定运行时。
- `0128_local_video_providers` 扩展桌面模型目录的接入类型。FFmpeg 快版要求桌面进程可通过 PATH 调用支持 VideoToolbox 的 FFmpeg 和 ffprobe。
- `0130_local_zonos_provider` 为兼容网站扩展 ZONOS3 语音接入类型，按正式迁移流程执行。
  独立 Models 的 kind 字段无此 CHECK，不需要迁移；由本机管理员在管理中台显式安装模型，
  再由账号在模型页添加接入。ZONOS3 环境与 Qwen 隔离，权重及下载校验按固定清单执行。
- `0131_amadeus_instructions` 为兼容网站增加补充消息投递记录和运行输入就绪时间；独立 Amadeus 对应 `0005_run_instructions`。
  沿用停机备份和显式迁移流程，前端、Amadeus 与 Mac Worker 一并升级。历史迁移包含补充消息及回执，重启不自动重投未知记录。
- `0132_visual_previs_scenes` 在兼容网站登记视觉项目白模场景表。独立视觉服务对应 `0012_visual_previs_scenes`，升级按各自的显式迁移流程执行。
- `0133_visual_creative_workflow` 和独立视觉服务对应的 `0013_visual_creative_workflow` 新增分集剧本、设定卡，并给白模场景补可空来源字段。升级先隔离验收，停机备份 Visual 数据库和启动配置后显式迁移，再核验现有项目和白模。
- `0134_visual_account_asset_cards` 和独立 Visual 的 `0014_visual_account_asset_cards` 按项目原归属迁移卡片账号，保留卡 ID、内容和 revision。按停机备份与隔离验证流程升级，再核验同账号的设定库和项目入口。
- `0138_visual_card_voice` 和独立 Visual 的 `0018_visual_card_voice` 清除设定卡 JSON 内的 `facts`、`proposed_design`，只对包含旧字段的卡片推进 revision。语音引用为可空 JSON 字段，无新增表或素材文件变换。先在隔离副本验证，再按空闲门禁正常停写、备份受影响 Visual 库及恢复配置，显式迁移当前装配；公共契约变化后重新运行本机开发入口。新卡读写拒绝旧字段，旧归档导入丢弃它们。
- `0140_visual_return_storage` 对应独立 Visual 的 `0019`–`0025`，支持三层剧本、项目设定、设计副本、生成输入版本和素材清理回执。前后端与公共契约一起升级；先在隔离库验证再按实际装配显式迁移。六个桌面工坊迁回使用[数据交接流程](dsh-storage-transfer.md#从六个桌面工坊迁回-fpl)，不直接合并运行中的数据库；旧版本及冲突记录保存在私有恢复归档。
- `0136_visual_storyboards` 和独立 Visual 的 `0016_visual_storyboards` 新增项目分镜文档，保留现有画布、剧本、设定与输出。
  按当前运行装配选择迁移链，先在隔离副本验证迁移与恢复，再停写备份、显式迁移并核验原项目内容；不迁移停用的旧装配数据库。
- Schema 由 `db/migrations/` 维护。只在 `versions/` 追加迁移并更新 `registry.py`。已登记的 ID、顺序、SQL 和 checksum 保持完整。
  Schema 或持久化兼容性变更同步更新 ORM、注册表、测试和数据／API 文档。迁移包独立于应用运行时，可执行 schema 所需的
  确定性数据变换。日常数据管理走正式 API。禁止绕过应用写入持久数据库或手工伪造迁移状态。
- `npm run account -- create-admin|create-user|reset-password` 是账号引导与离线恢复入口。
  账号创建和密码重置调用与 HTTP 共用的正式用例，账号与模型目录在同一事务创建。数据库恢复保留原加密密钥。

## 备份与恢复

变更前列出会被改写的持久数据、配置、部署产物和恢复依赖，并记录可回退版本、备份范围及验证方法。按变更选择能完整回滚的最小范围。

- 仅修改代码或前端构建时，记录可回退的 Git 提交和构建 ID，确认旧构建可用或能按锁定依赖重建。日常启动、重启和状态查询无需生成备份。
- 仅修改配置、凭据或启动登记时，保存受影响文件的原件和权限。涉及数据库的凭据变更同时纳入相应数据库。
- 仅影响已明确的数据库时，走正式停写与迁移流程，保留受影响数据库的一致性副本、对应版本和恢复所需配置（包括原加密密钥）。正常停止相关服务和隧道并确认数据锁与数据库句柄释放后，再做离线复制。若同时改写素材或其他状态，把这些依赖纳入同一恢复点。
- 跨存储迁移或无法可靠隔离影响范围时，记录为什么需要完整封存。旧单体网站的完整回滚包包括 `.runtime/`、`backend/config.toml`、`backend/web-access/` 和恢复同版本所需的代码、依赖、前端构建及接入凭据。完整封存随运行目录保留账号素材、头像、历史、回收站、升级保留的旧文件、本地模型及模型推理输入输出。

核对备份文件的 SHA-256。涉及数据库时，在隔离环境检查 SQLite 完整性、外键和迁移账本。完整回滚包还须通过对应版本的隔离启动预检。需要完整封存的迁移用停写后的封存数据生成迁移计划，验证通过后再开始正式导入。回滚后核对本机及公网的 `/ready` 和 `/build.json`。

同一部署默认只保留最近一份已验证、可独立恢复的完整回滚包。先确认新包通过恢复验证，再核对启动登记和进程是否仍引用旧包，确认无依赖后按包清理。确有恢复用途的旧恢复点记录用途和到期条件。保持封存包和校验清单完整，历史验收只保留报告。

桌面整体迁入只从当时正在使用的 `Application Support/Future Props Lab` 取数，完整停机、备份和核验后迁入。旧桌面目录及恢复快照保留到验收完成，禁止与仓库旧开发库合并。运行目录是正式数据，不作为迁移脚本或测试资产提交。

## 账号归属升级

- `0116_account_ownership` 是逻辑空间移除的唯一 schema 迁移，旧空间按唯一活动 Owner 归属；没有唯一 Owner 时拒绝迁移。
  历史迁移不改写，旧 Session 与 Management API Key 全部撤销。角色 `super_admin/admin` 合并为 `admin`，`member` 变为 `user`。
- 文件归属清单由 `studio/apps/asset_library/storage/layout/account_upgrade.py` 和正式布局 API 执行，路径为 `accounts/<user-id>/`。
  迁移期间仅允许身份与管理员布局升级接口，后台任务不启动；逐文件校验后落盘，拒绝链接和异内容覆盖，保留原文件作恢复副本。
  完成后必须重启应用；开发测试只使用隔离数据库，禁止自动升级或重启未核准的正式实例。

## 独立管理侧切换门禁

管理服务加入多服务部署时，必须先在隔离目录验证 Identity 的会话用途迁移、管理自有迁移、独立程序清单、管理与业务两条网关的来源边界、Mac worker 回执恢复，以及停止业务后 Identity/Models/Management 仍可用。使用管理 Compose 叠加清单，容器不挂 Docker Socket 或主机目录。正式数据的统一停机导出/导入与切换仍由多服务迁移流程执行；不得复制整个旧库或由开发启动命令自动迁移。旧 LaunchAgent 运行时新管理启动器拒绝安装或启动，不能自动接管正式实例。

## 独立 App 的前端热发布与 Agent 空闲窗口

独立 App 的前端资源按 `/_apps/<app>/<build-id>/…` 提供。每个 App 只挂载自己的版本目录（容器内只读），
`current` 指定新页面使用的构建。打开的旧页面继续请求原构建的资源；该版本通过校验且 API 契约和服务镜像一致时可以继续提交。
遇到不兼容契约，应用返回更新提示，用户选择重载时同一标签页会恢复 Amadeus 的会话和草稿。
不要为纯前端变更重启容器、Mac Worker 或刷新用户浏览器。独立 Happier 使用自己的发布流程。

首次接入要分别登记当前运行的构建和上一版回退镜像。使用各容器实际部署的静态目录副本执行
`uv run python scripts/website/app_web_release.py --root <版本根目录> seed <app> <已部署构建目录>`。
运行 `compose-override <app> …` 生成只读挂载清单，配置到 `FPL_WEB_RELEASES_COMPOSE`。
在 Mac 上准备专用 `FPL_AGENT_ADMISSION_DIR`，建立其 `inflight` 子目录并授权两套容器运行用户创建和删除记录。
首次安装任务入口保护的旧实例不能确认暂停状态：先安排空闲窗口，暂停网关本机与公网入口中的 Agent 写入和其他私有新任务来源，
等在途请求结束，再使用下文脚本的 `--check` 只读检查 Amadeus 和 Agent Runtime 的数据库。只在两侧都没有待审批、待回答、运行、取消或执行中任务时接入挂载。
安装完成后，从两个容器内部查询 `/health` 验证确实使用同一暂停标记，再跑本机和公网及 Worker 就绪检查，最后恢复新任务入口。

后续纯前端发布先用 `npm run build:service --workspace web -- <app>` 生成候选。在隔离环境确认公共 API 没有变化，
并用 `stage <app> <候选目录>` 校验后登记候选。读取运行环境 `/_apps/<app>/current/build.json`，
用 `activate <app> <候选 ID> --expect <当前 ID> --api-sha256 <线上契约指纹>` 原子切换。
复核新页面的构建 ID、旧标签页的动态资源和业务请求。回退同样使用 `activate`，把上一构建作为目标。
发布和回退都不删除版本；清理是单独维护操作，先核实旧标签页的支持期限和回退依赖。
涉及后端契约变化时，先为所有受影响的前端准备匹配构建和回退版本，再按后端发布处理。新镜像自带的前端也要登记到版本目录；切换后用实际清单报告的构建 ID 和契约指纹对齐指针。

涉及 Amadeus、Agent Runtime、Worker、网关、Identity 或 Agent 调用的业务后端的切换，使用
`uv run python scripts/website/agent_backend_cutover.py <本机发布计划.json>` 包住已准备好的发布命令。
计划只在本机保存；字段为 `admission_dir`、`databases`（两个服务实际的 `service.db`）、
`admission_probes`（两套容器内 `/health` 命令）、`switch`、`health` 和 `rollback`（均为参数数组）。
`health` 要核验本次涉及的所有服务和 Worker 的就绪状态，失败返回非零。
存在未处理的工作或已经接收的写入请求时延后；暂停期间允许读回执，暂不接收新任务。
发布失败会在暂停期间运行回退和健康检查；无法确认健康时保持暂停，核验恢复后才由操作员重新开放。

### 视觉创作关联迁移

独立 Visual `0017_visual_creation_links`（兼容网站 `0137_visual_creation_links`）仅新增项目关联表；分镜 JSON 的选段和逐镜预演字段为可选，旧文档继续可读。先验证隔离迁移、快照和历史恢复，再通过现有 Agent 空闲门禁停写并备份受影响 Visual 库、配置和代码，显式运行当前装配的迁移命令。不要迁移已停用装配的数据库。恢复后核验既有记录、服务/Worker 就绪和 Agent 入口，再开放写入。

### 精确素材去重

兼容网站 `0139_asset_content_identity` 与独立 Assets `0021_content_identity` 仅新增内容指纹、操作记录和原件保护表。先在隔离库运行迁移与重试/恢复测试，按实际装配备份受影响的 Assets 数据库、配置和源码，使用已登记的 CLI 显式迁移。不要迁移停用装配。

通过 `python -m scripts.maintenance.visual_material_dedupe inspect --output <报告>` 审计当前账号视觉项目，再用同一 `--operation` 执行 `apply --recovery-dir <.runtime/恢复目录>`。脚本检查任务、冻结历史、输入槽和别名冲突，先以 CAS 迁移卡片与画布，再清理允许删除的 ID。需要恢复时调用同一操作的 `restore --group <内容键>`；遇到新的用户修改停止恢复，不覆盖。保留原件与操作日志属于恢复依赖，不能作为普通重复副本删除。
