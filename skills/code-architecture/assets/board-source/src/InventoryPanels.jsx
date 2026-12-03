import React, { useState } from "react";
import {
  Layers,
  FileCode2,
  ScanLine,
  ChevronRight,
  ArrowLeft,
  ChevronDown,
  ArrowUpRight,
} from "lucide-react";

export const number = (value) =>
  value == null ? "未采集" : value.toLocaleString("zh-CN");
const statusNames = {
  counted: "已计数",
  parsed: "已解析",
  unsupported: "暂不支持",
  skipped: "已跳过",
  unavailable: "工具不可用",
  changed: "变化待重扫",
  failed: "解析失败",
};
const categoryNames = {
  source: "自有源码",
  test: "测试与夹具",
  generated: "生成代码",
  "third-party": "第三方源码",
};
const categoryLabels = {
  language: "语言",
  framework: "框架",
  runtime: "运行时",
  build: "构建工具",
  storage: "存储",
  test: "测试工具",
};
export function inventoryFiles(data) {
  return (data.inventory || data.files).filter((x) => x.category !== "config");
}
function StackTags({ technologies, onOpen, active, limit }) {
  return (
    <div className="stack-tags">
      {technologies.slice(0, limit).map((tech) => (
        <button
          key={tech.id}
          className={`stack-tag category-${tech.category}`}
          aria-pressed={active === tech.id}
          aria-label={`技术栈 ${tech.name}`}
          title={`${categoryLabels[tech.category]} · 点击查看依据`}
          onClick={() => onOpen({ kind: "technology", id: tech.id })}
        >
          {tech.name}
        </button>
      ))}
      {technologies.length > limit && (
        <button
          className="stack-more"
          onClick={() => onOpen({ kind: "technologies" })}
        >
          +{technologies.length - limit}
        </button>
      )}
    </div>
  );
}
function overviewTechnologies(data) {
  const all = [...(data.technologies || [])];
  const score = (t) =>
    t.category === "language"
      ? data.metrics?.languages[t.name.toLowerCase()]?.code ||
        t.languageEvidence.length
      : new Set(t.references.map((r) => r.path)).size;
  all.sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
  const quotas = {
    language: 2,
    framework: 2,
    build: 1,
    storage: 1,
    runtime: 1,
    test: 1,
  };
  const visible = [];
  for (const [category, limit] of Object.entries(quotas))
    visible.push(...all.filter((t) => t.category === category).slice(0, limit));
  for (const t of all)
    if (visible.length < 8 && !visible.includes(t)) visible.push(t);
  return [...visible, ...all.filter((t) => !visible.includes(t))];
}
export function ProjectOverview({ data, inspector, onOpen }) {
  const [collapsed, setCollapsed] = useState(false);
  const own = data.metrics?.categories.source,
    parsing = data.coverage?.parsing;
  const technologies = overviewTechnologies(data);
  if (collapsed)
    return (
      <button
        className="overview-collapsed"
        onClick={() => setCollapsed(false)}
      >
        <ChevronRight size={14} />
        项目数据
      </button>
    );
  return (
    <section className="project-overview" aria-label="项目工程数据">
      <div className="overview-stack">
        <Layers size={20} />
        <div>
          <strong>技术栈</strong>
          {technologies.length ? (
            <StackTags
              technologies={technologies}
              onOpen={onOpen}
              active={inspector?.id}
              limit={8}
            />
          ) : (
            <span className="overview-note">暂无识别结果</span>
          )}
        </div>
      </div>
      <button
        className="overview-metric"
        onClick={() => onOpen({ kind: "metrics" })}
        aria-label="查看代码规模依据"
      >
        <FileCode2 size={20} />
        <span>
          <strong>自有源码</strong>
          <span>
            {own?.code == null
              ? "代码行数未采集"
              : `${number(own.code)} 行${own.status === "partial" ? "（部分）" : ""}`}{" "}
            · {number(own?.files)} 文件
          </span>
        </span>
        <ChevronRight size={14} />
      </button>
      <button
        className="overview-metric"
        onClick={() => onOpen({ kind: "coverage" })}
        aria-label="查看扫描范围"
      >
        <ScanLine size={20} />
        <span>
          <strong>静态解析</strong>
          <span>
            {parsing
              ? `${number(parsing.parsed)} / ${number(parsing.total)} 文件`
              : "未采集"}
          </span>
          {parsing && parsing.total > parsing.parsed && (
            <small className="coverage-warning">
              {number(parsing.total - parsing.parsed)} 个文件未解析
            </small>
          )}
        </span>
        <ChevronRight size={14} />
      </button>
      <button
        className="overview-collapse icon-button"
        aria-label="折叠项目数据"
        title="折叠项目数据"
        onClick={() => setCollapsed(true)}
      >
        <ChevronDown size={14} />
      </button>
    </section>
  );
}

