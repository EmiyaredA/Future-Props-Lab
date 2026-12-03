# 接入与命令

以下示例省略重复的 `--project /absolute/project --json`；始终使用目标项目的绝对路径。

```sh
twp --project /absolute/project --json doctor
twp --project /absolute/project --json list
twp --project /absolute/project --json run --criterion feature.case
twp --project /absolute/project --json status RUN_ID
twp --project /absolute/project --json failures RUN_ID
twp --project /absolute/project --json evidence RUN_ID
twp --project /absolute/project --json observe RUN_ID --criterion feature.case --text '观察与局限'
twp --project /absolute/project --json run --parent-run-id RUN_ID --criterion feature.case
twp --project /absolute/project --json verify RUN_ID
twp --project /absolute/project --json export RUN_ID
twp --project /absolute/project serve
```

`run` 退出码：0 正常执行，1 断言失败或 flaky，2 配置/执行错误，3 中断。`verify` 的 0 才代表本次所选项满足证据、必要审阅与当前版本要求。标准输出为 JSON envelope，诊断写到 stderr。

功能目录 schema version 为 1。`features[].criteria[]` 至少包含 `id`、`title`、`expected`；`tests: []` 表示未覆盖。`tests[]` 用 `{executor,id}` 匹配显式标记，或 `{executor,file,title}` 匹配旧测试；从真实运行结果复制准确名称。

- Playwright：`info.annotations.push({type:'twp',description:'feature.case'})`。`test.step` 定义业务操作，`info.attach` 保存实际截图/视频/文件。trace/video 由被测项目配置开启。
- pytest：`@pytest.mark.twp('feature.case')`，可选 `twp_evidence.step` 与 `twp_evidence.attach`。插件由执行器加载。
- Vitest：旧测试按文件和 fullName 映射；JSON 中已有的 `meta.twpId` 可作为显式标记。
- k6：配置 `script`，映射 title 为 `Performance summary`。没有阈值不能声称性能达标，checks 失败不能忽略。

`evidence` 可要求 `steps`、`screenshot`、`video`、`trace`、`file`；`reviewRequired` 按需开启。关键业务截图有意义时才要求，不能用任意图片替代真实操作依据。

报告保存在目标项目 `.testwithproof/runs`。配置、测试脚本、验收标准和截图基线的修改都应可审阅；使用 Git 和运行指纹追溯变化，不覆盖历史运行。
