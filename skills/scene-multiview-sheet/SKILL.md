---
name: scene-multiview-sheet
description: 为室内外场景先用 three.js 建立可复核的结构灰模并输出统一相机的多视图板，待用户明确确认后再将获批灰模写实化；用于要求跨视图空间一致性的场景设定板，不用于只需单张氛围图的请求。
---

# 两阶段场景多视图设定板

把空间一致性建立在同一个 three.js 场景上，而不是让图像模型分别猜测各个视图。流程有强制确认点：**阶段一交付后停止；只有用户在后续消息中明确确认，才能开始阶段二。**

## 开始前

- 先阅读 [references/scene-spec.md](references/scene-spec.md)，按其中的坐标、对象和相机契约建立 `scene-spec.json`。
- 用户指定输出目录时使用该目录。处于 Git 工作区且未指定位置时，先取得仓库根目录，并默认使用 `<repo>/.local/scene-multiview/<scene-slug>/`；运行前用 `git check-ignore` 确认该路径确实被忽略。若 `.local` 未被忽略，改用系统临时目录或询问用户，不得在仓库根目录创建 `scene-output/`、`output/` 等中间产物目录。
- 如果无法判断场景外轮廓、楼层关系或主要入口，先询问用户。其他不影响拓扑的信息可以合理暂定，但必须写入 `assumptions` 并在阶段一交付时列出。
- 不把模板或示例中的场景内容当作用户需求。版式只规定视图位置。

## 阶段一：结构灰模与用户对齐

1. 从描述和参考图提炼外轮廓、尺度关系、区域邻接、出入口、通道、构件数量与位置。使用米制右手坐标系建立结构灰模；只使用中性基础材质，避免在此阶段追求装饰细节。
2. 为同一模型定义五个视图：斜俯视整体、严格垂直正俯视、三个指向真实对象 ID 的局部视图。不得为局部图另造相似模型。
3. 保存规格后先校验，再渲染新版本：

   ```bash
   node scripts/scene_pipeline.mjs validate --spec /absolute/path/scene-spec.json
   node scripts/scene_pipeline.mjs render --spec /absolute/path/scene-spec.json --output /absolute/path/to/repo/.local/scene-multiview/<scene-slug>
   ```

4. 先逐张检查 `renders/overall.png`、`top.png` 和三个 `detail-*.png`，再检查 `model-sheet.png`：
   - 已知的圆形、方形和直角结构不能被横向或纵向拉伸；同一物件在不同视图中的固有比例必须一致。
   - 原始 PNG 尺寸必须与版式槽位一致；局部图必须是 `472×232`，不能靠 HTML/CSS 拉伸、裁切或压扁来填框。
   - 检查 `render-manifest.json`：所有 `requested` 与 `actual` 尺寸、纵横比必须一致，且 `sizingSource` 必须是 `explicit-output-contract`。
   - 所有构件均来自同一模型；俯视方向正确；局部能在整体图中定位；文字和假设准确。
   - 如果只有某类槽位同时出现窄条、压扁或异常留白，按“PNG 尺寸与纵横比 → 画布和合成缩放 → 相机参数 → 场景几何”的顺序诊断。低层输出契约未通过前，不得修改高层相机或几何来补偿。
5. 只有原始视图和整板均通过上述检查，才向用户展示该图、当前版本号、主要假设和文件路径。
6. **到此结束当前回合。** 明确请用户确认结构或提出修改。不得预先调用图像生成，也不得把“看起来还行”、沉默、无关回复或最初请求中的“直接出成品”当作确认。

### 修改循环

用户提出结构修改时，编辑规格源文件并重新运行 `render`。脚本会创建 `v002`、`v003` 等非破坏性版本，并把状态恢复为 `awaiting_approval`。展示最新灰模并再次停止等待确认。

## 确认边界

只有用户在看到当前阶段一产物后，明确表达“确认”“通过”“按这个进入第二阶段”或同等含义时，才运行：

```bash
node scripts/scene_pipeline.mjs approve --output /absolute/path/to/repo/.local/scene-multiview/<scene-slug> --version v001
```

省略 `--version` 时批准当前版本。批准会冻结该版本到 `approved/`。后续若改动几何、对象、相机或布局，必须渲染新版本并重新确认；旧批准不能沿用。

## 阶段二：整板写实化

1. 读取 `workflow-state.json`，确认状态为 `approved`，且 `approvedVersion` 对应用户刚确认的版本。只使用 `approved/<version>/model-sheet-clean.png`，不得使用未确认草稿。
2. 先用图像查看工具检查这张本地参考图，再使用内置图像生成工具做一次整板编辑。分类使用 `sketch-to-render`。提示词必须说明：
   - 输入图是唯一几何、构图和相机基准；保留五个视图区块及裁切关系。
   - 保留外轮廓、开口、通道、区域邻接、构件数量、所在侧、间距和比例。
   - 三个局部仍对应整体图中的同一对象。
   - 只增强 `finalStyle` 中有依据的材质、纹理、光照和阴影。
   - 不增加门窗、家具、植物、人物、装饰、文字、标志或水印；保留标题和标签安全区为空白。
3. 检查写实结果与获批灰模。明显漂移时只做一次针对性纠正；第二次仍不合格就停止并向用户说明，不继续消耗生成次数。
4. 把选定的无文字整板保存到场景目录，并用确定性排版补回准确文字：

   ```bash
   node scripts/scene_pipeline.mjs compose-final --output /absolute/path/to/repo/.local/scene-multiview/<scene-slug> --generated /absolute/path/generated-board.png
   ```

5. 展示 `final-scene-sheet.png`，报告最终路径、获批版本、最终提示词，以及使用了内置图像生成工具。若内置工具不可用，说明 CLI 备选需要 `OPENAI_API_KEY`，只有用户明确选择后才能切换。

## 不变量

- `workflow-state.json` 是跨回合真源；阶段二不凭聊天印象猜测审批状态。
- 结构修改必然撤销当前批准；材质写实化不得反向修改获批几何。
- 图像模型不负责最终文字。标题、标签和脚注均由排版器写入。
- 不覆盖旧版本。脚本生成递增版本或带序号的最终文件。
- 渲染版本采用事务式写入；失败或被中断的尝试不得出现在 `versions/`，也不得推进 `workflow-state.json`。
- 浏览器 viewport 不是渲染尺寸真源；每个视图必须使用版式槽位的显式宽高计算相机和 WebGL 画布，合成时只能等比显示。
- Git 工作区内的规格、HTML、PNG、状态文件和各版本统一放在已忽略的 `.local/scene-multiview/` 下，不污染仓库根目录或变更列表。
- 不编造尺寸、材质规格、时间、气候或施工结论；暂定内容始终显式标为假设。
