# 声音模型分支

核对日期：2026-11-27。工坊是否安装、启用某模型与供应商公开能力分别判断。

## Qwen TTS

先确认精确模型和模式。Qwen3-TTS 官方区分 CustomVoice、VoiceDesign、Base 路线，不能只凭 `local_qwen_tts` 推断当前安装版本或全部能力。支持 CustomVoice 的路线将台词、language、speaker 与可选 instruct 分离；声音设计和参考音色另按对应模式处理。

来源：[Qwen3-TTS 官方仓库](https://github.com/QwenLM/Qwen3-TTS)。当前宿主只暴露部分参数时以宿主 schema 为准。

## Zonos 本地路线

Core 的 `local_zonos_tts` 工作者检查基线 `01342149e231` 使用 Zonos3 相关运行库，不能照搬 Zonos v0.1 的完整 Python 调用。当前本地实现包含 speaker 模式、language、emotion 与 emotion_strength 等行为；精确可选值及是否支持当前机器由运行时决定。

将表演要求映射到明确支持的枚举／强度，不生成任意自造情绪 token；未知字段留在导演说明。官方旧版 [Zonos](https://github.com/Zyphra/Zonos) 仅作声音条件概念参考，不视为当前 FPL Zonos3 请求 schema。

## OpenAI TTS 等外部接口

若已接入支持 `instructions` 的 TTS 路线，将台词放 input、表演放 instructions，声音标识用真实支持的 voice。不同版本不共享全部参数。

来源：[OpenAI TTS 指南](https://developers.openai.com/api/docs/guides/text-to-speech)。未确认工坊接入时只交付提示词草稿，不能声称能直接生成。

## 其他 TTS、音乐与音效

针对用户指定的精确供应商和模型读取官方说明与当前 schema，记录 text/input、style/instruct、voice/speaker、参考音频／对应文本以及时长控制的映射。音色、语言和情绪可选值不能在多个模型之间照搬。仅支持文本合成时不提交音乐结构、SSML 或未公开的语速／情绪字段。
