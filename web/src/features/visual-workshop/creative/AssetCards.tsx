import { invalidateFileScope } from "@features/files";
import { apiErrorMessage } from "@platform/api/errors";
import { useAccountId } from "@platform/auth/AccountAccess";
import { CustomSelect } from "@shared/ui/CustomSelect";
import { WorkshopSearch } from "@shared/ui/WorkshopAppChrome";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowDownAZ, Plus, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { visualWorkshopQueryKeys } from "../queryKeys";
import { cardsKey, listCards, type Card, type LibraryCardKind } from "./api";
import "./card-editor.css";
import "./card-library.css";
import { CardCleanupDialog } from "./CardCleanupDialog";
import { CardEditor } from "./CardEditor";
import { libraryFamilies } from "./cardFamilies";
import { cardKindInfo, libraryCardKinds } from "./cardKinds";
import { CardLibraryGroups } from "./CardLibraryGroups";
import {
  archiveCards,
  cleanupKey,
  pendingCleanups,
  type CardCleanup,
  type CardDeletionInput,
} from "./cardManagementApi";
import "./creative.css";
import emptyLibrary from "./design-library-empty.webp";
import {
  pendingDeletionEvent,
  readPendingDeletions,
} from "./pendingCardDeletions";
import { useCardCreation } from "./useCardCreation";
import { useCardNameSort } from "./useCardNameSort";

const emptyDescriptions: Record<LibraryCardKind, string> = {
  character: "把人物的外形、服装和参考图收在一张卡里，供各项目复用。",
  scene: "记录场景的空间、光线和陈设，方便在不同项目里复用。",
  prop: "保存道具的外观、材质和参考图，让不同项目使用同一套设定。",
  storyboard:
    "收藏单张分镜，记录机位、景别、动作与构图，供不同角色和项目复用。",
};

