# 演示工坊首页主视觉

- 文件：`hero.png`
- 尺寸：1752 × 897（PNG，带 alpha 透明通道）
- 生成方式：内置 Image Gen；`transparent_background: true`
- 参考：`/Users/tonghao/Projects/fpl-workspace/.local/workshop-home-concepts/presentation-home.png`
- 内容：主视觉画板、幻灯片、缩略图架与台面；不包含吉祥物和页面 UI。吉祥物由 Core 动画独立叠放。

## 完整生成提示词

```text
Use case: compositing. Asset type: production transparent PNG hero illustration for a presentation workshop homepage. Image 1 is an approved homepage layout and visual reference. Generate ONLY the right-side illustration, NOT the full UI: three premium presentation slide boards on a small warm cream ledge with subtle easel grounding and tiny slide thumbnails in front. Main large slide at left/center reads "向光而生" in expressive dark Chinese serif type, with beautiful sunlit ivory architectural arches and a sprig of foliage shadow on the right half, short small subtitle "以空间之美，探索人与环境的和谐。". The large main slide is slightly counterclockwise tilted and rests on a small pale wood easel. Behind at upper-right a cream slide with title "从灵感到行动", three restrained organic pastel shapes holding lightbulb, sprout and flag icons connected by arrows. In front at lower-right another cream slide says "每一步，都算数" and has an elegant modest terracotta rising bar chart with a thin arrow. Three little slide thumbnail pictures rest in a tiny wood rack along the lower ledge. Match reference composition, cream paper frames, brass clips, soft warm contact shadows, terracotta thin connecting line, warm orange and sage pastel accents, readable Chinese typography INSIDE slides only. Keep the whole vignette bounded with transparent margins, aspect ratio landscape around 1000x550, front facing, all objects unclipped. The lower-left foreground must remain clear so the original animated mascot can be overlaid there later. CRITICAL: NO mascot, no cat girl, no character, no outer page background, no app header, no side navigation, no buttons, no CTA, no recent-project tiles or extra UI. Only the slide illustration with ledge; transparent alpha everywhere outside objects.
```
