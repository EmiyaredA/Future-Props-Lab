import React, { useEffect, useMemo, useRef, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import {
  Boxes,
  Search,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  FileCode2,
  Folder,
  Link2,
  ArrowUpRight,
  X,
  Check,
  Info,
  RefreshCw,
  LoaderCircle,
} from "lucide-react";
import { demo } from "./demo.js";
import { makeTree, parents, searchProject, selectionInfo } from "./model.js";
import {
  ProjectOverview,
  InspectionPanel,
  ModuleStatistics,
  inventoryFiles,
} from "./InventoryPanels.jsx";
import { ArchitectureGraph } from "./Graph.jsx";
import "@xyflow/react/dist/style.css";
const token = () =>
  document.querySelector('meta[name="architecture-token"]')?.content || "";
async function requestProject(body) {
  const response = await fetch("/api/project", {
    method: body ? "POST" : "GET",
    headers: {
      "X-Architecture-Token": token(),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "读取项目失败");
  return data.demo ? demo : data;
}
function Dialog({ title, children, onClose, wide = false }) {
  const ref = useRef(null),
    closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    ref.current.querySelector("input,button")?.focus();
    function keyboard(event) {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key === "Tab") {
        const items = [
            ...ref.current.querySelectorAll(
              'button:not(:disabled),input,a[href],[tabindex="0"]',
            ),
          ],
          first = items[0],
          last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        }
        if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    }
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("keydown", keyboard);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={ref}
        className={`dialog ${wide ? "dialog-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="dialog-header">
          <strong title={title}>{title}</strong>
          <button
            className="icon-button"
            aria-label="关闭对话框"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
function ProjectDialog({ current, onLoad, onClose }) {
  const [path, setPath] = useState(current.project.root || ""),
    [mapping, setMapping] = useState(current.mappingPath || "");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onLoad(
        await requestProject({
          path: path.trim(),
          mapping: mapping.trim() || null,
        }),
      );
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="打开本地项目"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form onSubmit={submit} className="project-form">
        <p>读取源码与静态引用，不执行项目中的代码。</p>
        <label>
          项目目录
          <input
            autoComplete="off"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="输入目录绝对路径"
            required
            disabled={busy}
          />
        </label>
        <label>
          架构分组文件 <span className="muted">（可选）</span>
          <input
            autoComplete="off"
            value={mapping}
            onChange={(e) => setMapping(e.target.value)}
            placeholder="映射 JSON 的绝对路径"
            disabled={busy}
          />
        </label>
        <small>
          未指定映射时，先按目录分组。可由 Skill 整理架构分组后重新加载。
        </small>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="button"
            onClick={onClose}
            disabled={busy}
          >
            取消
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle size={15} className="spin" />
                正在扫描
              </>
            ) : (
              "打开项目"
            )}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
function SourceDialog({ file, line, onClose }) {
  const active = useRef(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "center" });
  }, [file.id, line]);
  return (
    <Dialog title={file.path} onClose={onClose} wide>
      <div className="source-meta">
        <FileCode2 size={14} />
        <span>{file.language}</span>
        <span>
          {file.evidenceOnly
            ? "扫描快照中的证据片段 · 只读"
            : "扫描快照中的源码 · 只读"}
        </span>
      </div>
      <div className="source-code" tabIndex={0} aria-label="源代码">
        {file.content.split("\n").map((text, i) => (
          <div
            key={i}
            ref={i + (file.lineOffset || 0) + 1 === line ? active : null}
            className={`source-line ${i + (file.lineOffset || 0) + 1 === line ? "is-target" : ""}`}
          >
            <span className="line-number">
              {i + (file.lineOffset || 0) + 1}
            </span>
            <code>{text || " "}</code>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
function Tree({ data, expanded, setExpanded, linked, focusId, onFile }) {
  const ref = useRef(null),
    tree = useMemo(() => makeTree(inventoryFiles(data)), [data]);
  function toggle(id) {
    setExpanded((old) => {
      const next = new Set(old);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  function keyDown(e, item) {
    const rows = [...ref.current.querySelectorAll('[role="treeitem"]')],
      at = rows.indexOf(e.currentTarget);
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const i =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? rows.length - 1
            : Math.max(
                0,
                Math.min(
                  rows.length - 1,
                  at + (e.key === "ArrowDown" ? 1 : -1),
                ),
              );
      rows[i]?.focus();
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      item.file ? onFile(item.id) : toggle(item.id);
    }
    if (e.key === "ArrowRight" && !item.file) {
      e.preventDefault();
      if (!expanded.has(item.id)) toggle(item.id);
      else rows[at + 1]?.focus();
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (!item.file && expanded.has(item.id)) toggle(item.id);
      else
        ref.current
          .querySelector(
            `[data-tree-id="${CSS.escape(parents(item.id).at(-1) || "")}"]`,
          )
          ?.focus();
    }
  }
  function render(branch, depth = 0) {
    return [...branch.children.values()]
      .sort(
        (a, b) =>
          Boolean(a.file) - Boolean(b.file) || a.name.localeCompare(b.name),
      )
      .map((item) => {
        const selected = linked.has(item.id),
          isFocus = focusId === item.id;
        return (
          <React.Fragment key={item.id}>
            <div
              role="treeitem"
              tabIndex={0}
              aria-label={`${item.file ? "文件" : "目录"} ${item.id}`}
              aria-level={depth + 1}
              aria-expanded={item.file ? undefined : expanded.has(item.id)}
              aria-selected={item.file ? selected : undefined}
              data-tree-id={item.id}
              className={`tree-row ${selected ? "is-linked" : ""} ${isFocus ? "is-focused" : ""} ${item.file && !selected && linked.size ? "is-muted" : ""}`}
              style={{ paddingLeft: 16 + depth * 16 }}
              title={item.id}
              onKeyDown={(e) => keyDown(e, item)}
              onClick={() => (item.file ? onFile(item.id) : toggle(item.id))}
            >
              {!item.file ? (
                expanded.has(item.id) ? (
                  <ChevronDown size={13} />
                ) : (
                  <ChevronRight size={13} />
                )
              ) : (
                <span className="tree-spacer" />
              )}
              {item.file ? <FileCode2 size={15} /> : <Folder size={15} />}
              <span className="tree-name">{item.name}</span>
              {isFocus && <span className="focus-mark" />}
            </div>
            {!item.file && expanded.has(item.id) && render(item, depth + 1)}
          </React.Fragment>
        );
      });
  }
  return (
    <div
      className="tree-scroll"
      role="tree"
      aria-label="项目代码结构"
      ref={ref}
    >
      {render(tree)}
    </div>
  );
}
export function App() {
  const [data, setData] = useState(demo),
    [selection, setSelection] = useState({ kind: "group", id: "save" }),
    [allTree, setAllTree] = useState(false),
    [expanded, setExpanded] = useState(
      new Set(demo.groups[0].files.flatMap(parents)),
    );
  const [inspector, setInspector] = useState(null);
  const [modal, setModal] = useState(null),
    [query, setQuery] = useState(""),
    [searchOpen, setSearchOpen] = useState(false),
    [resultIndex, setResultIndex] = useState(0),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const searchRef = useRef(null),
    panelRef = useRef(null),
    info = useMemo(() => selectionInfo(data, selection), [data, selection]),
    linked = useMemo(() => new Set(info.files), [info]);
  const focusId = selection?.kind === "file" ? selection.id : info.files[0],
    activeFile = data.files.find((f) => f.id === focusId),
    results = useMemo(() => searchProject(data, query), [data, query]);
  function load(next) {
    setData(next);
    setInspector(null);
    const first = next.groups.find((g) => g.files.length),
      s = first
        ? { kind: "group", id: first.id }
        : inventoryFiles(next)[0]
          ? { kind: "file", id: inventoryFiles(next)[0].id }
          : null;
    setSelection(s);
    setExpanded(new Set(selectionInfo(next, s).files.flatMap(parents)));
    setAllTree(false);
    setNotice("");
    setQuery("");
  }
  useEffect(() => {
    requestProject()
      .then(load)
      .catch((e) => setNotice(e.message));
  }, []);
  useEffect(() => {
    function key(e) {
      if (
        e.key === "/" &&
        !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!searchOpen) return;
    const handle = (e) => {
      if (!searchRef.current?.closest(".search-wrap")?.contains(e.target))
        setSearchOpen(false);
    };
    document.addEventListener("pointerdown", handle);
    return () => document.removeEventListener("pointerdown", handle);
  }, [searchOpen]);
  function inspectSource(ref) {
    const file = data.files.find((f) => f.id === ref.path);
    if (file) setModal({ kind: "source", id: file.id, line: ref.line });
    else if (ref.text)
      setModal({
        kind: "evidence",
        file: {
          id: ref.path,
          path: ref.path,
          content: ref.text,
          language: "依据",
          evidenceOnly: true,
          lineOffset: (ref.line || 1) - 1,
        },
        line: ref.line,
      });
    else setNotice("该文件未保留可预览源码；盘点与计数不受影响。");
  }
  function select(next, fromSearch = false) {
    setInspector(null);
    setSelection(next);
    const files = selectionInfo(data, next).files;
    if (!allTree && (next.kind !== "file" || fromSearch))
      setExpanded(new Set(files.flatMap(parents)));
    if (fromSearch) {
      setExpanded((old) => new Set([...old, ...files.flatMap(parents)]));
      setQuery("");
      setSearchOpen(false);
      searchRef.current?.blur();
    }
  }
  useEffect(() => {
    if (selection?.kind === "file")
      panelRef.current
        ?.querySelector(`[data-tree-id="${CSS.escape(selection.id)}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [selection, expanded]);
  function toggleTree() {
    setExpanded(
      new Set(
        (allTree ? info.files : inventoryFiles(data).map((f) => f.id)).flatMap(
          parents,
        ),
      ),
    );
    setAllTree(!allTree);
  }
  async function refresh() {
    if (!data.project.root) return;
    setBusy(true);
    try {
      load(
        await requestProject({
          path: data.project.root,
          mapping: data.mappingPath,
        }),
      );
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">
            <Boxes size={19} />
          </span>
          <h1>代码架构</h1>
          <span className="header-separator" />
          <span className="project-name" title={data.project.root}>
            {data.project.name}
          </span>
          {data.project.sample && <span className="sample-tag">示例</span>}
        </div>
        <div className="topbar-tools">
          <div
            className="snapshot"
            title={`分析输入：${data.snapshot.analysisInputHash || data.snapshot.id}\n源码指纹：${data.snapshot.sourceHash || data.snapshot.id}\n提交：${data.snapshot.commit || "未关联"}\n扫描时间：${data.snapshot.scannedAt}`}
          >
            <span className="status-dot" />
            快照 <code>{data.snapshot.id.slice(0, 8)}</code>
          </div>
          <div className="search-wrap">
            <Search size={15} />
            <input
              ref={searchRef}
              role="combobox"
              aria-label="搜索模块或源码"
              aria-expanded={searchOpen && !!query}
              aria-controls="search-results"
              aria-activedescendant={
                results[resultIndex] ? `result-${resultIndex}` : undefined
              }
              value={query}
              placeholder="搜索模块或源码"
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
                setResultIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearchOpen(false);
                  e.currentTarget.blur();
                }
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setResultIndex((i) => Math.min(i + 1, results.length - 1));
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setResultIndex((i) => Math.max(0, i - 1));
                }
                if (e.key === "Enter" && results[resultIndex]) {
                  e.preventDefault();
                  select(results[resultIndex], true);
                }
              }}
            />
            <kbd>/</kbd>
            {searchOpen && query && (
              <div
                className="search-results"
                id="search-results"
                role="listbox"
              >
                {results.length ? (
                  results.map((r, i) => (
                    <button
                      key={`${r.kind}:${r.id}`}
                      id={`result-${i}`}
                      role="option"
                      aria-selected={i === resultIndex}
                      className={i === resultIndex ? "is-active" : ""}
                      onMouseEnter={() => setResultIndex(i)}
                      onClick={() => select(r, true)}
                    >
                      {r.kind === "file" ? (
                        <FileCode2 size={16} />
                      ) : (
                        <Boxes size={16} />
                      )}
                      <span>
                        <strong>{r.label}</strong>
                        <small>{r.detail}</small>
                      </span>
                    </button>
                  ))
                ) : (
                  <p>没有匹配的模块或源码</p>
                )}
              </div>
            )}
          </div>
          <button
            className="button"
            onClick={() => setModal({ kind: "project" })}
          >
            <FolderOpen size={15} />
            打开项目
          </button>
        </div>
      </header>
      <ProjectOverview
        data={data}
        inspector={inspector}
        onOpen={setInspector}
      />
      <main className="board-layout">
        <section className="architecture-panel">
          <div className="panel-header">
            <div className="section-title">
              <h2>系统架构</h2>
            </div>
            <div className="panel-actions">
              {!data.coverage && data.diagnostics.length > 0 && (
                <button
                  className="text-button diagnostics-button"
                  onClick={() => setModal({ kind: "diagnostics" })}
                >
                  <Info size={14} />
                  {data.diagnostics.length} 项扫描说明
                </button>
              )}
              {data.project.root && (
                <button
                  className="icon-button"
                  aria-label="重新扫描项目"
                  title="重新扫描项目"
                  onClick={refresh}
                  disabled={busy}
                >
                  <RefreshCw size={15} className={busy ? "spin" : ""} />
                </button>
              )}
            </div>
          </div>
          <ReactFlowProvider>
            <ArchitectureGraph
              data={data}
              selection={selection}
              info={info}
              onSelect={select}
            />
          </ReactFlowProvider>
          <footer className="graph-footer">
            <span>
              <span className="legend-line" />
              静态代码引用
            </span>
            <span>{data.groups.length} 个分组</span>
          </footer>
        </section>
        <aside className="code-panel" ref={panelRef}>
          {inspector && (
            <InspectionPanel
              data={data}
              view={inspector}
              onBack={() => setInspector(null)}
              onOpen={setInspector}
              onSource={inspectSource}
            />
          )}
          <div
            className="code-tree-content"
            style={{ display: inspector ? "none" : "flex" }}
          >
            <div className="panel-header">
              <div className="section-title">
                <Link2 size={15} className="accent" />
                <h2>代码结构</h2>
              </div>
              <button className="text-button" onClick={toggleTree}>
                {allTree ? "返回关联路径" : "查看完整树"}
              </button>
            </div>
            <Tree
              data={data}
              expanded={expanded}
              setExpanded={setExpanded}
              linked={linked}
              focusId={focusId}
              onFile={(id) => select({ kind: "file", id })}
            />
            {selection?.kind === "group" && (
              <ModuleStatistics
                group={info.groups[0]}
                onInspect={() => setInspector({ kind: "metrics" })}
              />
            )}
            {selection?.kind === "edge" && (
              <section className="selection-details" aria-live="polite">
                <div className="detail-heading">
                  <strong>代码引用</strong>
                  <span className="muted">{info.evidence.length} 处</span>
                </div>
                <div className="evidence-list">
                  {info.evidence.map((r, i) => (
                    <button
                      key={`${r.from}:${r.line}:${i}`}
                      className="evidence-row"
                      onClick={() =>
                        setModal({ kind: "source", id: r.from, line: r.line })
                      }
                    >
                      <FileCode2 size={14} />
                      <span>
                        <strong>
                          {r.from.split("/").at(-1)}:{r.line}
                        </strong>
                        <small title={r.to}>
                          引用 {r.to.split("/").at(-1)}
                        </small>
                      </span>
                      <ArrowUpRight size={14} />
                    </button>
                  ))}
                </div>
              </section>
            )}
            {selection?.kind === "file" && (
              <footer className="code-source-action">
                {!info.groups.length && (
                  <span className="muted">架构图中暂无对应模块</span>
                )}
                <button
                  className="text-button"
                  disabled={!activeFile}
                  onClick={() =>
                    activeFile &&
                    setModal({ kind: "source", id: activeFile.id })
                  }
                >
                  {activeFile ? "打开源码" : "未提供源码预览"}
                  <ArrowUpRight size={14} />
                </button>
              </footer>
            )}
          </div>
        </aside>
      </main>
      <div className="app-status" role="status">
        <Info size={13} />
        {notice ||
          (data.project.sample
            ? "交互示例。打开本地项目后查看实际源码结构。"
            : "代码引用可追溯；动态调用与运行时行为不在本次扫描范围内。")}
      </div>
      {modal?.kind === "project" && (
        <ProjectDialog
          current={data}
          onLoad={load}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "source" &&
        data.files.some((f) => f.id === modal.id) && (
          <SourceDialog
            file={data.files.find((f) => f.id === modal.id)}
            line={modal.line}
            onClose={() => setModal(null)}
          />
        )}
      {modal?.kind === "evidence" && (
        <SourceDialog
          file={modal.file}
          line={modal.line}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "diagnostics" && (
        <Dialog title="扫描说明" onClose={() => setModal(null)} wide>
          <div className="diagnostics-list">
            {data.limitations.map((text, i) => (
              <p key={i}>{text}</p>
            ))}
            {data.diagnostics.map((d, i) => (
              <article key={i}>
                <strong>
                  {d.path || d.kind}
                  {d.line ? `:${d.line}` : ""}
                </strong>
                <p>{d.message}</p>
                {d.paths && <code>{d.paths.join("\n")}</code>}
              </article>
            ))}
          </div>
        </Dialog>
      )}
    </div>
  );
}
