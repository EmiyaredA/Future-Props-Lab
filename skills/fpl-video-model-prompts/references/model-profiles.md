# 视频模型／工作流分支

核对日期：2026-11-27；本地契约基线 FPL Core `01342149e231`。下面的本地行为来自 `generation_catalog.py`、`providers/seedance_parameters.py`、`providers/autodl_workflows.py`、`providers/zealman_workflows.py`。执行时重新发现，不把本文当作实时模型目录。

## Seedance

Core 当前分支识别 `doubao-seedance-2-0-260128` 与 `doubao-seedance-2-5-260628`。不同版本的时长、参考数量、纯音频参考和首尾帧比例规则不同，读取实时 capabilities。

提示词表达具体事件、主体关系、动作顺序、空间和相机意图。对多模态参考逐一说明身份／动作／声音作用；视频编辑与延长需明确意图，同时满足当前入口的输入要求，不只追加“延长”二字。配音台词和环境声清楚区分。

供应商来源：[Seedance 2.0 指南](https://docs.volcengine.com/docs/ark/seedance-2-0-prompt-guide?lang=zh)、[Seedance 2.5](https://docs.volcengine.com/docs/ark/seedance-2-5?lang=zh)、[创建任务](https://docs.volcengine.com/docs/ark/create-video-generation-task-api?lang=zh)。供应商完整能力不等于工坊全部暴露。

## AutoDL H3

按精确 slug 分支：

- `minimax_h3_zm_titi`：单角色替换路线，源视频与单张角色参考；不能提交多主体追踪字段。
- `minimax_h3_zm_titim`：多角色替换路线，源视频与多图参考；支持 `workflow_parameters.video_subject_to_replace`。当前 FPL 校验要求英文描述，多对象英文逗号分隔，例如 `woman in red coat, man with black hat`。描述源片可见对象，不能只填目标角色中文名。该字段不是已验证的逐人逐图映射表，映射必须在代表镜头中核实。
- `minimax_h3_lightx2v`：首尾帧路线，当前适配器要求同时提供首帧和尾帧。
- `minimax_h3_lightx2v_no_pic`：文生视频路线，不接受参考图。
- `minimax_h3_image_audio_to_video`：单图加音频、对口型路线，当前不接收提示词，时长字段表示音频截取时长。
- `minimax_h3_zm_nono`、`zm_u30`、`zm_u24`、`zm_u08` 及其他多图多音频分支：各自读取参考数、音频格式、分辨率／比例组合和时长范围，不能互用参数。

自然语言可按“主体与参考关系、动作时间线、构图与运镜、整体声音、配乐”组织；这是写作结构，不是要求上传 JSON 字段。只有显式支持时才使用结构化声景字段。

角色替换分支需要配置临时参考上传服务时，由宿主已有机制交付；不另行上传用户素材到任意公共站点。

## ZEALMAN U17 / U06

当前 `U17-9图1视频3音频V1-api` 可接受视频参考，`U06-9图3音频-V5` 不接受视频参考；两者不支持首尾帧模式。U17 与 U06 的尺寸参数不同，分别读取 `megapixels/upscale_factor` 或 `width/height/seed` 等实际公开字段。当前不接收通用 `resolution/watermark/generate_audio` 控制。

按实际参考顺序说明作用；显示的 Picture/Video/Audio 编号不能当作后端节点 ID。不要把 U06 当作保留源视频动作的替换路线。

## Wan 动作迁移

当前 `wan2.2animate-v4-motion_retargeting` 适配器要求源视频和单图，不接收 prompt；时长与比例不是当前可提交控制项。返回空提示词并说明依赖素材准备，不能用长文本模拟多角色映射、场景替换或道具追踪。多主体操作需另选已验证路线或显式分层合成。

[Wan2.2 官方项目](https://github.com/Wan-Video/Wan2.2) 可用于了解模型体系，不能替代第三方工作流契约。

## 其他模型

若用户指定当前未接入的模型，先核对供应商与入口；可以提供明确标注未执行的提示词方案，但不要静默切换或声称该工坊已支持。新增模型按精确版本补充参考格式、时长、音频、编辑能力及来源，避免建立按品牌猜能力的规则。