export function AssetCards({
  project,
  readOnly = false,
  fixedKind,
  initialCardId,
  onCloseCard,
  onOpenPrevis,
  onCreated,
}: {
  project?: string;
  readOnly?: boolean;
  fixedKind?: LibraryCardKind;
  initialCardId?: string;
  onCloseCard?: () => void;
  onOpenPrevis?: (id: string) => void;
  onCreated?: (card: Card) => Promise<void>;
}) {
  const client = useQueryClient();
  const key = cardsKey;
  const owner = useAccountId();
  const [unconfirmed, setUnconfirmed] = useState(() =>
    readPendingDeletions(owner),
  );
  useEffect(() => {
    const update = () => setUnconfirmed(readPendingDeletions(owner));
    update();
    window.addEventListener(pendingDeletionEvent, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(pendingDeletionEvent, update);
      window.removeEventListener("storage", update);
    };
  }, [owner]);
  const cards = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => listCards(signal),
  });
  const [selectedKind, setSelectedKind] =
    useState<LibraryCardKind>("character");
  const kind = fixedKind ?? selectedKind;
  const { label, icon: KindIcon } = cardKindInfo[kind];
  const [active, setActive] = useState<string | undefined>(initialCardId);
  const [archiveFilter, setArchiveFilter] = useState<
    "active" | "archived" | "all"
  >("active");
  const [managing, setManaging] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [managementBusy, setManagementBusy] = useState(false);
  const managementWorking = useRef(false);
  const [managementNotice, setManagementNotice] = useState("");
  const [deleting, setDeleting] = useState<{
    cards?: Card[];
    requestId?: string;
    pendingInput?: CardDeletionInput;
  }>();
  const pending = useQuery({
    queryKey: cleanupKey,
    queryFn: pendingCleanups,
    enabled: !readOnly && !initialCardId,
    retry: false,
  });
  const [filter, setFilter] = useState("");
  useEffect(() => {
    setSelected(new Set());
  }, [kind, archiveFilter, filter]);
  const creation = useCardCreation(kind, label, setActive, onCreated);
  const { busy: creationBusy, error, add } = creation;
  const busy = creationBusy || managementBusy;
  const sorting = useCardNameSort("library");
  const card = cards.data?.find((entry) => entry.id === active);
  const search = filter.trim().toLowerCase();
  const families = libraryFamilies(
    cards.data ?? [],
    kind,
    archiveFilter,
    search,
    sorting.sorted(kind),
  );
  const empty = cards.isSuccess && !families.length;
  const showIntro = empty && !search && archiveFilter === "active";

  const visibleCards = families.flatMap((family) => family.items);
  const selectedCards = visibleCards.filter((card) => selected.has(card.id));
  async function archive(entries: Card[], archived: boolean) {
    if (!entries.length || managementWorking.current) return;
    managementWorking.current = true;
    setManagementBusy(true);
    setManagementNotice("");
    try {
      const saved = await archiveCards(entries, archived);
      const byId = new Map(saved.map((card) => [card.id, card]));
      client.setQueryData<Card[]>(cardsKey, (old) =>
        (old ?? []).map((card) => byId.get(card.id) ?? card),
      );
      setSelected(new Set());
      setManagementNotice(
        `已${archived ? "归档" : "恢复"} ${saved.length} 张卡片`,
      );
      await Promise.all(
        ["visual-project-cards", "visual-project-settings"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    } catch (failure) {
      setManagementNotice(apiErrorMessage(failure));
    } finally {
      managementWorking.current = false;
      setManagementBusy(false);
    }
  }
  function applyCleanup(result: CardCleanup) {
    const removed = new Set(result.deleted_card_ids);
    const changed = new Map(
      result.changed_cards.map((card) => [card.id, card]),
    );
    client.setQueryData<Card[]>(cardsKey, (old) =>
      (old ?? [])
        .filter((card) => !removed.has(card.id))
        .map((card) => {
          const next = changed.get(card.id);
          return next && next.revision >= card.revision ? next : card;
        }),
    );
    setSelected(new Set());
    if (active && removed.has(active)) setActive(undefined);
    void Promise.all(
      [
        "visual-project-cards",
        "visual-project-settings",
        "visual-script",
        "visual-project-models",
        visualWorkshopQueryKeys.canvasPrefix[0],
        "visual-storyboard",
        "visual-creation-links",
        "visual-previs-scenes",
      ].map((key) => client.invalidateQueries({ queryKey: [key] })),
    );
    void invalidateFileScope(client);
    void client.invalidateQueries({ queryKey: cleanupKey });
  }
  const cleanupDialog = deleting && (
    <CardCleanupDialog
      {...deleting}
      onClose={() => {
        setDeleting(undefined);
        if (
          initialCardId &&
          !cards.data?.some((card) => card.id === initialCardId)
        )
          onCloseCard?.();
      }}
      onDeleted={applyCleanup}
    />
  );

  const createButton = !readOnly && (
    <button
      type="button"
      className="creative-primary"
      aria-label={`新建${label}`}
      title={`新建${label}`}
      disabled={busy || !cards.data}
      onClick={() => void add()}
    >
      <Plus size={15} aria-hidden />
      <span>新建{label}</span>
    </button>
  );

  const editor = card ? (
    <CardEditor
      key={card.id}
      project={project}
      onOpenPrevis={onOpenPrevis}
      initial={card}
      readOnly={readOnly}
      creation={creation}
      onDelete={(card) => setDeleting({ cards: [card] })}
      onClose={() => {
        setActive(undefined);
        onCloseCard?.();
      }}
      onChanged={(next) =>
        client.setQueryData<Card[]>(key, (old) =>
          (old ?? []).map((item) => (item.id === next.id ? next : item)),
        )
      }
      onVariant={async (parent) => {
        await add(parent);
      }}
    />
  ) : null;
  if (initialCardId)
    return (
      <>
        {editor}
        {cleanupDialog}
      </>
    );
  return (
    <section
      aria-label={fixedKind ? label : "设定卡"}
      className={`creative-card-library${kind === "storyboard" ? " storyboard-library" : ""}`}
    >
      <header className="card-library-toolbar">
        {fixedKind ? (
          <strong>通用{label}</strong>
        ) : (
          <div
            className="card-library-categories"
            role="group"
            aria-label="设定类型"
          >
            {libraryCardKinds.map((key) => {
              const { label: typeLabel, icon: Icon } = cardKindInfo[key];
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={key === kind}
                  aria-label={key === "storyboard" ? "分镜库" : typeLabel}
                  title={typeLabel}
                  className={key === kind ? "active" : undefined}
                  onClick={() => setSelectedKind(key)}
                >
                  <Icon size={14} aria-hidden />
                  <span>{key === "storyboard" ? "分镜库" : typeLabel}</span>
                </button>
              );
            })}
          </div>
        )}
        <div className="card-library-actions">
          <button
            type="button"
            className="card-library-sort"
            aria-label={`${label}按名称排序`}
            title="按名称排序"
            aria-pressed={sorting.sorted(kind)}
            disabled={!cards.data?.some((card) => card.kind === kind)}
            onClick={() => sorting.sort(kind)}
          >
            <ArrowDownAZ size={14} aria-hidden />
            <span>按名称排序</span>
          </button>
          <WorkshopSearch
            label={`搜索${label}`}
            placeholder={`搜索${label}…`}
            value={filter}
            onChange={setFilter}
          />
          <CustomSelect
            ariaLabel="卡片归档状态"
            value={archiveFilter}
            options={[
              { value: "active", label: "未归档" },
              { value: "archived", label: "已归档" },
              { value: "all", label: "全部" },
            ]}
            onChange={(value) =>
              setArchiveFilter(value as typeof archiveFilter)
            }
            leadingIcon={<Archive size={14} aria-hidden />}
          />
          {!readOnly && (
            <button
              type="button"
              className="card-library-archive"
              aria-pressed={managing}
              disabled={busy}
              onClick={() => {
                setManaging(!managing);
                setSelected(new Set());
              }}
            >
              {managing ? "退出批量管理" : "批量管理"}
            </button>
          )}
          {!showIntro && createButton}
        </div>
      </header>
      {!readOnly && unconfirmed.length > 0 && (
        <div className="card-cleanup-pending" role="status">
          <span>有删除结果尚未确认</span>
          {unconfirmed.map((input) => (
            <button
              key={input.request_id}
              onClick={() =>
                setDeleting({
                  requestId: input.request_id,
                  pendingInput: input,
                })
              }
            >
              核对上次删除（{input.card_ids.length} 张卡片）
            </button>
          ))}
        </div>
      )}
      {!readOnly && !!pending.data?.length && (
        <div className="card-cleanup-pending" role="status">
          <span>有未完成的卡片清理</span>
          {pending.data.map((item) => (
            <button
              type="button"
              key={item.request_id}
              onClick={() => setDeleting({ requestId: item.request_id })}
            >
              查看进度（{item.pending_files} 份文件
              {(item.pending_reference_updates ?? 0) > 0
                ? ` · ${item.pending_reference_updates} 项引用同步`
                : ""}
              待确认）
            </button>
          ))}
        </div>
      )}
      {!readOnly && managing && (
        <div className="card-library-batch" aria-label="批量卡片操作">
          <button
            type="button"
            disabled={busy || !visibleCards.length}
            onClick={() =>
              setSelected(new Set(visibleCards.map((card) => card.id)))
            }
          >
            全选当前结果
          </button>
          <button
            type="button"
            disabled={busy || !selected.size}
            onClick={() => setSelected(new Set())}
          >
            取消选择
          </button>
          <span>已选 {selectedCards.length} 张卡片</span>
          <button
            type="button"
            disabled={busy || !selectedCards.some((card) => !card.archived)}
            onClick={() =>
              void archive(
                selectedCards.filter((card) => !card.archived),
                true,
              )
            }
          >
            归档所选
          </button>
          <button
            type="button"
            disabled={busy || !selectedCards.some((card) => card.archived)}
            onClick={() =>
              void archive(
                selectedCards.filter((card) => card.archived),
                false,
              )
            }
          >
            恢复所选
          </button>
          <button
            type="button"
            disabled={busy || !selectedCards.some((card) => card.archived)}
            onClick={() =>
              setDeleting({
                cards: selectedCards.filter((card) => card.archived),
              })
            }
          >
            彻底删除已归档卡
          </button>
        </div>
      )}
      {managementNotice && (
        <p className="creative-feedback" role="status">
          {managementNotice}
        </p>
      )}
      {(error || cards.error) && (
        <p className="creative-feedback" role="alert">
          {error || apiErrorMessage(cards.error)}
        </p>
      )}
      {cards.isPending ? (
        <p className="creative-feedback" role="status">
          正在读取设定卡…
        </p>
      ) : showIntro ? (
        <div className="card-library-intro">
          <div className="card-library-intro-copy">
            <span className="card-library-intro-icon">
              <KindIcon size={19} aria-hidden />
            </span>
            <h2>
              {kind === "storyboard" ? "收藏你的第一张分镜" : `暂无${label}`}
            </h2>
            <p>{emptyDescriptions[kind]}</p>
            {createButton}
          </div>
          <div className="card-library-art" aria-hidden="true">
            {kind === "storyboard" ? (
              <div className="storyboard-empty-frame">
                <KindIcon size={72} strokeWidth={1} />
                <span>一图一镜 · 动作与构图参考</span>
              </div>
            ) : (
              <img src={emptyLibrary} width="768" height="768" alt="" />
            )}
          </div>
        </div>
      ) : empty ? (
        <div className="creative-card-empty">
          <Search size={20} aria-hidden />
          <strong>
            {!search && archiveFilter === "archived"
              ? `暂无已归档的${label}`
              : `没有匹配的${label}`}
          </strong>
          {search && (
            <button
              type="button"
              className="creative-quiet"
              onClick={() => setFilter("")}
            >
              清空搜索
            </button>
          )}
        </div>
      ) : null}
      {families.length > 0 && (
        <CardLibraryGroups
          families={families}
          galleryFamilies={libraryFamilies(
            cards.data ?? [],
            kind,
            archiveFilter,
            "",
            sorting.sorted(kind),
          )}
          onOpen={setActive}
          onVariant={(parent) => void add(parent)}
          readOnly={readOnly}
          busy={busy}
          controls={
            readOnly
              ? undefined
              : {
                  managing,
                  selected,
                  busy,
                  onSelect: (card, checked) =>
                    setSelected((current) => {
                      const next = new Set(current);
                      if (checked) next.add(card.id);
                      else next.delete(card.id);
                      return next;
                    }),
                  onArchive: (entries, archived) =>
                    void archive(entries, archived),
                  onDelete: (entries) => setDeleting({ cards: entries }),
                }
          }
        />
      )}
      {editor}
      {cleanupDialog}
    </section>
  );
}