function Evidence({ records, onSource }) {
  if (!records.length)
    return <p className="inspection-empty">未发现相关依据</p>;
  return (
    <div className="technology-evidence">
      {records.map((ref, i) => (
        <article key={i}>
          {ref.value && <strong>{ref.value}</strong>}
          {ref.scope && <small>范围：{ref.scope}</small>}
          {ref.note && <small>{ref.note}</small>}
          <button
            className="evidence-path"
            onClick={() => onSource(ref)}
            title={ref.path}
          >
            <code>
              {ref.path}
              {ref.line ? `:${ref.line}` : ""}
            </code>
            <ArrowUpRight size={13} />
          </button>
          {ref.selector && (
            <code className="evidence-selector">{ref.selector}</code>
          )}
          <code className="evidence-snippet">{ref.text}</code>
        </article>
      ))}
    </div>
  );
}

function TechnologyDetails({ tech, onSource }) {
  return (
    <>
      <div className="technology-title">
        <span className={`stack-tag category-${tech.category}`}>
          {tech.name}
        </span>
        <span>{categoryLabels[tech.category]}</span>
      </div>
      {tech.languageEvidence.length > 0 && (
        <details>
          <summary>
            语言识别 · {number(tech.languageEvidence.length)} 文件
          </summary>
          <Evidence records={tech.languageEvidence} onSource={onSource} />
        </details>
      )}
      <details open>
        <summary>清单声明 · {number(tech.declarations.length)} 处</summary>
        <Evidence records={tech.declarations} onSource={onSource} />
      </details>
      <details open>
        <summary>锁定版本 · {number(tech.locked.length)} 条</summary>
        <Evidence records={tech.locked} onSource={onSource} />
      </details>
      <details>
        <summary>
          源码引用 · {number(new Set(tech.references.map((r) => r.path)).size)}{" "}
          文件 / {number(tech.references.length)} 处
        </summary>
        <Evidence records={tech.references} onSource={onSource} />
      </details>
      <p className="inspection-footnote">
        以上为静态证据，未观察实际安装版本或运行状态。
      </p>
    </>
  );
}
function FileCounts({ data, onSource }) {
  const [open, setOpen] = useState(false),
    [limit, setLimit] = useState(50);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>文件计数与分类依据</summary>
      {open &&
        inventoryFiles(data)
          .slice(0, limit)
          .map((file) => (
            <article className="file-stat" key={file.id}>
              <button
                className="evidence-path"
                onClick={() => onSource({ path: file.id })}
              >
                <code>{file.path}</code>
              </button>
              <span>
                {categoryNames[file.category]} · {number(file.metrics?.code)}{" "}
                代码行 · {number(file.metrics?.comments)} 注释行 ·{" "}
                {number(file.metrics?.blanks)} 空行
              </span>
              <small>{file.classificationRule || file.captureReason}</small>
            </article>
          ))}
      {open && inventoryFiles(data).length > limit && (
        <button className="text-button" onClick={() => setLimit((n) => n + 50)}>
          再显示 50 个文件
        </button>
      )}
    </details>
  );
}
export function InspectionPanel({ data, view, onBack, onOpen, onSource }) {
  const title = {
    technology: "技术栈依据",
    technologies: "项目技术栈",
    metrics: "代码规模依据",
    coverage: "扫描范围",
  }[view.kind];
  const metrics = data.metrics,
    coverage = data.coverage;
  const tech = data.technologies?.find((x) => x.id === view.id);
  return (
    <div className="inspection-panel">
      <div className="inspection-header">
        <button className="text-button" onClick={onBack}>
          <ArrowLeft size={15} />
          返回代码结构
        </button>
        <h2>{title}</h2>
      </div>
      <div className="inspection-scroll" key={`${view.kind}:${view.id || ""}`}>
        {view.kind === "technology" && tech && (
          <TechnologyDetails tech={tech} onSource={onSource} />
        )}
        {view.kind === "technologies" && (
          <StackTags
            technologies={data.technologies || []}
            onOpen={onOpen}
            limit={Infinity}
          />
        )}
        {view.kind === "metrics" && metrics && (
          <>
            <p className="inspection-footnote">
              {metrics.tool.version || "scc 未准备"} · 按文件去重
            </p>
            {metrics.tool.message && (
              <p className="coverage-warning">{metrics.tool.message}</p>
            )}
            <div className="metrics-table">
              <div className="metric-table-head">
                <span>分类</span>
                <span>代码行</span>
                <span>已计数 / 文件</span>
              </div>
              {Object.entries(metrics.categories).map(([key, value]) => (
                <div key={key}>
                  <strong>{categoryNames[key]}</strong>
                  <span>{number(value.code)}</span>
                  <span>
                    {value.countedFiles} / {value.files}
                  </span>
                </div>
              ))}
            </div>
            <details open>
              <summary>语言分布</summary>
              {Object.entries(metrics.languages).map(([name, value]) => (
                <div className="metric-row" key={name}>
                  <span>{name}</span>
                  <span>
                    {number(value.code)} 行 · {value.files} 文件
                  </span>
                </div>
              ))}
            </details>
            <details>
              <summary>目录统计</summary>
              {Object.entries(metrics.directories).map(([path, value]) => (
                <div className="metric-row" key={path}>
                  <code title={path}>{path}</code>
                  <span>{number(value.code)} 行</span>
                </div>
              ))}
            </details>
            <FileCounts data={data} onSource={onSource} />
            <p className="inspection-footnote">
              自有源码按当前路径与生成标记规则识别；它不是作者或版权判定。未计数文件不按零行计算。
            </p>
          </>
        )}
        {view.kind === "coverage" && coverage && (
          <>
            <div className="metric-row">
              <strong>代码计数</strong>
              <span>
                {coverage.counting.counted} / {coverage.counting.total} 文件
              </span>
            </div>
            <div className="metric-row">
              <strong>引用解析</strong>
              <span>
                {coverage.parsing.parsed} / {coverage.parsing.total} 文件
              </span>
            </div>
            <p className="inspection-footnote">
              解析预算：5000 文件、单文件 512 KiB、总计 32
              MiB。计数与盘点独立，不支持引用解析的语言仍可计数。
            </p>
            <p className="inspection-footnote">
              盘点预算：5 万文件、单文件 16 MiB、总计 256 MiB。Git
              忽略项、依赖安装目录、构建和运行数据均排除。
            </p>
            {inventoryFiles(data)
              .filter(
                (x) =>
                  x.parseStatus !== "parsed" || x.countStatus !== "counted",
              )
              .map((file) => (
                <article className="file-stat" key={file.id}>
                  <code>{file.path}</code>
                  <span>
                    计数：{statusNames[file.countStatus] || file.countStatus} ·
                    解析：{statusNames[file.parseStatus] || file.parseStatus}
                  </span>
                  <small>
                    {file.captureReason ||
                      file.parseReason ||
                      file.countReason ||
                      "文件变化或工具不可用，待重扫"}
                  </small>
                </article>
              ))}
            {data.diagnostics
              .filter((x) => !["coverage", "read"].includes(x.kind))
              .map((d, i) => (
                <article className="file-stat" key={i}>
                  <code>
                    {d.path}
                    {d.line ? `:${d.line}` : ""}
                  </code>
                  <span>{d.message}</span>
                </article>
              ))}
          </>
        )}
      </div>
    </div>
  );
}
export function ModuleStatistics({ group, onInspect }) {
  if (!group?.stats) return null;
  const stats = group.stats;
  return (
    <section className="module-statistics" aria-label="所选模块统计">
      <strong>所选模块</strong>
      <div>
        <span>关联源码</span>
        <span>{number(stats.total.files)} 文件</span>
      </div>
      <div>
        <span>自有代码</span>
        <span>
          {number(stats.own.code)}
          {stats.own.code != null ? " 行" : ""}
          {stats.own.status === "partial" ? "（部分）" : ""}
        </span>
      </div>
      <div>
        <span>入向 / 出向引用</span>
        <span>
          {stats.incoming} / {stats.outgoing} 处
        </span>
      </div>
      <button className="text-button" onClick={onInspect}>
        统计按文件去重 · 查看口径
        <ChevronRight size={13} />
      </button>
    </section>
  );
}
