# 生图路线与证据

核对日期：2026-11-27。这些是写作分支，不是永久模型清单；每次执行以宿主当前能力为准。

## Seedream／火山图像

当前 Core 的 `generation_options` 为 `volcengine_image` 返回已启用模型及允许尺寸、参考数量；检查时原生分支限定 `doubao-seedream-4-5-251128`。不能因为供应商发布了更新模型就假设工坊已经支持。

围绕具体画面和编辑意图写自然语言；为多图说明各自用途，精确文字单独给出。组图、透明背景、遮罩、联网和图层拆分必须单独核对接口支持，不凭模型家族名启用。

来源：[火山图像生成 API](https://docs.volcengine.com/docs/ark/image-generation-api?lang=zh)；FPL Core 核对位置：`generation_catalog.py` 与 `providers/volcengine_image.py`，检查基线 `01342149e231`。

## GPT Image

明确区分生成和编辑；编辑用真实输入图片，说明保留内容与局部变化。文字按原样给出，背景透明等要求同时映射到支持的结构化参数。高输入保真、遮罩和多轮编辑随实际模型／入口核对，不保证构图或品牌细节绝对保持。

来源：[OpenAI 图像生成](https://developers.openai.com/api/docs/guides/image-generation)。本批仅提供适配指导，未验证 FPL 图像节点已开放该供应商路线。

## Gemini 原生图像

用可观察的目标画面描述任务，多轮修订明确延用哪张图和哪些部分；仅在宿主保留相应对话上下文时使用多轮语义。输入、输出图像模式与可用版本单独发现，不按昵称推断精确模型 ID。

来源：[Google 原生图像生成](https://ai.google.dev/gemini-api/docs/image-generation)。本批未验证 FPL 图像节点的直接接入。

## 其他生图模型

先核对准确模型／供应商及公开 schema，确定提示词、参考、遮罩、负面词、权重和参数的支持情况。保留同一创作目标，重写语法；缺少能力时列出替代路线及影响，不静默换模型或画风。
