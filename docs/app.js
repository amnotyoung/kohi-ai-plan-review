(() => {
  "use strict";

  const KOHI_GROUPS = {
    card:   { label: "문서 카드",     color: "#101d14", stroke: "#101d14", isCard: true },
    dili:   { label: "딜리 예비조사", color: "#a1b61c", stroke: "#101d14" },
    ainaro: { label: "아이나로 평가", color: "#2b7a78", stroke: "#1c5452" },
    koica:  { label: "KOICA 전략·CP", color: "#3563a8", stroke: "#224273" },
    nhssp:  { label: "동티모르 NHSSP", color: "#688270", stroke: "#45594b" },
    stats:  { label: "DHS·WHO 통계",  color: "#c87d28", stroke: "#8f5616" },
    dac:    { label: "OECD DAC 기준", color: "#7a5299", stroke: "#54366b" },
    other:  { label: "기타·새 문서",  color: "#d9534f", stroke: "#9e3330" },
  };
  const KOHI_GROUP_ORDER = ["card", "dili", "ainaro", "koica", "nhssp", "stats", "dac", "other"];

  const DYNAMIC_PALETTE = [
    { color: "#a1b61c", stroke: "#101d14" },
    { color: "#2b7a78", stroke: "#1c5452" },
    { color: "#3563a8", stroke: "#224273" },
    { color: "#c87d28", stroke: "#8f5616" },
    { color: "#7a5299", stroke: "#54366b" },
    { color: "#688270", stroke: "#45594b" },
    { color: "#c44d56", stroke: "#872f36" },
    { color: "#1d8a99", stroke: "#115b66" },
    { color: "#7c6a46", stroke: "#52452b" },
    { color: "#4f6d9a", stroke: "#314666" },
  ];

  const META_NAMES = new Set(["readme", "index", "log"]);
  const WIKILINK_RE = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
  const MDLINK_RE = /(?<!!)\[[^\]]+\]\(([^)#\s]+\.md)(?:#[^)]+)?\)/g;
  const H1_RE = /^#\s+(.+)$/m;

  const BASE_DATA = window.WIKI_DATA;
  if (!BASE_DATA || !BASE_DATA.pages) {
    document.body.innerHTML = "<p style='padding:24px'>wiki-data.js를 불러오지 못했습니다. build_wiki_site.py를 실행해 주세요.</p>";
    return;
  }

  // 상태
  const state = {
    isLocal: false,
    isExternalWiki: false, // 기본(동티모르) 위키와 다른 별도 LLM Wiki 프로젝트 여부
    localDirName: "",
    localDirHandle: null,
    localBaseline: null,   // 외부 위키를 처음 열었을 때의 스냅샷 (다시 불러오기 Diff용)
    groups: { ...KOHI_GROUPS },
    groupOrder: [...KOHI_GROUP_ORDER],
    pages: {},
    targetResolver: new Map(), // 소문자/상대경로/파일명 -> page.id
    backlinks: {},
    graphNodes: [],        // [{ id, x, y, r, degree, group, isCard, diffStatus }]
    nodeMap: new Map(),    // id -> node
    edges: [],             // [{ a, b, isNew }]
    removedIds: [],
    selectedId: null,
    hoveredId: null,
    history: [],
    graphMode: "global",   // 'global' | 'local1' | 'local2'
    groupFilter: "all",
    changedOnly: false,
    searchQuery: "",
    labelMode: "auto",     // 'auto' | 'all' | 'cards'
    cam: { x: 0, y: 0, scale: 1 },
    drag: { active: false, type: null, node: null, startX: 0, startY: 0, camX: 0, camY: 0, moved: false },
    localPos: new Map(),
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
    quickGrid: document.getElementById("quick-grid"),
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
  function isMetaName(pageId) {
    const base = pageId.split("/").pop().toLowerCase();
    return META_NAMES.has(base);
  }

  function classifyKohiGroup(pageId) {
    if (isMetaName(pageId)) return "meta";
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
    let currentKey = null;

    for (const line of raw.split("\n")) {
      const listMatch = /^\s*-\s+(.+)$/.exec(line);
      if (listMatch && currentKey) {
        const val = listMatch[1].trim().replace(/^["']|["']$/g, "");
        meta[currentKey] = meta[currentKey] ? `${meta[currentKey]}, ${val}` : val;
        continue;
      }
      const idx = line.indexOf(":");
      if (idx > 0 && !line.startsWith(" ")) {
        const k = line.slice(0, idx).trim();
        let v = line.slice(idx + 1).trim();
        v = v.replace(/^["']|["']$/g, "");
        meta[k] = v;
        currentKey = k;
      }
    }
    return { meta, body };
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function stripQuotes(s) {
    return s.replace(/^["']|["']$/g, "").trim();
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, 3200);
  }

  // 상대 마크다운 경로 해석 (예: ../concepts/foo.md -> concepts/foo)
  function resolveRelativeMdPath(fromRelPath, href) {
    if (/^(https?:|mailto:|#)/i.test(href)) return null;
    const clean = href.split("#")[0].split("?")[0];
    if (!clean.toLowerCase().endsWith(".md")) return null;
    const baseParts = (fromRelPath || "").split("/").slice(0, -1);
    const relParts = clean.split("/");
    const stack = [...baseParts];
    for (const seg of relParts) {
      if (!seg || seg === ".") continue;
      if (seg === "..") stack.pop();
      else stack.push(seg);
    }
    return stack.join("/").replace(/\.md$/i, "");
  }

  // ---------- 동적 그룹 & 전체 레이아웃 ----------
  function buildDynamicGroups(entries) {
    const folderCounts = new Map();
    for (const e of entries) {
      if (e.isMeta) continue;
      const gKey = e.dynamicGroup;
      folderCounts.set(gKey, (folderCounts.get(gKey) || 0) + 1);
    }

    const groups = {};
    const order = [];
    const sortedKeys = Array.from(folderCounts.keys()).sort((a, b) => {
      if (a === "hub") return -1;
      if (b === "hub") return 1;
      if (a === "root") return -1;
      if (b === "root") return 1;
      return (folderCounts.get(b) || 0) - (folderCounts.get(a) || 0) || a.localeCompare(b, "ko");
    });

    let palIdx = 0;
    for (const k of sortedKeys) {
      if (k === "hub") {
        groups[k] = { label: "허브·개요", color: "#101d14", stroke: "#101d14", isCard: true };
      } else {
        const pal = DYNAMIC_PALETTE[palIdx % DYNAMIC_PALETTE.length];
        palIdx++;
        const label = k === "root" ? "루트 페이지" : k;
        groups[k] = { label, color: pal.color, stroke: pal.stroke, isCard: false };
      }
      order.push(k);
    }
    return { groups, order };
  }

  function computeFullLayout(nodes, edges, groupOrder) {
    const n = nodes.length;
    if (n === 0) return;
    if (n === 1) {
      nodes[0].x = 0;
      nodes[0].y = 0;
      return;
    }

    // 그룹별 원형 앵커에 초기 배치 (결정적 시드)
    const anchors = new Map();
    const nonHub = groupOrder.filter((g) => g !== "card" && g !== "hub");
    nonHub.forEach((g, idx) => {
      const angle = (idx / Math.max(nonHub.length, 1)) * Math.PI * 2 - Math.PI / 2;
      anchors.set(g, { x: Math.cos(angle) * 0.55, y: Math.sin(angle) * 0.55 });
    });
    anchors.set("card", { x: 0, y: 0 });
    anchors.set("hub", { x: 0, y: 0 });

    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const idxMap = new Map();
    nodes.forEach((node, i) => {
      idxMap.set(node, i);
      const a = anchors.get(node.group) || { x: 0, y: 0 };
      node.x = a.x + (rand() - 0.5) * 0.5;
      node.y = a.y + (rand() - 0.5) * 0.5;
    });

    const area = 4.0;
    const k = Math.sqrt(area / n) * 1.18;
    let temp = 0.28;
    const iters = n > 200 ? 110 : n > 100 ? 160 : 210;

    for (let it = 0; it < iters; it++) {
      const dxArr = new Float64Array(n);
      const dyArr = new Float64Array(n);

      for (let i = 0; i < n; i++) {
        const xi = nodes[i].x;
        const yi = nodes[i].y;
        for (let j = i + 1; j < n; j++) {
          let dx = xi - nodes[j].x;
          let dy = yi - nodes[j].y;
          let dist2 = dx * dx + dy * dy;
          if (dist2 < 1e-6) {
            dx = (rand() - 0.5) * 1e-2;
            dy = (rand() - 0.5) * 1e-2;
            dist2 = dx * dx + dy * dy;
          }
          const dist = Math.sqrt(dist2);
          const f = (k * k) / dist;
          const fx = (dx / dist) * f;
          const fy = (dy / dist) * f;
          dxArr[i] += fx;
          dyArr[i] += fy;
          dxArr[j] -= fx;
          dyArr[j] -= fy;
        }
      }

      for (const e of edges) {
        const ia = idxMap.get(e.a);
        const ib = idxMap.get(e.b);
        if (ia === undefined || ib === undefined) continue;
        const dx = e.a.x - e.b.x;
        const dy = e.a.y - e.b.y;
        const dist = Math.hypot(dx, dy) || 1e-4;
        const f = (dist * dist) / (k * 1.15);
        const fx = (dx / dist) * f;
        const fy = (dy / dist) * f;
        dxArr[ia] -= fx;
        dyArr[ia] -= fy;
        dxArr[ib] += fx;
        dyArr[ib] += fy;
      }

      for (let i = 0; i < n; i++) {
        dxArr[i] -= nodes[i].x * 0.08;
        dyArr[i] -= nodes[i].y * 0.08;
        const dl = Math.hypot(dxArr[i], dyArr[i]) || 1e-4;
        const step = Math.min(dl, temp);
        nodes[i].x += (dxArr[i] / dl) * step;
        nodes[i].y += (dyArr[i] / dl) * step;
      }
      temp *= 0.985;
    }

    // 중심 정렬 & 정규화
    let cx = 0, cy = 0;
    for (const node of nodes) { cx += node.x; cy += node.y; }
    cx /= n; cy /= n;
    let maxR = 1e-4;
    for (const node of nodes) {
      node.x -= cx;
      node.y -= cy;
      maxR = Math.max(maxR, Math.hypot(node.x, node.y));
    }
    for (const node of nodes) {
      node.x /= maxR;
      node.y /= maxR;
    }
  }

  // ---------- 위키 데이터 로드 & 스마트 Diff ----------
  function loadWikiData(rawPages, options = {}) {
    const { isLocal = false, dirName = "", isReload = false } = options;
    state.isLocal = isLocal;
    state.localDirName = dirName;

    const rawIds = Object.keys(rawPages);
    const baseIds = new Set(Object.keys(BASE_DATA.pages));

    // 현재 연 로컬 위키가 KOHI 기본 위키의 사본인지, 별도 프로젝트의 위키인지 자동 판별
    let overlap = 0;
    for (const id of rawIds) {
      if (baseIds.has(id) && !isMetaName(id)) overlap++;
    }
    const nonMetaRawCount = rawIds.filter((id) => !isMetaName(id)).length || 1;
    const isKohiWiki = !isLocal || (overlap / nonMetaRawCount >= 0.2);
    state.isExternalWiki = isLocal && !isKohiWiki;

    // Diff 기준선 결정:
    // - KOHI 기본 위키 사본: BASE_DATA.pages와 비교
    // - 별도 외부 위키: 처음 열 때는 기준선 스냅샷 저장(Diff 없음), '다시 불러오기' 시 기준선 대비 Diff 표시!
    let baselinePages = null;
    if (isLocal) {
      if (isKohiWiki) {
        baselinePages = BASE_DATA.pages;
        state.localBaseline = null;
      } else if (isReload && state.localBaseline) {
        baselinePages = state.localBaseline;
      } else {
        // 외부 위키 첫 로드 → 스냅샷 저장
        const snap = {};
        for (const [id, p] of Object.entries(rawPages)) {
          snap[id] = { id, content: p.content };
        }
        state.localBaseline = snap;
        baselinePages = null;
      }
    } else {
      state.localBaseline = null;
    }

    // 1단계: 메타데이터 및 타깃 리졸버 구축
    const prePages = {};
    const targetResolver = new Map();
    const stemCounts = new Map();
    for (const [id, src] of Object.entries(rawPages)) {
      const stem = id.split("/").pop().toLowerCase();
      stemCounts.set(stem, (stemCounts.get(stem) || 0) + 1);
    }

    for (const id of rawIds.sort()) {
      const src = rawPages[id];
      const content = src.content.replace(/\r\n/g, "\n");
      const { meta, body } = parseFrontmatter(content);
      const h1 = H1_RE.exec(body);
      const title = stripQuotes(src.title || meta.title || (h1 ? h1[1].trim() : (meta["인용 표기"] || id.split("/").pop().replace(/[_-]/g, " "))));
      const relPath = src.relPath || `${id}.md`;
      const folder = src.folder || (relPath.includes("/") ? relPath.split("/")[0] : "");
      const isMeta = isMetaName(id);
      const typeLower = (meta.type || "").toLowerCase();
      const isCard = isKohiWiki
        ? id.startsWith("문서_")
        : (id.startsWith("문서_") || typeLower === "overview" || typeLower === "moc" || typeLower === "hub" || id.toLowerCase() === "overview");

      const dynamicGroup = isMeta
        ? "meta"
        : isCard
          ? "hub"
          : (folder || typeLower || "root");

      prePages[id] = {
        id,
        relPath,
        folder,
        title,
        shortLabel: meta["인용 표기"] || (id.startsWith("문서_") ? id.slice(3) : id.split("/").pop()),
        isCard,
        isMeta,
        dynamicGroup,
        group: isKohiWiki ? (src.group || classifyKohiGroup(id)) : dynamicGroup,
        meta,
        content,
        body,
        x: typeof src.x === "number" ? src.x : (isKohiWiki && BASE_DATA.pages[id] && typeof BASE_DATA.pages[id].x === "number" ? BASE_DATA.pages[id].x : null),
        y: typeof src.y === "number" ? src.y : (isKohiWiki && BASE_DATA.pages[id] && typeof BASE_DATA.pages[id].y === "number" ? BASE_DATA.pages[id].y : null),
      };

      // 다양한 링크 표기법 매핑 (정확 ID, 소문자 ID, 상대경로(확장자 제외), 단일 파일명)
      targetResolver.set(id, id);
      targetResolver.set(id.toLowerCase(), id);
      const relNoExt = relPath.replace(/\.md$/i, "");
      targetResolver.set(relNoExt, id);
      targetResolver.set(relNoExt.toLowerCase(), id);
      const stem = id.split("/").pop();
      if (stemCounts.get(stem.toLowerCase()) === 1) {
        targetResolver.set(stem, id);
        targetResolver.set(stem.toLowerCase(), id);
      }
    }

    // 동적/고정 그룹 팔레트 설정
    if (isKohiWiki) {
      state.groups = { ...KOHI_GROUPS };
      state.groupOrder = [...KOHI_GROUP_ORDER];
    } else {
      const dyn = buildDynamicGroups(Object.values(prePages));
      state.groups = dyn.groups;
      state.groupOrder = dyn.order;
    }

    const resolveTarget = (raw, fromRelPath) => {
      const cleaned = raw.trim().replace(/\.md$/i, "");
      if (targetResolver.has(cleaned)) return targetResolver.get(cleaned);
      if (targetResolver.has(cleaned.toLowerCase())) return targetResolver.get(cleaned.toLowerCase());
      const stem = cleaned.split("/").pop();
      if (targetResolver.has(stem)) return targetResolver.get(stem);
      if (targetResolver.has(stem.toLowerCase())) return targetResolver.get(stem.toLowerCase());
      if (fromRelPath) {
        const rel = resolveRelativeMdPath(fromRelPath, raw);
        if (rel && targetResolver.has(rel.toLowerCase())) return targetResolver.get(rel.toLowerCase());
      }
      return null;
    };

    // 2단계: 링크 파싱 & Diff 계산
    const pages = {};
    let addedCount = 0;
    let modifiedCount = 0;
    let totalBroken = 0;

    for (const p of Object.values(prePages)) {
      const seen = new Set();
      const links = [];
      const brokenLinks = [];

      // [[위키링크]] 파싱
      WIKILINK_RE.lastIndex = 0;
      let m;
      while ((m = WIKILINK_RE.exec(p.content)) !== null) {
        const rawTarget = m[1].trim();
        if (!rawTarget) continue;
        const resolved = resolveTarget(rawTarget, p.relPath);
        if (resolved) {
          if (resolved !== p.id && !seen.has(resolved)) {
            seen.add(resolved);
            links.push(resolved);
          }
        } else if (!seen.has(`broken:${rawTarget}`)) {
          seen.add(`broken:${rawTarget}`);
          brokenLinks.push(rawTarget);
        }
      }

      // [텍스트](상대경로.md) 마크다운 내부 링크도 위키에 존재하면 연결
      MDLINK_RE.lastIndex = 0;
      while ((m = MDLINK_RE.exec(p.content)) !== null) {
        const rel = resolveRelativeMdPath(p.relPath, m[1]);
        if (!rel) continue;
        const resolved = resolveTarget(rel, p.relPath);
        if (resolved && resolved !== p.id && !seen.has(resolved)) {
          seen.add(resolved);
          links.push(resolved);
        }
      }

      totalBroken += brokenLinks.length;

      let diffStatus = null;
      if (baselinePages) {
        if (!baselinePages[p.id]) {
          diffStatus = "added";
          addedCount++;
        } else if (baselinePages[p.id].content.replace(/\r\n/g, "\n").trim() !== p.content.trim()) {
          diffStatus = "modified";
          modifiedCount++;
        }
      }

      pages[p.id] = {
        ...p,
        links,
        brokenLinks,
        diffStatus,
      };
    }

    const removedIds = baselinePages
      ? Object.keys(baselinePages).filter((id) => !pages[id]).sort()
      : [];

    // 백링크 계산
    const backlinks = {};
    for (const id of Object.keys(pages)) backlinks[id] = [];
    for (const p of Object.values(pages)) {
      for (const target of p.links) {
        if (backlinks[target]) backlinks[target].push(p.id);
      }
    }
    for (const id of Object.keys(backlinks)) backlinks[id].sort();

    // 그래프 노드 & 엣지 (README, index, log 제외)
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
        degree: 0,
        r: p.isCard ? 10 : 6,
      };
      nodeMap.set(p.id, node);
      return node;
    });

    // 이전 기준선 엣지 (신규 연결선 강조용)
    const baseEdgeSet = new Set();
    if (baselinePages) {
      for (const bp of Object.values(baselinePages)) {
        if (isMetaName(bp.id)) continue;
        const bLinks = bp.links || [];
        if (bLinks.length > 0) {
          for (const t of bLinks) {
            if (isMetaName(t)) continue;
            const key = bp.id < t ? `${bp.id}||${t}` : `${t}||${bp.id}`;
            baseEdgeSet.add(key);
          }
        } else if (bp.content) {
          WIKILINK_RE.lastIndex = 0;
          let m;
          while ((m = WIKILINK_RE.exec(bp.content)) !== null) {
            const resolved = resolveTarget(m[1], bp.relPath);
            if (resolved && !isMetaName(resolved) && resolved !== bp.id) {
              const key = bp.id < resolved ? `${bp.id}||${resolved}` : `${resolved}||${bp.id}`;
              baseEdgeSet.add(key);
            }
          }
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
        edges.push({ a, b, isNew: Boolean(baselinePages) && !baseEdgeSet.has(key) });
      }
    }

    for (const node of graphNodes) {
      node.r = node.isCard
        ? Math.min(14, 9 + Math.sqrt(node.degree) * 0.7)
        : Math.min(11, 5 + Math.sqrt(node.degree) * 0.85);
    }

    // 레이아웃 계산
    const missingCoordNodes = graphNodes.filter((n) => n.x === null || n.y === null);
    if (missingCoordNodes.length > graphNodes.length * 0.45) {
      // 전혀 다른 위키이거나 대부분 새 좌표 → 전체 2D Force-Directed 레이아웃 실행!
      computeFullLayout(graphNodes, edges, state.groupOrder);
    } else if (missingCoordNodes.length > 0) {
      // 일부 신규 노드만 추가됨 → 연결 이웃 근처 배치 후 가볍게 완화
      for (const node of missingCoordNodes) {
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
      }
      state.graphNodes = graphNodes;
      state.edges = edges;
      relaxNodes(missingCoordNodes, 55);
    }

    state.pages = pages;
    state.targetResolver = targetResolver;
    state.backlinks = backlinks;
    state.graphNodes = graphNodes;
    state.nodeMap = nodeMap;
    state.edges = edges;
    state.removedIds = removedIds;
    state.groupFilter = "all";
    state.graphMode = "global";
    state.localPos.clear();
    document.querySelectorAll(".seg-btn").forEach((btn) => {
      const active = btn.dataset.graphMode === "global";
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    // UI 갱신
    updateHeaderUI({
      addedCount,
      modifiedCount,
      removedCount: removedIds.length,
      totalBroken,
      hasBaseline: Boolean(baselinePages),
    });
    renderQuickLinks(isKohiWiki);
    renderFilterChips();
    renderLegend();
    renderPageList();

    // 초기 선택 페이지 결정
    if (state.selectedId && state.pages[state.selectedId]) {
      openPage(state.selectedId, { pushHistory: false, keepMode: true });
    } else if (baselinePages && missingCoordNodes.length > 0) {
      openPage(missingCoordNodes[0].id, { pushHistory: false, keepMode: false });
    } else if (state.isExternalWiki) {
      const startPage = state.pages.overview || state.pages.index || state.pages.README;
      if (startPage) openPage(startPage.id, { pushHistory: false, keepMode: true });
      else {
        state.selectedId = null;
        el.readerContent.hidden = true;
        el.readerEmpty.hidden = false;
      }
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
    computeFullLayout(state.graphNodes, state.edges, state.groupOrder);
    fitCamera();
    drawGraph();
    showToast("전체 그래프 배치를 정돈했습니다.");
  }

  // ---------- 헤더 & 배너 UI ----------
  function updateHeaderUI({ addedCount, modifiedCount, removedCount, totalBroken, hasBaseline }) {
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

      const hasLog = Boolean(state.pages.log);
      el.btnOpenLog.hidden = !hasLog;

      const totalChanges = addedCount + modifiedCount + removedCount;
      if (hasBaseline && totalChanges > 0) {
        const refLabel = state.isExternalWiki ? "이전 불러오기 대비" : "기본 위키 대비";
        el.diffSummary.innerHTML =
          `${refLabel} 변경 감지: <strong>신규 +${addedCount}</strong> · <strong>수정 ~${modifiedCount}</strong>` +
          (removedCount ? ` · <strong>삭제 -${removedCount}</strong>` : "");
        el.btnFilterChanged.hidden = false;
      } else if (state.isExternalWiki) {
        el.diffSummary.textContent =
          `외부 위키(${state.localDirName})를 열었습니다. AI로 갱신한 뒤 ‘다시 불러오기’를 누르면 지금 시점 대비 변경 노드를 강조합니다.`;
        el.btnFilterChanged.hidden = true;
        state.changedOnly = false;
        el.btnFilterChanged.classList.remove("active");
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

  // ---------- 동적 바로 보기 칩 ----------
  function renderQuickLinks(isKohiWiki) {
    let items = [];
    if (isKohiWiki) {
      items = [
        { id: "딜리_우리정부_KOICA전략", label: "딜리 정책 부합성", mode: "local1" },
        { id: "딜리_과거사업_교훈", label: "아이나로 교훈 연결", mode: "local1" },
        { id: "README", label: "위키 목차 (README)", mode: "keep" },
        { id: "log", label: "갱신 기록 (log)", mode: "keep" },
      ].filter((x) => Boolean(state.pages[x.id]));
    } else {
      // 외부 위키: 핵심 진입점(overview/index/README/log) + 연결이 가장 많은 상위 노드
      const hubs = [...state.graphNodes]
        .sort((a, b) => (b.isCard - a.isCard) || (b.degree - a.degree))
        .slice(0, 2);
      for (const h of hubs) {
        items.push({ id: h.id, label: h.shortLabel, mode: "local1" });
      }
      if (state.pages.index) items.push({ id: "index", label: "목차 (index)", mode: "keep" });
      else if (state.pages.README) items.push({ id: "README", label: "목차 (README)", mode: "keep" });
      if (state.pages.log) items.push({ id: "log", label: "갱신 기록 (log)", mode: "keep" });
    }

    el.quickGrid.innerHTML = items
      .map((it) => `<button class="quick-chip" data-open="${escapeHtml(it.id)}" data-mode="${it.mode}" type="button" title="${escapeHtml(it.label)}">${escapeHtml(it.label)}</button>`)
      .join("");
  }

  // ---------- 로컬 폴더 재귀 스캔 (File System Access API + 폴백) ----------
  async function collectMdRecursive(dirHandle, prefix = "", depth = 0) {
    const results = [];
    if (depth > 5) return results;
    for await (const [name, handle] of dirHandle.entries()) {
      if (name.startsWith(".") || name === "node_modules" || name === "__pycache__") continue;
      const relPath = prefix ? `${prefix}/${name}` : name;
      if (handle.kind === "file" && name.toLowerCase().endsWith(".md")) {
        results.push({ name, relPath, folder: prefix.split("/")[0] || "", handle });
      } else if (handle.kind === "directory") {
        const sub = await collectMdRecursive(handle, relPath, depth + 1);
        results.push(...sub);
      }
    }
    return results;
  }

  async function readMarkdownFilesFromHandle(dirHandle) {
    let targetHandle = dirHandle;
    let label = dirHandle.name;

    // 상위 폴더(예: 실습자료/ 또는 llm-wiki/)를 골랐을 때 하위 wiki/ 폴더 자동 감지
    let rootMdCount = 0;
    let wikiSubHandle = null;
    for await (const [name, handle] of dirHandle.entries()) {
      if (name.startsWith(".")) continue;
      if (handle.kind === "file" && name.toLowerCase().endsWith(".md")) rootMdCount++;
      else if (handle.kind === "directory" && name.toLowerCase() === "wiki") wikiSubHandle = handle;
    }

    if (wikiSubHandle && rootMdCount <= 3) {
      const subFiles = await collectMdRecursive(wikiSubHandle);
      if (subFiles.length > rootMdCount) {
        targetHandle = wikiSubHandle;
        label = `${dirHandle.name}/${wikiSubHandle.name}`;
        return { rawPages: await buildRawPagesFromEntries(subFiles), label, targetHandle };
      }
    }

    const entries = await collectMdRecursive(targetHandle);
    if (entries.length === 0) {
      throw new Error("선택한 폴더(하위 폴더 포함)에 .md 위키 파일이 없습니다.");
    }
    return { rawPages: await buildRawPagesFromEntries(entries), label, targetHandle };
  }

  async function buildRawPagesFromEntries(entries) {
    // 파일명 중복 체크: 중복 없으면 stem을 ID로, 중복 있으면 상대경로(확장자 제외)를 ID로
    const stemCounts = new Map();
    for (const e of entries) {
      const stem = e.name.slice(0, -3);
      stemCounts.set(stem, (stemCounts.get(stem) || 0) + 1);
    }

    const rawPages = {};
    for (const e of entries) {
      const file = await e.handle.getFile();
      const content = await file.text();
      const stem = e.name.slice(0, -3);
      const id = stemCounts.get(stem) === 1 ? stem : e.relPath.slice(0, -3);
      rawPages[id] = { id, relPath: e.relPath, folder: e.folder, content };
    }
    return rawPages;
  }

  async function openLocalFolder() {
    if (typeof window.showDirectoryPicker === "function") {
      try {
        const picked = await window.showDirectoryPicker({ mode: "read" });
        const { rawPages, label, targetHandle } = await readMarkdownFilesFromHandle(picked);
        state.localDirHandle = targetHandle;
        loadWikiData(rawPages, { isLocal: true, dirName: label, isReload: false });
        showToast(`로컬 위키(${Object.keys(rawPages).length}개 파일)를 불러왔습니다.`);
      } catch (err) {
        if (err && err.name === "AbortError") return;
        showToast(err.message || "폴더를 열지 못했습니다.");
      }
    } else {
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
      loadWikiData(rawPages, { isLocal: true, dirName: label, isReload: true });
      showToast(`최신 위키(${Object.keys(rawPages).length}개 파일)를 다시 불러왔습니다.`);
    } catch (err) {
      showToast(err.message || "다시 불러오기에 실패했습니다.");
    }
  }

  async function handleFallbackDirInput(files) {
    const mdFiles = Array.from(files).filter((f) => {
      const path = f.webkitRelativePath || f.name;
      const parts = path.split("/");
      if (parts.some((seg) => seg.startsWith(".") || seg === "node_modules")) return false;
      return f.name.toLowerCase().endsWith(".md");
    });
    if (mdFiles.length === 0) {
      showToast("선택한 폴더에 .md 파일이 없습니다.");
      return;
    }

    // 상위 폴더를 골랐을 때 하위 wiki/ 폴더가 있으면 그 안의 파일만 우선 사용
    const firstParts = (mdFiles[0].webkitRelativePath || mdFiles[0].name).split("/");
    const rootName = firstParts[0] || "wiki";
    const wikiSubFiles = mdFiles.filter((f) => {
      const parts = (f.webkitRelativePath || "").split("/");
      return parts.length >= 3 && parts[1].toLowerCase() === "wiki";
    });
    const rootDirectFiles = mdFiles.filter((f) => (f.webkitRelativePath || "").split("/").length === 2);
    const useWikiSub = wikiSubFiles.length > rootDirectFiles.length && rootDirectFiles.length <= 3;
    const chosen = useWikiSub ? wikiSubFiles : mdFiles;

    const stemCounts = new Map();
    for (const f of chosen) {
      const stem = f.name.slice(0, -3);
      stemCounts.set(stem, (stemCounts.get(stem) || 0) + 1);
    }

    const rawPages = {};
    for (const f of chosen) {
      const parts = (f.webkitRelativePath || f.name).split("/");
      const relParts = useWikiSub ? parts.slice(2) : parts.slice(1);
      const relPath = relParts.join("/") || f.name;
      const folder = relParts.length > 1 ? relParts[0] : "";
      const stem = f.name.slice(0, -3);
      const id = stemCounts.get(stem) === 1 ? stem : relPath.slice(0, -3);
      const content = await f.text();
      rawPages[id] = { id, relPath, folder, content };
    }

    const dirName = useWikiSub ? `${rootName}/wiki` : rootName;
    state.localDirHandle = null;
    loadWikiData(rawPages, { isLocal: true, dirName, isReload: false });
    showToast(`로컬 위키(${Object.keys(rawPages).length}개 파일)를 불러왔습니다.`);
  }

  // ---------- 필터 & 사이드바 목록 ----------
  function renderLegend() {
    const counts = {};
    for (const n of state.graphNodes) counts[n.group] = (counts[n.group] || 0) + 1;
    el.legendItems.innerHTML = state.groupOrder
      .filter((k) => counts[k] > 0)
      .map((k) => {
        const g = state.groups[k] || { label: k, color: "#688270", stroke: "#45594b", isCard: false };
        return `<div class="legend-item">
          <span class="legend-swatch ${g.isCard ? "is-card" : ""}" style="background:${g.color};border:1px solid ${g.stroke}"></span>
          <span>${escapeHtml(g.label)}</span>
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
    for (const k of state.groupOrder) {
      if (!counts[k]) continue;
      const g = state.groups[k] || { label: k, color: "#688270" };
      chips.push(
        `<button class="filter-chip ${state.groupFilter === k ? "active" : ""}" data-group="${escapeHtml(k)}" type="button">
          <span class="chip-dot" style="background:${g.color}"></span>
          ${escapeHtml(g.label)} <span class="chip-cnt">${counts[k]}</span>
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
      const g = state.groups[p.group] || { color: "#566151", label: "메타" };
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

  // ---------- 마크다운 렌더러 ----------
  function lookupPageId(rawTarget, fromRelPath) {
    const cleaned = rawTarget.trim().replace(/\.md$/i, "");
    if (state.targetResolver.has(cleaned)) return state.targetResolver.get(cleaned);
    if (state.targetResolver.has(cleaned.toLowerCase())) return state.targetResolver.get(cleaned.toLowerCase());
    const stem = cleaned.split("/").pop();
    if (state.targetResolver.has(stem)) return state.targetResolver.get(stem);
    if (state.targetResolver.has(stem.toLowerCase())) return state.targetResolver.get(stem.toLowerCase());
    if (fromRelPath) {
      const rel = resolveRelativeMdPath(fromRelPath, rawTarget);
      if (rel && state.targetResolver.has(rel.toLowerCase())) return state.targetResolver.get(rel.toLowerCase());
    }
    return null;
  }

  function renderInline(text, fromRelPath) {
    let s = escapeHtml(text);

    const codeTokens = [];
    s = s.replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeTokens.push(`<code>${code}</code>`) - 1;
      return `\u0000CODE${idx}\u0000`;
    });

    // [[위키링크]]
    s = s.replace(/\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g, (_, targetRaw, _anchor, alias) => {
      const resolved = lookupPageId(targetRaw, fromRelPath);
      const label = (alias || targetRaw).trim();
      if (resolved) {
        return `<a href="#page=${encodeURIComponent(resolved)}" class="wikilink" data-wiki-target="${escapeHtml(resolved)}">${label}</a>`;
      }
      return `<span class="wikilink broken" title="존재하지 않는 페이지: ${escapeHtml(targetRaw.trim())}">${label} (없음)</span>`;
    });

    // 외부 또는 내부 .md 링크 [label](url)
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (full, label, href) => {
      if (/^https?:\/\//i.test(href)) {
        return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      }
      const rel = resolveRelativeMdPath(fromRelPath, href);
      const resolved = rel ? lookupPageId(rel, fromRelPath) : null;
      if (resolved) {
        return `<a href="#page=${encodeURIComponent(resolved)}" class="wikilink" data-wiki-target="${escapeHtml(resolved)}">${label}</a>`;
      }
      return full;
    });

    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");

    // 출처 쪽수 인용 배지
    s = s.replace(/\(([^()]{2,30}\s+p\.\d+(?:~p\.\d+)?(?:,\s*p\.\d+(?:~p\.\d+)?)*)\)/g, `<span class="cite-pill">$1</span>`);

    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeTokens[Number(i)]);
    return s;
  }

  function renderMarkdown(md, fromRelPath) {
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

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

      if (/^---+$/.test(line.trim())) {
        out.push("<hr />");
        i++;
        continue;
      }

      const hm = /^(#{1,4})\s+(.+)$/.exec(line);
      if (hm) {
        const lvl = hm[1].length;
        out.push(`<h${lvl}>${renderInline(hm[2].trim(), fromRelPath)}</h${lvl}>`);
        i++;
        continue;
      }

      if (line.trim().startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
        const splitRow = (r) => r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
        const headers = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h, fromRelPath)}</th>`).join("")}</tr></thead>`;
        const tbody = `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c, fromRelPath)}</td>`).join("")}</tr>`).join("")}</tbody>`;
        out.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
        continue;
      }

      if (line.trim().startsWith(">")) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          qLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        out.push(`<blockquote>${qLines.map((l) => renderInline(l, fromRelPath)).join("<br/>")}</blockquote>`);
        continue;
      }

      if (/^\s*[-*]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
          i++;
        }
        out.push(`<ul>${items.map((it) => `<li>${renderInline(it, fromRelPath)}</li>`).join("")}</ul>`);
        continue;
      }

      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
          i++;
        }
        out.push(`<ol>${items.map((it) => `<li>${renderInline(it, fromRelPath)}</li>`).join("")}</ol>`);
        continue;
      }

      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s|```|---+$|\s*[-*]\s+|\s*\d+\.\s+|>\s?|\|)/.test(lines[i])
      ) {
        pLines.push(lines[i]);
        i++;
      }
      out.push(`<p>${pLines.map((l) => renderInline(l, fromRelPath)).join("<br/>")}</p>`);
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

    const g = state.groups[page.group] || { label: "메타 문서", color: "#566151" };
    el.readerGroupBadge.innerHTML = `<span class="chip-dot" style="background:${g.color}"></span>${escapeHtml(g.label)}`;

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
    el.readerFilename.textContent = `wiki/${page.relPath}`;
    el.btnFocusLocal.hidden = page.isMeta;

    const metaKeys = Object.keys(page.meta).filter((k) => page.meta[k]);
    if (metaKeys.length > 0) {
      el.readerMeta.innerHTML = metaKeys
        .map((k) => `<div class="meta-k">${escapeHtml(k)}</div><div class="meta-v">${escapeHtml(page.meta[k])}</div>`)
        .join("");
      el.readerMeta.hidden = false;
    } else {
      el.readerMeta.hidden = true;
    }

    if (page.brokenLinks.length > 0) {
      el.readerBroken.innerHTML =
        `<strong>깨진 링크 ${page.brokenLinks.length}건:</strong> ` +
        page.brokenLinks.map((b) => `<code>[[${escapeHtml(b)}]]</code>`).join(", ");
      el.readerBroken.hidden = false;
    } else {
      el.readerBroken.hidden = true;
    }

    el.readerBody.innerHTML = renderMarkdown(page.body, page.relPath);
    el.readerScroll.scrollTop = 0;

    const outList = page.links.filter((t) => state.pages[t]);
    const inList = (state.backlinks[id] || []).filter((t) => state.pages[t] && !isMetaName(t));

    el.outCount.textContent = outList.length;
    el.outLinks.innerHTML = outList.length
      ? outList.map(renderConnChip).join("")
      : `<span class="conn-empty">연결된 페이지 없음</span>`;

    el.inCount.textContent = inList.length;
    el.inLinks.innerHTML = inList.length
      ? inList.map(renderConnChip).join("")
      : `<span class="conn-empty">참조하는 페이지 없음</span>`;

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
    const g = state.groups[p.group] || { color: "#566151" };
    return `<button class="conn-chip" data-wiki-target="${escapeHtml(targetId)}" type="button">
      <span class="chip-dot" style="background:${g.color}"></span>
      ${escapeHtml(targetId)}
    </button>`;
  }

  // ---------- 그래프 모드 & 로컬 서브그래프 ----------
  function setGraphMode(mode, { fit = true } = {}) {
    if (mode !== "global") {
      if (!state.selectedId || isMetaName(state.selectedId)) {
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

    const sortByGroup = (a, b) =>
      state.groupOrder.indexOf(a.group) - state.groupOrder.indexOf(b.group) || a.id.localeCompare(b.id, "ko");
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
    return new Set(getFilteredPages().map((x) => x.page.id));
  }

  function drawGraph() {
    const rect = el.canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const { nodes, edges } = getVisibleSubgraph();
    const matchSet = computeMatchSet();

    const focusId = state.hoveredId || (state.graphMode === "global" ? state.selectedId : null);
    let focusNeighbors = null;
    if (focusId && state.nodeMap.has(focusId)) {
      focusNeighbors = new Set([focusId]);
      for (const e of edges) {
        if (e.a.id === focusId) focusNeighbors.add(e.b.id);
        else if (e.b.id === focusId) focusNeighbors.add(e.a.id);
      }
    }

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

    const labelCandidates = [];

    for (const n of nodes) {
      const p = getNodePos(n);
      const s = worldToScreen(p.x, p.y);
      if (s.x < -40 || s.x > w + 40 || s.y < -40 || s.y > h + 40) continue;

      const g = state.groups[n.group] || { color: "#688270", stroke: "#45594b" };
      const isSelected = n.id === state.selectedId;
      const isHovered = n.id === state.hoveredId;
      const isDimmed =
        (focusNeighbors && !focusNeighbors.has(n.id)) ||
        (matchSet && !matchSet.has(n.id) && !isSelected && !isHovered);

      const radius = n.r * (isSelected || isHovered ? 1.28 : 1);

      ctx.save();
      ctx.globalAlpha = isDimmed ? 0.18 : 1;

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

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, radius + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = "#101d14";
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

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

      const showLabel =
        isSelected ||
        isHovered ||
        n.diffStatus !== null ||
        state.graphMode === "local1" ||
        state.labelMode === "all" ||
        (state.labelMode === "cards" && n.isCard) ||
        (state.labelMode === "auto" && (
          n.isCard ||
          nodes.length <= 45 ||
          state.cam.scale > 460 ||
          (focusNeighbors && focusNeighbors.has(n.id) && focusNeighbors.size <= 22) ||
          (matchSet && matchSet.has(n.id) && matchSet.size <= 24)
        ));

      if (showLabel && !isDimmed) {
        labelCandidates.push({ node: n, sx: s.x, sy: s.y, radius, priority: isSelected || isHovered ? 3 : (n.diffStatus ? 2 : (n.isCard ? 1 : 0)) });
      }
    }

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
    const g = state.groups[node.group] || { label: node.group };
    const outCnt = page.links.length;
    const inCnt = (state.backlinks[node.id] || []).filter((id) => !isMetaName(id)).length;
    const diffText = node.diffStatus === "added" ? " · NEW" : node.diffStatus === "modified" ? " · MOD" : "";

    el.tooltip.innerHTML = `
      <div class="tt-title">${escapeHtml(page.title)}</div>
      <div class="tt-meta">${escapeHtml(g.label)}${diffText} · 연결 ${outCnt} / 백링크 ${inCnt}</div>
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
    if (!state.selectedId || state.isExternalWiki) return;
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
    el.btnOpenLocal.addEventListener("click", openLocalFolder);
    el.btnReloadLocal.addEventListener("click", reloadLocalFolder);
    el.btnResetBase.addEventListener("click", () => {
      state.localDirHandle = null;
      state.localBaseline = null;
      loadWikiData(BASE_DATA.pages, { isLocal: false });
      showToast("GitHub Pages 기본 위키로 돌아왔습니다.");
    });
    el.fallbackDirInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length) handleFallbackDirInput(e.target.files);
    });

    el.btnFilterChanged.addEventListener("click", () => {
      state.changedOnly = !state.changedOnly;
      el.btnFilterChanged.classList.toggle("active", state.changedOnly);
      renderPageList();
      drawGraph();
    });
    el.btnOpenLog.addEventListener("click", () => openPage("log", { keepMode: true }));

    el.btnHelp.addEventListener("click", () => { el.helpModal.hidden = false; });
    el.btnCloseHelp.addEventListener("click", () => { el.helpModal.hidden = true; });
    el.helpModal.addEventListener("click", (e) => {
      if (e.target === el.helpModal) el.helpModal.hidden = true;
    });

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

    // 동적 바로 보기 이벤트 위임
    el.quickGrid.addEventListener("click", (e) => {
      const btn = e.target.closest(".quick-chip");
      if (!btn) return;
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

    el.pageList.addEventListener("click", (e) => {
      const btn = e.target.closest(".page-item");
      if (!btn) return;
      openPage(btn.dataset.id);
    });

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

    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => setGraphMode(btn.dataset.graphMode, { fit: true }));
    });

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

    window.addEventListener("mouseup", () => {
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

    window.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement !== el.searchInput) {
        e.preventDefault();
        el.workspace.classList.remove("sidebar-collapsed");
        el.searchInput.focus();
      } else if (e.key === "Escape") {
        el.helpModal.hidden = true;
      }
    });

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
