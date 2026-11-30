(() => {
  "use strict";

  const GROUPS = {
    card:   { label: "문서 카드",     color: "#101d14", stroke: "#101d14", isCard: true },
    dili:   { label: "딜리 예비조사", color: "#a1b61c", stroke: "#101d14" },
    ainaro: { label: "아이나로 평가", color: "#2b7a78", stroke: "#1c5452" },
    koica:  { label: "KOICA 전략·CP", color: "#3563a8", stroke: "#224273" },
    nhssp:  { label: "동티모르 NHSSP", color: "#688270", stroke: "#45594b" },
    stats:  { label: "DHS·WHO 통계",  color: "#c87d28", stroke: "#8f5616" },
    dac:    { label: "OECD DAC 기준", color: "#7a5299", stroke: "#54366b" },
    other:  { label: "기타·새 문서",  color: "#d9534f", stroke: "#9e3330" },
  };
  const GROUP_ORDER = ["card", "dili", "ainaro", "koica", "nhssp", "stats", "dac", "other"];
  const META_PAGES = new Set(["README", "log"]);
  const WIKILINK_RE = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
  const H1_RE = /^#\s+(.+)$/m;

  const BASE_DATA = window.WIKI_DATA;
  if (!BASE_DATA || !BASE_DATA.pages) {
    document.body.innerHTML = "<p style='padding:24px'>wiki-data.js를 불러오지 못했습니다. build_wiki_site.py를 실행해 주세요.</p>";
    return;
  }

  // 상태
  const state = {
    isLocal: false,
    localDirName: "",
    localDirHandle: null,
    pages: {},
    backlinks: {},
    graphNodes: [],        // [{ id, x, y, vx, vy, r, degree, group, isCard, diffStatus }]
    nodeMap: new Map(),    // id -> node
    edges: [],             // [{ a, b, isNew }]
    removedIds: [],
    selectedId: null,
    hoveredId: null,
    history: [],
    graphMode: "global",   // 'global' | 'local1' | 'local2'
    groupFilter: "all",    // 'all' | groupKey
    changedOnly: false,
    searchQuery: "",
    labelMode: "auto",     // 'auto' | 'all' | 'cards'
    // 카메라 (월드 좌표 -> 화면 좌표)
    cam: { x: 0, y: 0, scale: 1 },
    // 드래그 상태
    drag: { active: false, type: null, node: null, startX: 0, startY: 0, camX: 0, camY: 0, moved: false },
    // 로컬 서브그래프 좌표 오버라이드 (로컬 모드에서 보기 좋게 펼침)
    localPos: new Map(),
    animating: false,
  };

  // DOM 참조
  const el = {
    workspace: document.getElementById("workspace"),
    sourceBadge: document.getElementById("source-badge"),
    statCards: document.getElementById("stat-cards"),
    statNodes: document.getElementById("stat-nodes"),
    statEdges: document.getElementById("stat-edges"),
    statBrokenWrap: document.getElementById("stat-broken-wrap"),
    statBroken: document.getElementById("stat-broken"),
    btnOpenLocal: document.getElementById("btn-open-local"),
    btnReloadLocal: document.getElementById("btn-reload-local"),
    btnResetBase: document.getElementById("btn-reset-base"),
    btnHelp: document.getElementById("btn-help"),
    fallbackDirInput: document.getElementById("fallback-dir-input"),
    diffBanner: document.getElementById("diff-banner"),
    diffSummary: document.getElementById("diff-summary"),
    btnFilterChanged: document.getElementById("btn-filter-changed"),
    btnOpenLog: document.getElementById("btn-open-log"),
    searchInput: document.getElementById("search-input"),
    filterChips: document.getElementById("filter-chips"),
    listCount: document.getElementById("list-count"),
    btnClearFilter: document.getElementById("btn-clear-filter"),
    pageList: document.getElementById("page-list"),
    canvas: document.getElementById("graph-canvas"),
    tooltip: document.getElementById("graph-tooltip"),
    graphContext: document.getElementById("graph-context"),
    legendItems: document.getElementById("legend-items"),
    btnToggleSidebar: document.getElementById("btn-toggle-sidebar"),
    btnLabelMode: document.getElementById("btn-label-mode"),
    btnRelayout: document.getElementById("btn-relayout"),
    btnZoomIn: document.getElementById("btn-zoom-in"),
    btnZoomOut: document.getElementById("btn-zoom-out"),
    btnZoomFit: document.getElementById("btn-zoom-fit"),
    reader: document.getElementById("reader"),
    readerEmpty: document.getElementById("reader-empty"),
    readerContent: document.getElementById("reader-content"),
    btnHistoryBack: document.getElementById("btn-history-back"),
    readerGroupBadge: document.getElementById("reader-group-badge"),
    readerDiffBadge: document.getElementById("reader-diff-badge"),
    btnFocusLocal: document.getElementById("btn-focus-local"),
    btnCloseReader: document.getElementById("btn-close-reader"),
    readerTitle: document.getElementById("reader-title"),
    readerFilename: document.getElementById("reader-filename"),
    readerScroll: document.getElementById("reader-scroll"),
    readerMeta: document.getElementById("reader-meta"),
    readerBroken: document.getElementById("reader-broken"),
    readerBody: document.getElementById("reader-body"),
    outCount: document.getElementById("out-count"),
    outLinks: document.getElementById("out-links"),
    inCount: document.getElementById("in-count"),
    inLinks: document.getElementById("in-links"),
    helpModal: document.getElementById("help-modal"),
    btnCloseHelp: document.getElementById("btn-close-help"),
    toast: document.getElementById("toast"),
  };

  const ctx = el.canvas.getContext("2d");

  // ---------- 유틸리티 ----------
  function classifyGroup(pageId) {
    if (META_PAGES.has(pageId)) return "meta";
    if (pageId.startsWith("문서_")) return "card";
    if (pageId.startsWith("딜리_")) return "dili";
    if (pageId.startsWith("아이나로_")) return "ainaro";
    if (pageId.startsWith("KOICA중기전략_") || pageId.startsWith("CP2022_")) return "koica";
    if (pageId.startsWith("NHSSP_")) return "nhssp";
    if (pageId.startsWith("DHS2016_") || pageId.startsWith("WHO")) return "stats";
    if (pageId.startsWith("DAC평가기준_")) return "dac";
    return "other";
  }

  function parseFrontmatter(text) {
    const normalized = text.replace(/\r\n/g, "\n");
    if (!normalized.startsWith("---\n")) return { meta: {}, body: normalized };
    const end = normalized.indexOf("\n---", 4);
    if (end === -1) return { meta: {}, body: normalized };
    const raw = normalized.slice(4, end);
    const body = normalized.slice(end + 4).replace(/^\n+/, "");
    const meta = {};
    for (const line of raw.split("\n")) {
      const idx = line.indexOf(":");
      if (idx > 0) {
        meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }
    return { meta, body };
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, 3200);
  }

  // ---------- 위키 데이터 로드 & Diff ----------
  function loadWikiData(rawPages, options = {}) {
    const { isLocal = false, dirName = "", compareWithBase = false } = options;
    state.isLocal = isLocal;
    state.localDirName = dirName;

    const pages = {};
    const allIds = new Set(Object.keys(rawPages));
    const basePages = BASE_DATA.pages;

    let addedCount = 0;
    let modifiedCount = 0;
    let totalBroken = 0;

    for (const id of Array.from(allIds).sort()) {
      const src = rawPages[id];
      const content = src.content.replace(/\r\n/g, "\n");
      const { meta, body } = parseFrontmatter(content);
      const h1 = H1_RE.exec(body);
      const title = src.title || (h1 ? h1[1].trim() : (meta["인용 표기"] || id.replace(/_/g, " ")));
      const group = src.group || classifyGroup(id);
      const isCard = id.startsWith("문서_");
      const isMeta = META_PAGES.has(id);

      // 링크 재파싱 (로컬 파일 편집을 반영하기 위해 항상 파싱)
      const seen = new Set();
      const links = [];
      const brokenLinks = [];
      WIKILINK_RE.lastIndex = 0;
      let m;
      while ((m = WIKILINK_RE.exec(content)) !== null) {
        const target = m[1].trim();
        if (!target || target === id || seen.has(target)) continue;
        seen.add(target);
        if (allIds.has(target)) links.push(target);
        else brokenLinks.push(target);
      }
      totalBroken += brokenLinks.length;

      let diffStatus = null;
      if (compareWithBase) {
        if (!basePages[id]) {
          diffStatus = "added";
          addedCount++;
        } else if (basePages[id].content.replace(/\r\n/g, "\n").trim() !== content.trim()) {
          diffStatus = "modified";
          modifiedCount++;
        }
      }

      pages[id] = {
        id,
        title,
        shortLabel: meta["인용 표기"] || (isCard ? id.slice(3) : id),
        group,
        isCard,
        isMeta,
        meta,
        links,
        brokenLinks,
        content,
        body,
        diffStatus,
        x: typeof src.x === "number" ? src.x : (basePages[id] && typeof basePages[id].x === "number" ? basePages[id].x : null),
        y: typeof src.y === "number" ? src.y : (basePages[id] && typeof basePages[id].y === "number" ? basePages[id].y : null),
      };
    }

    const removedIds = compareWithBase
      ? Object.keys(basePages).filter((id) => !allIds.has(id)).sort()
      : [];

    // 백링크 계산
    const backlinks = {};
    for (const id of allIds) backlinks[id] = [];
    for (const p of Object.values(pages)) {
      for (const target of p.links) {
        if (backlinks[target]) backlinks[target].push(p.id);
      }
    }
    for (const id of allIds) backlinks[id].sort();

    // 그래프 노드 & 엣지 (README, log 제외)
    const graphPages = Object.values(pages).filter((p) => !p.isMeta);
    const nodeMap = new Map();
    const graphNodes = graphPages.map((p) => {
      const node = {
        id: p.id,
        title: p.title,
        shortLabel: p.shortLabel,
        group: p.group,
        isCard: p.isCard,
        diffStatus: p.diffStatus,
        x: p.x,
        y: p.y,
        vx: 0,
        vy: 0,
        degree: 0,
        r: p.isCard ? 10 : 6,
      };
      nodeMap.set(p.id, node);
      return node;
    });

    // 간선 (무방향 중복 제거)
    const baseEdgeSet = new Set();
    if (compareWithBase) {
      for (const bp of Object.values(basePages)) {
        if (META_PAGES.has(bp.id)) continue;
        for (const t of bp.links || []) {
          if (META_PAGES.has(t)) continue;
          const key = bp.id < t ? `${bp.id}||${t}` : `${t}||${bp.id}`;
          baseEdgeSet.add(key);
        }
      }
    }

    const edgeSeen = new Set();
    const edges = [];
    for (const p of graphPages) {
      const a = nodeMap.get(p.id);
      for (const target of p.links) {
        const b = nodeMap.get(target);
        if (!b || a === b) continue;
        const key = a.id < b.id ? `${a.id}||${b.id}` : `${b.id}||${a.id}`;
        if (edgeSeen.has(key)) continue;
        edgeSeen.add(key);
        a.degree++;
        b.degree++;
        edges.push({ a, b, isNew: compareWithBase && !baseEdgeSet.has(key) });
      }
    }

    // 차수 기반 반지름
    for (const node of graphNodes) {
      node.r = node.isCard
        ? Math.min(14, 9 + Math.sqrt(node.degree) * 0.7)
        : Math.min(11, 5 + Math.sqrt(node.degree) * 0.85);
    }

    // 좌표 없는 신규 노드를 연결 이웃 근처에 배치
    const newNodes = [];
    for (const node of graphNodes) {
      if (node.x === null || node.y === null) {
        const neighbors = [];
        for (const e of edges) {
          if (e.a === node && e.b.x !== null) neighbors.push(e.b);
          else if (e.b === node && e.a.x !== null) neighbors.push(e.a);
        }
        if (neighbors.length > 0) {
          const avgX = neighbors.reduce((s, n) => s + n.x, 0) / neighbors.length;
          const avgY = neighbors.reduce((s, n) => s + n.y, 0) / neighbors.length;
          const angle = Math.random() * Math.PI * 2;
          node.x = avgX + Math.cos(angle) * 0.14;
          node.y = avgY + Math.sin(angle) * 0.14;
        } else {
          const angle = Math.random() * Math.PI * 2;
          node.x = Math.cos(angle) * 0.85;
          node.y = Math.sin(angle) * 0.85;
        }
        newNodes.push(node);
      }
    }

    state.pages = pages;
    state.backlinks = backlinks;
    state.graphNodes = graphNodes;
    state.nodeMap = nodeMap;
    state.edges = edges;
    state.removedIds = removedIds;

    // 신규 노드가 있으면 가볍게 힘 정돈
    if (newNodes.length > 0) {
      relaxNodes(newNodes, 50);
    }

    // UI 갱신
    updateHeaderUI({ addedCount, modifiedCount, removedCount: removedIds.length, totalBroken });
    renderFilterChips();
    renderLegend();
    renderPageList();

    // 기존 선택 페이지 유지 또는 해제
    if (state.selectedId && state.pages[state.selectedId]) {
      openPage(state.selectedId, { pushHistory: false, keepMode: true });
    } else if (newNodes.length > 0) {
      // 새로 추가된 노드가 있으면 첫 신규 노드를 열어 보여줌!
      openPage(newNodes[0].id, { pushHistory: false, keepMode: false });
    } else {
      state.selectedId = null;
      el.readerContent.hidden = true;
      el.readerEmpty.hidden = false;
    }

    fitCamera();
    drawGraph();
  }

  function relaxNodes(targetNodes, iterations = 60) {
    const all = state.graphNodes;
    const targetSet = new Set(targetNodes);
    const k = Math.sqrt(4.0 / Math.max(all.length, 1)) * 1.1;
    let step = 0.08;

    for (let it = 0; it < iterations; it++) {
      const disp = new Map();
      for (const n of targetNodes) disp.set(n, { x: 0, y: 0 });

      for (const u of targetNodes) {
        const du = disp.get(u);
        for (const v of all) {
          if (u === v) continue;
          const dx = u.x - v.x;
          const dy = u.y - v.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          if (dist < k * 2.5) {
            const f = (k * k) / dist * 0.12;
            du.x += (dx / dist) * f;
            du.y += (dy / dist) * f;
          }
        }
      }
      for (const e of state.edges) {
        const dx = e.a.x - e.b.x;
        const dy = e.a.y - e.b.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const f = (dist * dist) / (k * 1.4) * 0.25;
        if (targetSet.has(e.a)) {
          disp.get(e.a).x -= (dx / dist) * f;
          disp.get(e.a).y -= (dy / dist) * f;
        }
        if (targetSet.has(e.b)) {
          disp.get(e.b).x += (dx / dist) * f;
          disp.get(e.b).y += (dy / dist) * f;
        }
      }
      for (const u of targetNodes) {
        const d = disp.get(u);
        const len = Math.hypot(d.x, d.y) || 0.001;
        const move = Math.min(len, step);
        u.x += (d.x / len) * move;
        u.y += (d.y / len) * move;
      }
      step *= 0.96;
    }
  }

  function runFullRelayout() {
    const nodes = getVisibleSubgraph().nodes;
    if (nodes.length <= 1) return;
    if (state.graphMode !== "global") {
      buildLocalLayout(state.selectedId, state.graphMode === "local2" ? 2 : 1);
      fitCamera();
      drawGraph();
      showToast("로컬 그래프 배치를 정돈했습니다.");
      return;
    }
    relaxNodes(state.graphNodes, 90);
    // 재정규화
    let cx = 0, cy = 0;
    for (const n of state.graphNodes) { cx += n.x; cy += n.y; }
    cx /= state.graphNodes.length;
    cy /= state.graphNodes.length;
    let maxR = 0.001;
    for (const n of state.graphNodes) {
      n.x -= cx; n.y -= cy;
      maxR = Math.max(maxR, Math.hypot(n.x, n.y));
    }
    for (const n of state.graphNodes) { n.x /= maxR; n.y /= maxR; }
    fitCamera();
    drawGraph();
    showToast("전체 그래프 배치를 정돈했습니다.");
  }

  // ---------- 헤더 & 배너 UI ----------
  function updateHeaderUI({ addedCount, modifiedCount, removedCount, totalBroken }) {
    const cards = state.graphNodes.filter((n) => n.isCard).length;
    el.statCards.textContent = cards;
    el.statNodes.textContent = state.graphNodes.length;
    el.statEdges.textContent = state.edges.length;
    el.statBroken.textContent = totalBroken;
    el.statBrokenWrap.hidden = totalBroken === 0;

    if (state.isLocal) {
      el.sourceBadge.textContent = `로컬 폴더: ${state.localDirName} (실시간)`;
      el.sourceBadge.classList.add("is-local");
      el.btnResetBase.hidden = false;
      el.btnReloadLocal.hidden = !state.localDirHandle;
      el.diffBanner.hidden = false;
      const totalChanges = addedCount + modifiedCount + removedCount;
      if (totalChanges > 0) {
        el.diffSummary.innerHTML =
          `기본 위키 대비 변경 감지: <strong>신규 +${addedCount}</strong> · <strong>수정 ~${modifiedCount}</strong>` +
          (removedCount ? ` · <strong>삭제 -${removedCount}</strong>` : "");
        el.btnFilterChanged.hidden = false;
      } else {
        el.diffSummary.textContent =
          "기본 위키와 동일합니다. AI 앱에서 위키를 갱신한 뒤 ‘다시 불러오기’를 눌러 변화를 확인하세요.";
        el.btnFilterChanged.hidden = true;
        state.changedOnly = false;
        el.btnFilterChanged.classList.remove("active");
      }
    } else {
      el.sourceBadge.textContent = `GitHub Pages 기본 위키 · ${BASE_DATA.generatedAt || ""}`;
      el.sourceBadge.classList.remove("is-local");
      el.btnResetBase.hidden = true;
      el.btnReloadLocal.hidden = true;
      el.diffBanner.hidden = true;
      state.changedOnly = false;
      el.btnFilterChanged.classList.remove("active");
    }
  }

  // ---------- 로컬 폴더 열기 (File System Access API + 폴백) ----------
  async function readMarkdownFilesFromHandle(dirHandle) {
    let targetHandle = dirHandle;
    let label = dirHandle.name;

    // 사용자가 실습자료/ 상위 폴더를 골랐을 때 wiki/ 자동 진입
    const mdEntries = [];
    let wikiSub = null;
    for await (const [name, handle] of dirHandle.entries()) {
      if (handle.kind === "file" && name.endsWith(".md")) {
        mdEntries.push({ name, handle });
      } else if (handle.kind === "directory" && name === "wiki") {
        wikiSub = handle;
      }
    }
    if (mdEntries.length === 0 && wikiSub) {
      targetHandle = wikiSub;
      label = `${dirHandle.name}/wiki`;
      for await (const [name, handle] of wikiSub.entries()) {
        if (handle.kind === "file" && name.endsWith(".md")) {
          mdEntries.push({ name, handle });
        }
      }
    }

    if (mdEntries.length === 0) {
      throw new Error("선택한 폴더에 .md 위키 파일이 없습니다. 실습자료/wiki 폴더를 선택해 주세요.");
    }

    const rawPages = {};
    for (const { name, handle } of mdEntries) {
      const file = await handle.getFile();
      const content = await file.text();
      const id = name.slice(0, -3);
      rawPages[id] = { id, content };
    }
    return { rawPages, label, targetHandle };
  }

  async function openLocalFolder() {
    if (typeof window.showDirectoryPicker === "function") {
      try {
        const picked = await window.showDirectoryPicker({ mode: "read" });
        const { rawPages, label, targetHandle } = await readMarkdownFilesFromHandle(picked);
        state.localDirHandle = targetHandle;
        loadWikiData(rawPages, { isLocal: true, dirName: label, compareWithBase: true });
        showToast(`로컬 위키(${Object.keys(rawPages).length}개 파일)를 불러왔습니다.`);
      } catch (err) {
        if (err && err.name === "AbortError") return;
        showToast(err.message || "폴더를 열지 못했습니다.");
      }
    } else {
      // Safari/Firefox 폴백
      el.fallbackDirInput.value = "";
      el.fallbackDirInput.click();
    }
  }

  async function reloadLocalFolder() {
    if (!state.localDirHandle) {
      openLocalFolder();
      return;
    }
    try {
      const { rawPages, label } = await readMarkdownFilesFromHandle(state.localDirHandle);
      loadWikiData(rawPages, { isLocal: true, dirName: label, compareWithBase: true });
      showToast(`최신 위키(${Object.keys(rawPages).length}개 파일)를 다시 불러왔습니다.`);
    } catch (err) {
      showToast(err.message || "다시 불러오기에 실패했습니다.");
    }
  }

  async function handleFallbackDirInput(files) {
    const fileArr = Array.from(files).filter((f) => f.name.endsWith(".md"));
    if (fileArr.length === 0) {
      showToast("선택한 폴더에 .md 파일이 없습니다. 실습자료/wiki 폴더를 선택해 주세요.");
      return;
    }

    // 최상위 또는 wiki/ 하위 파일만 추림
    const wikiFiles = fileArr.filter((f) => {
      const parts = (f.webkitRelativePath || f.name).split("/");
      return parts.length === 2 || (parts.length === 3 && parts[1] === "wiki");
    });
    const chosen = wikiFiles.length > 0 ? wikiFiles : fileArr;

    const rawPages = {};
    for (const file of chosen) {
      const content = await file.text();
      const id = file.name.slice(0, -3);
      rawPages[id] = { id, content };
    }
    const firstPath = chosen[0].webkitRelativePath || "wiki";
    const dirName = firstPath.split("/")[0] || "wiki";
    state.localDirHandle = null;
    loadWikiData(rawPages, { isLocal: true, dirName, compareWithBase: true });
    showToast(`로컬 위키(${Object.keys(rawPages).length}개 파일)를 불러왔습니다.`);
  }

  // ---------- 필터 & 사이드바 목록 ----------
  function renderLegend() {
    const counts = {};
    for (const n of state.graphNodes) counts[n.group] = (counts[n.group] || 0) + 1;
    el.legendItems.innerHTML = GROUP_ORDER
      .filter((k) => counts[k] > 0)
      .map((k) => {
        const g = GROUPS[k];
        return `<div class="legend-item">
          <span class="legend-swatch ${g.isCard ? "is-card" : ""}" style="background:${g.color};border:1px solid ${g.stroke}"></span>
          <span>${g.label}</span>
        </div>`;
      }).join("");
  }

  function renderFilterChips() {
    const counts = {};
    for (const n of state.graphNodes) counts[n.group] = (counts[n.group] || 0) + 1;

    const chips = [
      `<button class="filter-chip ${state.groupFilter === "all" ? "active" : ""}" data-group="all" type="button">
        전체 <span class="chip-cnt">${state.graphNodes.length}</span>
      </button>`
    ];
    for (const k of GROUP_ORDER) {
      if (!counts[k]) continue;
      const g = GROUPS[k];
      chips.push(
        `<button class="filter-chip ${state.groupFilter === k ? "active" : ""}" data-group="${k}" type="button">
          <span class="chip-dot" style="background:${g.color}"></span>
          ${g.label} <span class="chip-cnt">${counts[k]}</span>
        </button>`
      );
    }
    el.filterChips.innerHTML = chips.join("");
  }

  function getFilteredPages() {
    const q = state.searchQuery.trim().toLowerCase();
    const list = Object.values(state.pages);

    const matched = [];
    for (const p of list) {
      if (state.groupFilter !== "all" && p.group !== state.groupFilter) continue;
      if (state.changedOnly && !p.diffStatus) continue;

      let snippet = "";
      if (q) {
        const inId = p.id.toLowerCase().includes(q);
        const inTitle = p.title.toLowerCase().includes(q);
        const idx = p.body.toLowerCase().indexOf(q);
        if (!inId && !inTitle && idx === -1) continue;
        if (idx !== -1) {
          const start = Math.max(0, idx - 26);
          const end = Math.min(p.body.length, idx + q.length + 52);
          const rawSnip = p.body.slice(start, end).replace(/\s+/g, " ");
          const safe = escapeHtml(rawSnip);
          const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig");
          snippet = (start > 0 ? "…" : "") + safe.replace(re, "<mark>$1</mark>") + (end < p.body.length ? "…" : "");
        }
      }
      matched.push({ page: p, snippet });
    }

    // 정렬: 신규/수정 우선 → 문서 카드 → 딜리 → 이름순
    const rank = (p) => {
      if (p.diffStatus === "added") return 0;
      if (p.diffStatus === "modified") return 1;
      if (p.isCard) return 2;
      if (p.group === "dili") return 3;
      if (p.isMeta) return 9;
      return 5;
    };
    matched.sort((a, b) => rank(a.page) - rank(b.page) || a.page.id.localeCompare(b.page.id, "ko"));
    return matched;
  }

  function renderPageList() {
    const items = getFilteredPages();
    el.listCount.textContent = `페이지 ${items.length}개`;
    el.btnClearFilter.hidden = state.groupFilter === "all" && !state.searchQuery.trim() && !state.changedOnly;

    el.pageList.innerHTML = items.map(({ page: p, snippet }) => {
      const g = GROUPS[p.group] || { color: "#566151", label: "메타" };
      const isActive = p.id === state.selectedId;
      const diffTag = p.diffStatus === "added"
        ? `<span class="tag-sm tag-added">NEW</span>`
        : p.diffStatus === "modified"
          ? `<span class="tag-sm tag-modified">MOD</span>`
          : "";
      const brokenTag = p.brokenLinks.length > 0
        ? `<span class="tag-sm tag-broken">링크 ${p.brokenLinks.length}</span>`
        : "";
      return `<li>
        <button class="page-item ${isActive ? "active" : ""}" data-id="${escapeHtml(p.id)}" type="button">
          <div class="page-item-top">
            <span class="chip-dot" style="background:${g.color}"></span>
            <span class="page-item-name">${escapeHtml(p.id)}</span>
            ${diffTag}${brokenTag}
          </div>
          ${snippet
            ? `<div class="page-item-snippet">${snippet}</div>`
            : `<div class="page-item-sub">${escapeHtml(p.title)}</div>`}
        </button>
      </li>`;
    }).join("");
  }

  // ---------- 마크다운 렌더러 (XSS 안전, 표·위키링크·인용 배지 지원) ----------
  function renderInline(text) {
    let s = escapeHtml(text);

    // 인라인 코드 먼저 보호
    const codeTokens = [];
    s = s.replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeTokens.push(`<code>${code}</code>`) - 1;
      return `\u0000CODE${idx}\u0000`;
    });

    // [[위키링크]]
    s = s.replace(/\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g, (_, targetRaw, _anchor, alias) => {
      const target = targetRaw.trim();
      const label = (alias || target).trim();
      const exists = Boolean(state.pages[target]);
      if (exists) {
        return `<a href="#page=${encodeURIComponent(target)}" class="wikilink" data-wiki-target="${escapeHtml(target)}">${label}</a>`;
      }
      return `<span class="wikilink broken" title="존재하지 않는 페이지: ${escapeHtml(target)}">${label} (없음)</span>`;
    });

    // 외부 링크 [label](url)
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, `<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>`);

    // 굵게 / 기울임
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");

    // 출처 쪽수 인용 배지: (딜리 예비조사 p.23), (NHSSP p.58~p.59) 등
    s = s.replace(/\(([^()]{2,30}\s+p\.\d+(?:~p\.\d+)?(?:,\s*p\.\d+(?:~p\.\d+)?)*)\)/g, `<span class="cite-pill">$1</span>`);

    // 코드 복원
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeTokens[Number(i)]);
    return s;
  }

  function renderMarkdown(md) {
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // 빈 줄
      if (!line.trim()) { i++; continue; }

      // 코드 블록
      if (line.trim().startsWith("```")) {
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i++;
        }
        i++;
        out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        continue;
      }

      // 구분선
      if (/^---+$/.test(line.trim())) {
        out.push("<hr />");
        i++;
        continue;
      }

      // 제목
      const hm = /^(#{1,4})\s+(.+)$/.exec(line);
      if (hm) {
        const lvl = hm[1].length;
        out.push(`<h${lvl}>${renderInline(hm[2].trim())}</h${lvl}>`);
        i++;
        continue;
      }

      // 테이블
      if (line.trim().startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
        const splitRow = (r) => r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
        const headers = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join("")}</tr></thead>`;
        const tbody = `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`).join("")}</tbody>`;
        out.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
        continue;
      }

      // 인용문
      if (line.trim().startsWith(">")) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          qLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        out.push(`<blockquote>${qLines.map(renderInline).join("<br/>")}</blockquote>`);
        continue;
      }

      // 목록 (순서 없음)
      if (/^\s*[-*]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
          i++;
        }
        out.push(`<ul>${items.map((it) => `<li>${renderInline(it)}</li>`).join("")}</ul>`);
        continue;
      }

      // 목록 (순서 있음)
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
          i++;
        }
        out.push(`<ol>${items.map((it) => `<li>${renderInline(it)}</li>`).join("")}</ol>`);
        continue;
      }

      // 문단
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s|```|---+$|\s*[-*]\s+|\s*\d+\.\s+|>\s?|\|)/.test(lines[i])
      ) {
        pLines.push(lines[i]);
        i++;
      }
      out.push(`<p>${pLines.map(renderInline).join("<br/>")}</p>`);
    }

    return out.join("\n");
  }

  // ---------- 문서 열기 ----------
  function openPage(id, options = {}) {
    const { pushHistory = true, keepMode = false, mode = null } = options;
    const page = state.pages[id];
    if (!page) return;

    if (pushHistory && state.selectedId && state.selectedId !== id) {
      state.history.push(state.selectedId);
      if (state.history.length > 40) state.history.shift();
    }

    state.selectedId = id;
    el.workspace.classList.remove("reader-collapsed");
    el.readerEmpty.hidden = true;
    el.readerContent.hidden = false;
    el.btnHistoryBack.disabled = state.history.length === 0;

    // 그룹 배지
    const g = GROUPS[page.group] || { label: "메타 문서", color: "#566151" };
    el.readerGroupBadge.innerHTML = `<span class="chip-dot" style="background:${g.color}"></span>${g.label}`;

    // 변경 상태 배지
    if (page.diffStatus === "added") {
      el.readerDiffBadge.textContent = "NEW · 로컬 추가";
      el.readerDiffBadge.className = "diff-badge added";
      el.readerDiffBadge.hidden = false;
    } else if (page.diffStatus === "modified") {
      el.readerDiffBadge.textContent = "MOD · 로컬 수정";
      el.readerDiffBadge.className = "diff-badge modified";
      el.readerDiffBadge.hidden = false;
    } else {
      el.readerDiffBadge.hidden = true;
    }

    el.readerTitle.textContent = page.title;
    el.readerFilename.textContent = `wiki/${page.id}.md`;
    el.btnFocusLocal.hidden = page.isMeta;

    // 메타데이터 카드
    const metaKeys = Object.keys(page.meta);
    if (metaKeys.length > 0) {
      el.readerMeta.innerHTML = metaKeys
        .map((k) => `<div class="meta-k">${escapeHtml(k)}</div><div class="meta-v">${escapeHtml(page.meta[k])}</div>`)
        .join("");
      el.readerMeta.hidden = false;
    } else {
      el.readerMeta.hidden = true;
    }

    // 깨진 링크 경고
    if (page.brokenLinks.length > 0) {
      el.readerBroken.innerHTML =
        `<strong>깨진 링크 ${page.brokenLinks.length}건:</strong> ` +
        page.brokenLinks.map((b) => `<code>[[${escapeHtml(b)}]]</code>`).join(", ");
      el.readerBroken.hidden = false;
    } else {
      el.readerBroken.hidden = true;
    }

    // 본문 렌더링
    el.readerBody.innerHTML = renderMarkdown(page.body);
    el.readerScroll.scrollTop = 0;

    // 연결된 페이지 (Outgoing & Backlinks)
    const outList = page.links.filter((t) => state.pages[t]);
    const inList = (state.backlinks[id] || []).filter((t) => state.pages[t] && !META_PAGES.has(t));

    el.outCount.textContent = outList.length;
    el.outLinks.innerHTML = outList.length
      ? outList.map(renderConnChip).join("")
      : `<span class="conn-empty">연결된 페이지 없음</span>`;

    el.inCount.textContent = inList.length;
    el.inLinks.innerHTML = inList.length
      ? inList.map(renderConnChip).join("")
      : `<span class="conn-empty">참조하는 페이지 없음</span>`;

    // 그래프 모드 갱신
    if (mode && !page.isMeta) {
      setGraphMode(mode, { fit: true });
    } else if (!keepMode && state.graphMode !== "global" && !page.isMeta) {
      buildLocalLayout(id, state.graphMode === "local2" ? 2 : 1);
      fitCamera();
    } else if (state.graphMode !== "global" && !page.isMeta) {
      buildLocalLayout(id, state.graphMode === "local2" ? 2 : 1);
      fitCamera();
    }

    renderPageList();
    updateContextText();
    syncUrlHash();
    drawGraph();
  }

  function renderConnChip(targetId) {
    const p = state.pages[targetId];
    const g = GROUPS[p.group] || { color: "#566151" };
    return `<button class="conn-chip" data-wiki-target="${escapeHtml(targetId)}" type="button">
      <span class="chip-dot" style="background:${g.color}"></span>
      ${escapeHtml(targetId)}
    </button>`;
  }

  // ---------- 그래프 모드 & 로컬 서브그래프 배치 ----------
  function setGraphMode(mode, { fit = true } = {}) {
    if (mode !== "global") {
      if (!state.selectedId || META_PAGES.has(state.selectedId)) {
        // 선택된 그래프 노드가 없으면 딜리 대표 노드로 자동 선택
        const fallback = state.nodeMap.has("딜리_우리정부_KOICA전략")
          ? "딜리_우리정부_KOICA전략"
          : (state.graphNodes[0] && state.graphNodes[0].id);
        if (fallback) {
          state.selectedId = fallback;
          openPage(fallback, { pushHistory: false, keepMode: true });
        }
      }
    }

    state.graphMode = mode;
    document.querySelectorAll(".seg-btn").forEach((btn) => {
      const active = btn.dataset.graphMode === mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    if (mode !== "global" && state.selectedId) {
      buildLocalLayout(state.selectedId, mode === "local2" ? 2 : 1);
    } else {
      state.localPos.clear();
    }

    updateContextText();
    if (fit) fitCamera();
    syncUrlHash();
    drawGraph();
  }

  function getNeighborhood(centerId, depth) {
    const visited = new Map();
    if (!state.nodeMap.has(centerId)) return visited;
    visited.set(centerId, 0);
    let frontier = [centerId];
    for (let d = 1; d <= depth; d++) {
      const next = [];
      for (const cur of frontier) {
        for (const e of state.edges) {
          let nb = null;
          if (e.a.id === cur) nb = e.b.id;
          else if (e.b.id === cur) nb = e.a.id;
          if (nb && !visited.has(nb)) {
            visited.set(nb, d);
            next.push(nb);
          }
        }
      }
      frontier = next;
    }
    return visited;
  }

  function buildLocalLayout(centerId, depth) {
    state.localPos.clear();
    const distMap = getNeighborhood(centerId, depth);
    if (distMap.size === 0) return;

    state.localPos.set(centerId, { x: 0, y: 0 });
    const ring1 = [];
    const ring2 = [];
    for (const [id, d] of distMap.entries()) {
      if (d === 1) ring1.push(state.nodeMap.get(id));
      else if (d === 2) ring2.push(state.nodeMap.get(id));
    }

    // 그룹별로 정렬해 같은 출처 문서들이 나란히 모이도록
    const sortByGroup = (a, b) =>
      GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.id.localeCompare(b.id, "ko");
    ring1.sort(sortByGroup);
    ring2.sort(sortByGroup);

    const r1 = ring1.length > 14 ? 0.56 : 0.44;
    ring1.forEach((n, idx) => {
      const angle = (idx / Math.max(ring1.length, 1)) * Math.PI * 2 - Math.PI / 2;
      state.localPos.set(n.id, { x: Math.cos(angle) * r1, y: Math.sin(angle) * r1 });
    });

    const r2 = 0.92;
    ring2.forEach((n, idx) => {
      const angle = (idx / Math.max(ring2.length, 1)) * Math.PI * 2 - Math.PI / 2;
      state.localPos.set(n.id, { x: Math.cos(angle) * r2, y: Math.sin(angle) * r2 });
    });
  }

  function getNodePos(node) {
    if (state.graphMode !== "global" && state.localPos.has(node.id)) {
      return state.localPos.get(node.id);
    }
    return node;
  }

  function getVisibleSubgraph() {
    if (state.graphMode === "global" || !state.selectedId || !state.nodeMap.has(state.selectedId)) {
      return { nodes: state.graphNodes, edges: state.edges };
    }
    const ids = new Set(state.localPos.keys());
    const nodes = state.graphNodes.filter((n) => ids.has(n.id));
    const edges = state.edges.filter((e) => ids.has(e.a.id) && ids.has(e.b.id));
    return { nodes, edges };
  }

  function updateContextText() {
    if (state.graphMode === "global") {
      el.graphContext.textContent = "전체 그래프 · 클릭해 문서 열기 · 더블클릭하면 로컬 그래프";
    } else if (state.selectedId) {
      const sub = getVisibleSubgraph();
      const depthTxt = state.graphMode === "local1" ? "1단계" : "2단계";
      el.graphContext.textContent = `${state.selectedId} 중심 로컬 ${depthTxt} (${sub.nodes.length}개 노드 · ${sub.edges.length}개 연결)`;
    }
  }

  // ---------- 캔버스 좌표 변환 & 카메라 ----------
  function resizeCanvas() {
    const rect = el.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    el.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    el.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawGraph();
  }

  function worldToScreen(wx, wy) {
    const rect = el.canvas.getBoundingClientRect();
    return {
      x: rect.width / 2 + (wx - state.cam.x) * state.cam.scale,
      y: rect.height / 2 + (wy - state.cam.y) * state.cam.scale,
    };
  }

  function screenToWorld(sx, sy) {
    const rect = el.canvas.getBoundingClientRect();
    return {
      x: (sx - rect.width / 2) / state.cam.scale + state.cam.x,
      y: (sy - rect.height / 2) / state.cam.scale + state.cam.y,
    };
  }

  function fitCamera() {
    const rect = el.canvas.getBoundingClientRect();
    const { nodes } = getVisibleSubgraph();
    if (nodes.length === 0 || rect.width < 10 || rect.height < 10) return;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of nodes) {
      const p = getNodePos(n);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const spanX = Math.max(0.35, maxX - minX);
    const spanY = Math.max(0.35, maxY - minY);
    const padX = Math.min(rect.width * 0.16, 110);
    const padY = Math.min(rect.height * 0.18, 100);
    const scaleX = (rect.width - padX * 2) / spanX;
    const scaleY = (rect.height - padY * 2) / spanY;

    state.cam.x = (minX + maxX) / 2;
    state.cam.y = (minY + maxY) / 2;
    state.cam.scale = Math.max(80, Math.min(720, Math.min(scaleX, scaleY)));
  }

  function zoomBy(factor, cx, cy) {
    const rect = el.canvas.getBoundingClientRect();
    const px = cx ?? rect.width / 2;
    const py = cy ?? rect.height / 2;
    const before = screenToWorld(px, py);
    state.cam.scale = Math.max(55, Math.min(2200, state.cam.scale * factor));
    const after = screenToWorld(px, py);
    state.cam.x += before.x - after.x;
    state.cam.y += before.y - after.y;
    drawGraph();
  }

  // ---------- 그래프 렌더링 ----------
  function computeMatchSet() {
    const hasFilter = state.groupFilter !== "all" || state.searchQuery.trim() !== "" || state.changedOnly;
    if (!hasFilter) return null;
    const ids = new Set(getFilteredPages().map((x) => x.page.id));
    return ids;
  }

  function drawGraph() {
    const rect = el.canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const { nodes, edges } = getVisibleSubgraph();
    const matchSet = computeMatchSet();

    // 포커스(호버 우선, 없으면 선택) 이웃 집합
    const focusId = state.hoveredId || (state.graphMode === "global" ? state.selectedId : null);
    let focusNeighbors = null;
    if (focusId && state.nodeMap.has(focusId)) {
      focusNeighbors = new Set([focusId]);
      for (const e of edges) {
        if (e.a.id === focusId) focusNeighbors.add(e.b.id);
        else if (e.b.id === focusId) focusNeighbors.add(e.a.id);
      }
    }

    // 1. 간선 그리기
    for (const e of edges) {
      const pa = getNodePos(e.a);
      const pb = getNodePos(e.b);
      const sa = worldToScreen(pa.x, pa.y);
      const sb = worldToScreen(pb.x, pb.y);

      const isFocusEdge = focusId && (e.a.id === focusId || e.b.id === focusId);
      const matchesFilter = !matchSet || (matchSet.has(e.a.id) && matchSet.has(e.b.id));

      ctx.beginPath();
      ctx.moveTo(sa.x, sa.y);
      ctx.lineTo(sb.x, sb.y);

      if (e.isNew) {
        ctx.strokeStyle = isFocusEdge ? "#15803d" : "rgba(21, 128, 61, 0.72)";
        ctx.lineWidth = isFocusEdge ? 2.4 : 1.7;
      } else if (isFocusEdge) {
        ctx.strokeStyle = "rgba(16, 29, 20, 0.62)";
        ctx.lineWidth = 1.7;
      } else if (focusId || !matchesFilter) {
        ctx.strokeStyle = "rgba(16, 29, 20, 0.06)";
        ctx.lineWidth = 0.8;
      } else {
        ctx.strokeStyle = state.graphMode === "global"
          ? "rgba(16, 29, 20, 0.14)"
          : "rgba(16, 29, 20, 0.24)";
        ctx.lineWidth = state.graphMode === "global" ? 1 : 1.2;
      }
      ctx.stroke();
    }

    // 2. 노드 그리기
    const labelCandidates = [];

    for (const n of nodes) {
      const p = getNodePos(n);
      const s = worldToScreen(p.x, p.y);
      if (s.x < -40 || s.x > w + 40 || s.y < -40 || s.y > h + 40) continue;

      const g = GROUPS[n.group] || GROUPS.other;
      const isSelected = n.id === state.selectedId;
      const isHovered = n.id === state.hoveredId;
      const isDimmed =
        (focusNeighbors && !focusNeighbors.has(n.id)) ||
        (matchSet && !matchSet.has(n.id) && !isSelected && !isHovered);

      const radius = n.r * (isSelected || isHovered ? 1.28 : 1);

      ctx.save();
      ctx.globalAlpha = isDimmed ? 0.18 : 1;

      // 로컬 신규/수정 글로우 링
      if (n.diffStatus === "added") {
        ctx.beginPath();
        ctx.arc(s.x, s.y, radius + 6, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(21, 128, 61, 0.20)";
        ctx.fill();
        ctx.strokeStyle = "#15803d";
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else if (n.diffStatus === "modified") {
        ctx.beginPath();
        ctx.arc(s.x, s.y, radius + 5, 0, Math.PI * 2);
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = "#b45309";
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 선택 포커스 링
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, radius + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = "#101d14";
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // 노드 본체 (문서 카드는 다이아몬드, 일반 페이지는 원)
      if (n.isCard) {
        const d = radius * 1.18;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y - d);
        ctx.lineTo(s.x + d, s.y);
        ctx.lineTo(s.x, s.y + d);
        ctx.lineTo(s.x - d, s.y);
        ctx.closePath();
        ctx.fillStyle = g.color;
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(s.x, s.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = g.color;
        ctx.fill();
        ctx.strokeStyle = isSelected || isHovered ? "#101d14" : "#ffffff";
        ctx.lineWidth = isSelected || isHovered ? 2 : 1.3;
        ctx.stroke();
      }

      ctx.restore();

      // 라벨 표시 여부 결정
      const showLabel =
        isSelected ||
        isHovered ||
        n.diffStatus !== null ||
        state.graphMode === "local1" ||
        state.labelMode === "all" ||
        (state.labelMode === "cards" && n.isCard) ||
        (state.labelMode === "auto" && (
          n.isCard ||
          state.cam.scale > 460 ||
          (focusNeighbors && focusNeighbors.has(n.id) && focusNeighbors.size <= 22) ||
          (matchSet && matchSet.has(n.id) && matchSet.size <= 24)
        ));

      if (showLabel && !isDimmed) {
        labelCandidates.push({ node: n, sx: s.x, sy: s.y, radius, priority: isSelected || isHovered ? 3 : (n.diffStatus ? 2 : (n.isCard ? 1 : 0)) });
      }
    }

    // 3. 라벨 그리기 (우선순위 높은 순)
    labelCandidates.sort((a, b) => a.priority - b.priority);
    ctx.font = "600 11.5px Pretendard, -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    for (const item of labelCandidates) {
      const { node: n, sx, sy, radius } = item;
      const prefix = n.diffStatus === "added" ? "[NEW] " : n.diffStatus === "modified" ? "[MOD] " : "";
      const rawText = n.isCard ? n.shortLabel : n.id;
      const text = prefix + (rawText.length > 26 ? rawText.slice(0, 25) + "…" : rawText);

      const tw = ctx.measureText(text).width;
      const padX = 5;
      const boxW = tw + padX * 2;
      const boxH = 17;
      const bx = sx - boxW / 2;
      const by = sy + radius + 4;

      ctx.fillStyle = n.id === state.selectedId
        ? "rgba(16, 29, 20, 0.92)"
        : n.diffStatus === "added"
          ? "rgba(231, 247, 236, 0.95)"
          : "rgba(255, 255, 255, 0.88)";
      roundRect(ctx, bx, by, boxW, boxH, 4);
      ctx.fill();

      ctx.strokeStyle = n.id === state.selectedId
        ? "#101d14"
        : n.diffStatus === "added"
          ? "#15803d"
          : "rgba(16, 29, 20, 0.14)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = n.id === state.selectedId
        ? "#ffffff"
        : n.diffStatus === "added"
          ? "#14532d"
          : "#101d14";
      ctx.fillText(text, sx, by + 2.5);
    }
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function hitTestNode(sx, sy) {
    const { nodes } = getVisibleSubgraph();
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      const p = getNodePos(n);
      const s = worldToScreen(p.x, p.y);
      const hitR = Math.max(11, n.r + 4);
      if (Math.hypot(sx - s.x, sy - s.y) <= hitR) return n;
    }
    return null;
  }

  function updateTooltip(node, sx, sy) {
    if (!node) {
      el.tooltip.hidden = true;
      return;
    }
    const page = state.pages[node.id];
    const g = GROUPS[node.group] || GROUPS.other;
    const outCnt = page.links.length;
    const inCnt = (state.backlinks[node.id] || []).filter((id) => !META_PAGES.has(id)).length;
    const diffText = node.diffStatus === "added" ? " · NEW" : node.diffStatus === "modified" ? " · MOD" : "";

    el.tooltip.innerHTML = `
      <div class="tt-title">${escapeHtml(page.title)}</div>
      <div class="tt-meta">${g.label}${diffText} · 연결 ${outCnt} / 백링크 ${inCnt}</div>
    `;
    const rect = el.canvas.getBoundingClientRect();
    const left = Math.min(rect.width - 290, Math.max(10, sx + 14));
    const top = Math.min(rect.height - 70, Math.max(10, sy - 10));
    el.tooltip.style.left = `${left}px`;
    el.tooltip.style.top = `${top}px`;
    el.tooltip.hidden = false;
  }

  // ---------- URL 해시 동기화 ----------
  function syncUrlHash() {
    if (!state.selectedId) return;
    const params = new URLSearchParams();
    params.set("page", state.selectedId);
    if (state.graphMode !== "global") params.set("mode", state.graphMode);
    history.replaceState(null, "", `#${params.toString()}`);
  }

  function applyUrlHash() {
    const raw = location.hash.replace(/^#/, "");
    if (!raw) return;
    const params = new URLSearchParams(raw);
    const page = params.get("page");
    const mode = params.get("mode");
    if (page && state.pages[page]) {
      openPage(page, {
        pushHistory: false,
        mode: mode === "local1" || mode === "local2" ? mode : "global",
      });
    }
  }

  // ---------- 이벤트 바인딩 ----------
  function bindEvents() {
    // 상단 액션
    el.btnOpenLocal.addEventListener("click", openLocalFolder);
    el.btnReloadLocal.addEventListener("click", reloadLocalFolder);
    el.btnResetBase.addEventListener("click", () => {
      state.localDirHandle = null;
      loadWikiData(BASE_DATA.pages, { isLocal: false });
      showToast("GitHub Pages 기본 위키로 돌아왔습니다.");
    });
    el.fallbackDirInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length) handleFallbackDirInput(e.target.files);
    });

    // 로컬 배너 버튼
    el.btnFilterChanged.addEventListener("click", () => {
      state.changedOnly = !state.changedOnly;
      el.btnFilterChanged.classList.toggle("active", state.changedOnly);
      renderPageList();
      drawGraph();
    });
    el.btnOpenLog.addEventListener("click", () => openPage("log", { keepMode: true }));

    // 사용 안내 모달
    el.btnHelp.addEventListener("click", () => { el.helpModal.hidden = false; });
    el.btnCloseHelp.addEventListener("click", () => { el.helpModal.hidden = true; });
    el.helpModal.addEventListener("click", (e) => {
      if (e.target === el.helpModal) el.helpModal.hidden = true;
    });

    // 검색 & 필터
    el.searchInput.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderPageList();
      drawGraph();
    });

    el.filterChips.addEventListener("click", (e) => {
      const btn = e.target.closest(".filter-chip");
      if (!btn) return;
      state.groupFilter = btn.dataset.group;
      renderFilterChips();
      renderPageList();
      drawGraph();
    });

    el.btnClearFilter.addEventListener("click", () => {
      state.groupFilter = "all";
      state.searchQuery = "";
      state.changedOnly = false;
      el.searchInput.value = "";
      el.btnFilterChanged.classList.remove("active");
      renderFilterChips();
      renderPageList();
      drawGraph();
    });

    // 바로 보기
    document.querySelectorAll(".quick-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.open;
        const mode = btn.dataset.mode;
        if (!state.pages[target]) {
          showToast(`'${target}' 페이지가 현재 위키에 없습니다.`);
          return;
        }
        openPage(target, {
          keepMode: mode === "keep",
          mode: mode === "keep" ? null : mode,
        });
      });
    });

    // 좌측 페이지 목록 클릭
    el.pageList.addEventListener("click", (e) => {
      const btn = e.target.closest(".page-item");
      if (!btn) return;
      openPage(btn.dataset.id);
    });

    // 우측 문서 내 위키링크 / 연결 칩 클릭
    el.reader.addEventListener("click", (e) => {
      const link = e.target.closest("[data-wiki-target]");
      if (!link) return;
      e.preventDefault();
      openPage(link.dataset.wikiTarget);
    });

    el.btnHistoryBack.addEventListener("click", () => {
      const prev = state.history.pop();
      if (prev && state.pages[prev]) openPage(prev, { pushHistory: false });
    });

    el.btnFocusLocal.addEventListener("click", () => {
      setGraphMode(state.graphMode === "local1" ? "global" : "local1", { fit: true });
    });

    el.btnCloseReader.addEventListener("click", () => {
      el.workspace.classList.add("reader-collapsed");
      setTimeout(resizeCanvas, 200);
    });

    // 그래프 모드 세그먼트
    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => setGraphMode(btn.dataset.graphMode, { fit: true }));
    });

    // 그래프 컨트롤
    el.btnToggleSidebar.addEventListener("click", () => {
      el.workspace.classList.toggle("sidebar-collapsed");
      setTimeout(resizeCanvas, 200);
    });

    const labelLabels = { auto: "라벨: 자동", all: "라벨: 전체", cards: "라벨: 카드만" };
    const labelOrder = ["auto", "all", "cards"];
    el.btnLabelMode.addEventListener("click", () => {
      const next = labelOrder[(labelOrder.indexOf(state.labelMode) + 1) % labelOrder.length];
      state.labelMode = next;
      el.btnLabelMode.textContent = labelLabels[next];
      drawGraph();
    });

    el.btnRelayout.addEventListener("click", runFullRelayout);
    el.btnZoomIn.addEventListener("click", () => zoomBy(1.25));
    el.btnZoomOut.addEventListener("click", () => zoomBy(0.8));
    el.btnZoomFit.addEventListener("click", () => { fitCamera(); drawGraph(); });

    // 캔버스 마우스 인터랙션
    el.canvas.addEventListener("mousedown", (e) => {
      const rect = el.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hit = hitTestNode(sx, sy);

      state.drag.active = true;
      state.drag.moved = false;
      state.drag.startX = sx;
      state.drag.startY = sy;
      if (hit) {
        state.drag.type = "node";
        state.drag.node = hit;
      } else {
        state.drag.type = "pan";
        state.drag.camX = state.cam.x;
        state.drag.camY = state.cam.y;
      }
      el.canvas.classList.add("dragging");
    });

    window.addEventListener("mousemove", (e) => {
      const rect = el.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (state.drag.active) {
        const dx = sx - state.drag.startX;
        const dy = sy - state.drag.startY;
        if (Math.hypot(dx, dy) > 3) state.drag.moved = true;

        if (state.drag.type === "pan") {
          state.cam.x = state.drag.camX - dx / state.cam.scale;
          state.cam.y = state.drag.camY - dy / state.cam.scale;
          drawGraph();
        } else if (state.drag.type === "node" && state.drag.node) {
          const w = screenToWorld(sx, sy);
          if (state.graphMode !== "global" && state.localPos.has(state.drag.node.id)) {
            state.localPos.set(state.drag.node.id, { x: w.x, y: w.y });
          } else {
            state.drag.node.x = w.x;
            state.drag.node.y = w.y;
          }
          updateTooltip(state.drag.node, sx, sy);
          drawGraph();
        }
        return;
      }

      if (sx < 0 || sy < 0 || sx > rect.width || sy > rect.height) {
        if (state.hoveredId) {
          state.hoveredId = null;
          updateTooltip(null);
          drawGraph();
        }
        return;
      }

      const hit = hitTestNode(sx, sy);
      const nextId = hit ? hit.id : null;
      el.canvas.classList.toggle("pointer", Boolean(hit));
      updateTooltip(hit, sx, sy);
      if (nextId !== state.hoveredId) {
        state.hoveredId = nextId;
        drawGraph();
      }
    });

    window.addEventListener("mouseup", (e) => {
      if (!state.drag.active) return;
      const wasMoved = state.drag.moved;
      const hitNode = state.drag.node;
      state.drag.active = false;
      state.drag.node = null;
      el.canvas.classList.remove("dragging");

      if (!wasMoved && hitNode) {
        openPage(hitNode.id);
      }
    });

    el.canvas.addEventListener("dblclick", (e) => {
      const rect = el.canvas.getBoundingClientRect();
      const hit = hitTestNode(e.clientX - rect.left, e.clientY - rect.top);
      if (hit) {
        openPage(hit.id, { mode: "local1" });
      } else {
        fitCamera();
        drawGraph();
      }
    });

    el.canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = el.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      zoomBy(factor, sx, sy);
    }, { passive: false });

    // 단축키
    window.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement !== el.searchInput) {
        e.preventDefault();
        el.workspace.classList.remove("sidebar-collapsed");
        el.searchInput.focus();
      } else if (e.key === "Escape") {
        el.helpModal.hidden = true;
      }
    });

    // 리사이즈 감지
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(el.canvas);
  }

  // ---------- 초기화 ----------
  bindEvents();
  loadWikiData(BASE_DATA.pages, { isLocal: false });
  resizeCanvas();
  fitCamera();
  drawGraph();
  applyUrlHash();
})();
