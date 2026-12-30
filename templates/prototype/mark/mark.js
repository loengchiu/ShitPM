(function () {
  if (window.__PROTO_MARK_TONE_LOADED__) return;
  window.__PROTO_MARK_TONE_LOADED__ = true;

  var CAT_ORDER = ["口径", "权限", "流转", "校验", "结果"];
  var ANCHOR_LABELS = {
    field: "字段与列",
    input: "表单控件",
    action: "按钮操作",
    page: "页面规则",
  };
  var QUERY_BLOCK_ALIASES = new Set(["筛选条件", "查询条件", "筛选区", "查询区"]);
  var GAP = 8;
  var PORTAL_DIALOG_SELECTOR = [
    '[data-tone-portal-layer="true"] [role="dialog"]',
    '[data-tone-portal-layer="true"] [role="alertdialog"]',
  ].join(", ");
  var OVERLAY_CONTAINER_SELECTOR = [
    PORTAL_DIALOG_SELECTOR,
    "dialog[open]",
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[aria-modal="true"]',
  ].join(", ");
  var OVERLAY_ROOTS_SELECTOR = [
    OVERLAY_CONTAINER_SELECTOR,
    "[data-slot*=dialog]",
    "[data-slot*=sheet]",
    "[data-slot*=drawer]",
  ].join(", ");
  // 只有原生 <dialog>.showModal() 进入浏览器 Top Layer，标注根必须挂进弹窗才能显示在遮罩之上；
  // Tone Portal 弹窗与普通 [role="dialog"] / [aria-modal="true"] / [data-slot*=dialog] 弹窗
  // 可能带有 transform 位移样式，会把内部 position: fixed 困在弹窗里，标注根必须留在 body。
  var DIALOG_HOST_SELECTOR = "dialog[open]";
  function isNativeModalDialog(dialog) {
    if (!dialog || typeof dialog.matches !== "function") return false;
    try {
      return dialog.matches(":modal");
    } catch (_) {
      // 老浏览器不支持 :modal 时退回旧行为：只要 dialog[open] 就挂进弹窗
      return true;
    }
  }
  var CLIP_PARENT_SELECTOR = [
    "table",
    "[data-tone-virtual-grid]",
    "[data-tone-portal-layer]",
    ".tone-scrollbar",
    '[role="dialog"]',
    '[role="alertdialog"]',
  ].join(", ");

  function isDebugMode() {
    var host = location.hostname;
    if (host === "localhost" || host === "127.0.0.1") return true;
    try {
      return new URLSearchParams(location.search).get("mark") === "1";
    } catch (_) {
      return false;
    }
  }

  function stripHtmlCommentsKeepLines(raw) {
    return raw.replace(/<!--[\s\S]*?-->/g, function (match) {
      return match.replace(/[^\n]/g, "");
    });
  }

  function parseNotes(rawText) {
    var normalized = String(rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    var cleaned = stripHtmlCommentsKeepLines(normalized);
    var lines = cleaned.split("\n");

    var entries = [];
    var issues = [];
    var seenIds = new Set();
    var currentPage = "";
    var currentEntry = null;
    var currentCat = null;

    function getOrCreateCategory(entry, title) {
      for (var i = 0; i < entry.categories.length; i++) {
        if (entry.categories[i].title === title) return entry.categories[i];
      }
      var catObj = { title: title, items: [] };
      entry.categories.push(catObj);
      return catObj;
    }

    for (var i = 0; i < lines.length; i++) {
      var lineNo = i + 1;
      var line = lines[i].trim();
      if (!line) continue;

      if (line.indexOf("# ") === 0) {
        currentPage = line.slice(2).trim();
        currentEntry = null;
        currentCat = null;
        if (!currentPage) {
          issues.push("L" + lineNo + ": # 页面标题为空");
        }
        continue;
      }

      if (line.indexOf("## ") === 0) {
        currentCat = null;
        var rest = line.slice(3).trim();
        if (!currentPage) {
          issues.push("L" + lineNo + ": 「" + rest + "」缺少所属 # 页面标题");
          currentEntry = null;
          continue;
        }
        var m = rest.match(/^(\d+)\s+(.+?)\s+(field|input|action|page)(?:\s+(.+))?$/);
        if (!m) {
          issues.push("L" + lineNo + ": 标题格式异常「" + rest + "」，应为「编号 控件名 锚点 [区块或弹窗名]」");
          currentEntry = null;
          continue;
        }
        var idStr = m[1];
        if (Number(idStr) <= 0) {
          issues.push("L" + lineNo + ": 编号必须为正整数「" + idStr + "」");
        }
        if (seenIds.has(idStr)) {
          issues.push("L" + lineNo + ": 编号 " + idStr + " 重复");
        }
        seenIds.add(idStr);
        currentEntry = {
          uid: entries.length,
          id: idStr,
          label: m[2].trim(),
          anchor: m[3],
          block: (m[4] || "").trim(),
          page: currentPage,
          categories: [],
        };
        entries.push(currentEntry);
        continue;
      }

      if (line.indexOf("### ") === 0) {
        var catTitle = line.slice(4).trim();
        if (!currentEntry) {
          issues.push("L" + lineNo + ": 类别「" + catTitle + "」缺少所属 ## 控件标题");
          currentCat = null;
          continue;
        }
        if (CAT_ORDER.indexOf(catTitle) === -1) {
          issues.push("L" + lineNo + ": 未知类别「" + catTitle + "」，仅支持 口径/权限/流转/校验/结果");
          currentCat = null;
          continue;
        }
        currentCat = getOrCreateCategory(currentEntry, catTitle);
        continue;
      }

      if (line.indexOf("- ") === 0) {
        var itemText = line.slice(2).trim();
        if (!currentEntry || !currentCat) {
          issues.push("L" + lineNo + ": 悬空条目「" + itemText.slice(0, 32) + "」");
          continue;
        }
        if (itemText) {
          currentCat.items.push(itemText);
        }
        continue;
      }

      issues.push("L" + lineNo + ": 无法识别的内容「" + line.slice(0, 40) + "」");
    }

    entries.forEach(function (entry) {
      entry.categories = entry.categories
        .filter(function (c) {
          return c.items.length > 0;
        })
        .sort(function (a, b) {
          return CAT_ORDER.indexOf(a.title) - CAT_ORDER.indexOf(b.title);
        });
    });

    return { entries: entries, issues: issues };
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest("[data-page][hidden]")) return false;
    var style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isOverlayContainer(el) {
    return Boolean(el && el.matches && el.matches(OVERLAY_CONTAINER_SELECTOR));
  }

  function visibleBoundsFor(el) {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var visLeft = 0;
    var visTop = 0;
    var visRight = vw;
    var visBottom = vh;
    var hasScrollClip = false;
    var node = el.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      var st = window.getComputedStyle(node);
      if (st.display === "contents") {
        node = node.parentElement;
        continue;
      }
      var ovY = st.overflowY;
      var ovX = st.overflowX;
      var isClipSelector = Boolean(node.matches && node.matches(CLIP_PARENT_SELECTOR));
      var isScrollY = (ovY === "auto" || ovY === "scroll") && node.scrollHeight > node.clientHeight + 1;
      var isScrollX = (ovX === "auto" || ovX === "scroll") && node.scrollWidth > node.clientWidth + 1;
      if (isClipSelector || isScrollY || isScrollX) {
        var cRect = node.getBoundingClientRect();
        visLeft = Math.max(visLeft, cRect.left);
        visTop = Math.max(visTop, cRect.top);
        visRight = Math.min(visRight, cRect.right);
        visBottom = Math.min(visBottom, cRect.bottom);
        if (isScrollY || isScrollX) hasScrollClip = true;
      }
      node = node.parentElement;
    }
    return {
      left: visLeft,
      top: visTop,
      right: visRight,
      bottom: visBottom,
      hasScrollClip: hasScrollClip,
    };
  }

  function isRectBadgeable(el, rect) {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    if (rect.bottom <= 4 || rect.top >= vh - 4 || rect.right <= 4 || rect.left >= vw - 4) {
      return false;
    }
    var vis = visibleBoundsFor(el);
    if (
      vis.right <= vis.left + 2 ||
      vis.bottom <= vis.top + 2 ||
      rect.right <= vis.left + 2 ||
      rect.left >= vis.right - 2 ||
      rect.bottom <= vis.top + 2 ||
      rect.top >= vis.bottom - 2
    ) {
      return false;
    }
    // P2-5：锚点上沿已滚出局部滚动容器可见区顶部时隐藏角标，防止钉死在容器上沿或视口 top: 4px
    if (vis.hasScrollClip && rect.top < vis.top) {
      return false;
    }
    return true;
  }

  function overlayRoots() {
    var wraps = Array.prototype.slice.call(
      document.querySelectorAll(OVERLAY_ROOTS_SELECTOR)
    );
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    wraps = wraps.filter(function (wrap) {
      if (wrap.closest("#proto-mark-root")) return false;
      if (wrap.closest("[data-tone-inspector-root]")) return false;
      if (!isElementVisible(wrap)) return false;
      var drawer = wrap.closest(OVERLAY_CONTAINER_SELECTOR);
      if (drawer && window.getComputedStyle(drawer).display === "none") return false;
      var rect = wrap.getBoundingClientRect();
      return rect.right > 0 && rect.left < vw && rect.bottom > 0 && rect.top < vh;
    });
    // 只保留最内层浮层，避免父子容器重复命中同一条批注
    return wraps.filter(function (wrap) {
      return !wraps.some(function (other) {
        return other !== wrap && wrap.contains(other);
      });
    });
  }

  function cleanCardTitle(titleEl) {
    if (!titleEl) return "";
    return titleEl.textContent.trim();
  }

  function markScopeOf(el) {
    return el && el.getAttribute ? (el.getAttribute("data-mark-scope") || "").trim() : "";
  }

  function matchesContainerTitle(box, blockName) {
    if (!isElementVisible(box)) return false;
    return markScopeOf(box) === blockName;
  }
  function narrowScopes(scopes, blockName) {
    if (!blockName) return scopes;
    var matched = [];
    for (var i = 0; i < scopes.length; i++) {
      var scope = scopes[i];
      // data-spm-id 也可以直接作为区块名收窄范围
      var spmNodes = [];
      if (scope.matches && scope.matches("[data-spm-id]")) spmNodes.push(scope);
      Array.prototype.push.apply(
        spmNodes,
        Array.prototype.slice.call(scope.querySelectorAll("[data-spm-id]"))
      );
      for (var s = 0; s < spmNodes.length; s++) {
        if ((spmNodes[s].getAttribute("data-spm-id") || "").trim() === blockName) {
          if (matched.indexOf(spmNodes[s]) === -1) matched.push(spmNodes[s]);
        }
      }
      if (isOverlayContainer(scope)) {
        var scopeAria = (scope.getAttribute && scope.getAttribute("aria-label")) || "";
        var scopeText = (scope.textContent || "").slice(0, 400);
        if (scopeText.indexOf(blockName) !== -1 || scopeAria.indexOf(blockName) !== -1) {
          if (matched.indexOf(scope) === -1) matched.push(scope);
          continue;
        }
        if (matchesContainerTitle(scope, blockName)) {
          matched.push(scope);
          continue;
        }
      }
      var candidates = Array.prototype.slice.call(
        scope.querySelectorAll("[data-mark-scope]")
      );
      if (
        scope.matches &&
        scope.matches("[data-mark-scope]")
      ) {
        candidates.unshift(scope);
      }
      for (var j = 0; j < candidates.length; j++) {
        var box = candidates[j];
        if (matchesContainerTitle(box, blockName) && matched.indexOf(box) === -1) {
          matched.push(box);
        }
      }
    }
    return matched;
  }

  function parseEntryLabel(raw) {
    var text = String(raw || "").trim();
    var withSpm = /^(.*?)\s*@([A-Za-z0-9_.-]+)$/.exec(text);
    if (withSpm && withSpm[1].trim()) {
      return { display: withSpm[1].trim(), spmId: withSpm[2] };
    }
    if (/^[A-Za-z0-9_.-]+$/.test(text) && document.querySelector('[data-spm-id="' + text + '"]')) {
      return { display: text, spmId: text };
    }
    return { display: text, spmId: null };
  }

  function findByAttr(scopes, selector, attrName, attrValue, extraFilter) {
    for (var i = 0; i < scopes.length; i++) {
      var nodes = Array.prototype.slice.call(scopes[i].querySelectorAll(selector));
      if (scopes[i].matches && scopes[i].matches(selector)) nodes.unshift(scopes[i]);
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if ((el.getAttribute(attrName) || "").trim() !== attrValue) continue;
        if (extraFilter && !extraFilter(el)) continue;
        if (!isElementVisible(el)) continue;
        return el;
      }
    }
    return null;
  }

  function findByName(scopes, label, selector) {
    var needle = String(label || "").trim();
    if (!needle) return null;
    for (var i = 0; i < scopes.length; i++) {
      var nodes = Array.prototype.slice.call(scopes[i].querySelectorAll(selector));
      if (scopes[i].matches && scopes[i].matches(selector)) nodes.unshift(scopes[i]);
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (!isElementVisible(el)) continue;
        var aria = (el.getAttribute("aria-label") || "").trim();
        var text = (el.textContent || "").trim();
        if (aria === needle || text === needle) return el;
        if (aria && needle.indexOf(aria) === 0) return el;
        if (aria.indexOf(needle + "：") === 0 || text.indexOf(needle + "：") === 0) return el;
        if (aria.indexOf(needle) === 0) return el;
      }
    }
    return null;
  }

  function findControlElement(entry, scopes) {
    var targetScopes = narrowScopes(scopes, entry.block);
    if (!targetScopes.length) return null;

    var parsedLabel = parseEntryLabel(entry.label);
    var label = parsedLabel.display;

    // data-spm-id 优先直绑：精准定位到业务挂点
    if (parsedLabel.spmId) {
      var spmMatch = findByAttr(
        targetScopes,
        "[data-spm-id]",
        "data-spm-id",
        parsedLabel.spmId
      );
      if (spmMatch) return spmMatch;
    }
    if (entry.anchor === "field") {
      return (
        findByAttr(targetScopes, "th [data-field]", "data-field", label) ||
        findByAttr(targetScopes, "dt [data-field], dd [data-field]", "data-field", label) ||
        findByAttr(targetScopes, "td [data-field]", "data-field", label) ||
        findByAttr(
          targetScopes,
          "[data-field]",
          "data-field",
          label,
          function (el) {
            return (
              !el.closest("td") &&
              !el.matches("input, select, textarea, [data-field-kind='input']")
            );
          }
        ) ||
        findByName(targetScopes, label, "dt,th,td,label,[data-field]")
      );
    }
    if (entry.anchor === "input") {
      return (
        findByAttr(
          targetScopes,
          "input[data-field], select[data-field], textarea[data-field], [data-field-kind='input'][data-field], label [data-field], .proto-field-control[data-field]",
          "data-field",
          label,
          function (el) {
            return !el.closest("th, td");
          }
        ) ||
        findByAttr(
          targetScopes,
          "[data-field]",
          "data-field",
          label,
          function (el) {
            return (
              !el.closest("th, td") &&
              !el.matches("input, select, textarea, [data-field-kind='input']")
            );
          }
        ) ||
        findByName(targetScopes, label, "input,select,textarea,[role=combobox],button")
      );
    }
    if (entry.anchor === "action") {
      var actionEl = findByAttr(
        targetScopes,
        '[data-operation]:not([data-ignore-anchor="true"])',
        "data-operation",
        label
      );
      if (actionEl) return actionEl;
      return findByName(targetScopes, label, "button,[role=button],a,input,select,textarea");
    }
    return findByName(
      targetScopes,
      label,
      "dt,th,td,label,[data-field],button,[role=button],[role=combobox],a"
    );
  }

  function enclosingDialog(el) {
    if (!el || !el.closest) return null;
    var dialog =
      el.closest(OVERLAY_CONTAINER_SELECTOR) || el.closest('[data-tone-portal-layer="true"]');
    if (!dialog || dialog.closest("#proto-mark-root")) return null;
    return isElementVisible(dialog) ? dialog : null;
  }

  function placePopupCoords(rect, pw, ph, indexOpen, dialogRect) {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    if (!rect) {
      var reserveLeft = indexOpen && vw >= 820 ? 344 : 16;
      var reserveBottom = indexOpen ? 16 : 54;
      var fallbackLeft = Math.max(GAP, Math.min(reserveLeft, vw - pw - GAP));
      var fallbackTop = Math.max(GAP, vh - ph - reserveBottom);
      return { top: fallbackTop, left: fallbackLeft };
    }
    var left = rect.right - pw;
    if (left < GAP) left = Math.min(rect.left, vw - pw - GAP);
    left = Math.max(GAP, Math.min(left, vw - pw - GAP));

    // 规则卡片与打开的弹窗底边至少留 8px 呼吸间距，避免贴住弹窗边框。
    var top = rect.bottom + GAP;
    if (dialogRect && dialogRect.bottom + GAP > top) top = dialogRect.bottom + GAP;
    if (top + ph > vh - GAP) {
      var aboveTop = rect.top - GAP - ph;
      if (dialogRect && dialogRect.top - GAP - ph < aboveTop) {
        aboveTop = dialogRect.top - GAP - ph;
      }
      if (aboveTop >= GAP) {
        top = aboveTop;
      } else {
        top = Math.max(GAP, vh - ph - GAP);
      }
    }
    return { top: top, left: left };
  }

  function createEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  async function init() {
    var resp;
    try {
      resp = await fetch("./mark/notes.md", { cache: "no-store" });
    } catch (_) {
      return;
    }
    async function dismissBody(r) {
      try {
        if (r && r.body && typeof r.body.cancel === "function") {
          await r.body.cancel();
        }
      } catch (_) {}
    }
    if (!resp || !resp.ok || resp.status === 204) {
      await dismissBody(resp);
      return;
    }
    var contentType = (resp.headers.get("content-type") || "").toLowerCase();
    if (contentType.indexOf("text/html") !== -1) {
      await dismissBody(resp);
      return;
    }

    var text;
    try {
      text = await resp.text();
    } catch (_) {
      return;
    }
    var trimmedLower = text.trimStart().toLowerCase();
    if (trimmedLower.indexOf("<!doctype") === 0 || trimmedLower.indexOf("<html") === 0) {
      return;
    }

    var parsed = parseNotes(text);
    var hasAnnotatedEntries = parsed.entries.some(function (entry) {
      return entry.categories.some(function (category) {
        return category.items.length > 0;
      });
    });
    if (!hasAnnotatedEntries) {
      return;
    }

    var debug = isDebugMode();
    var markRoot = createEl("div");
    markRoot.id = "proto-mark-root";
    markRoot.setAttribute("data-tone-inspector-root", "true");
    // 与 Tone 的 Portal 作用域同标记，避免 ToneDrawer 等弹层把 body 下兄弟节点设为 inert 时锁住批注层
    markRoot.setAttribute("data-tone-portal-scope", "true");

    var outlineEl = createEl("div", "pm-outline");
    outlineEl.style.display = "none";
    var badgesLayer = createEl("div", "pm-badges-layer");
    var popupHost = createEl("div", "pm-popup-host");
    var indexHost = createEl("div", "pm-index");
    markRoot.appendChild(outlineEl);
    markRoot.appendChild(badgesLayer);
    markRoot.appendChild(popupHost);
    markRoot.appendChild(indexHost);
    document.body.appendChild(markRoot);

    // 批注层是独立 Portal 作用域，点击其中的控件不属于点击弹层外部；
    // 在 window 捕获阶段拦下 pointerdown 系事件，避免 Base UI（如 ToneDrawer）的
    // document 捕获阶段 outsidePress 监听把批注控件点击判成外部点击而关闭弹层。
    function stopMarkEvent(ev) {
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    }
    function isInsideMarkRoot(ev) {
      var target = ev.target;
      return Boolean(target && target.closest && target.closest("#proto-mark-root"));
    }
    ["pointerdown", "mousedown", "touchstart"].forEach(function (type) {
      window.addEventListener(
        type,
        function (ev) {
          if (isInsideMarkRoot(ev)) stopMarkEvent(ev);
        },
        true
      );
    });
    // click 不能整层拦死（批注自身按钮还要响应），由各控件在捕获阶段处理后阻止继续冒泡
    markRoot.addEventListener(
      "click",
      function (ev) {
        var target = ev.target;
        if (!target || !target.closest || target.closest("button")) return;
        stopMarkEvent(ev);
      },
      true
    );

    function ensureMarkHost() {
      var dialogs = Array.prototype.slice
        .call(document.querySelectorAll(DIALOG_HOST_SELECTOR))
        .filter(function (dialog) {
          return (
            isNativeModalDialog(dialog) &&
            isElementVisible(dialog) &&
            !dialog.closest("#proto-mark-root")
          );
        });
      var host = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
      if (markRoot.parentElement !== host) host.appendChild(markRoot);
    }

    var state = {
      pageName: "",
      pageEntries: [],
      matches: new Map(),
      openUid: null,
      activeTab: 0,
      indexOpen: false,
      badgesHidden: false,
      lastPopupSig: "",
      lastIndexSig: "",
      warnedMissingSig: "",
      warnedMissingRoot: false,
      rafId: 0,
      isRendering: false,
      hidden: false,
    };

    function getEntryByUid(uid) {
      for (var i = 0; i < parsed.entries.length; i++) {
        if (parsed.entries[i].uid === uid) return parsed.entries[i];
      }
      return null;
    }

    function openEntry(entry, tabIdx) {
      state.openUid = entry.uid;
      state.activeTab = tabIdx || 0;
      var matchedEl = state.matches.get(entry.uid) || null;
      if (matchedEl && typeof matchedEl.scrollIntoView === "function") {
        var r = matchedEl.getBoundingClientRect();
        if (r.top < 56 || r.bottom > window.innerHeight - 16 || r.left < 0 || r.right > window.innerWidth) {
          matchedEl.scrollIntoView({ block: "center", inline: "nearest" });
        }
      }
      renderAll();
    }

    function findFixedOrStickyAncestor(el) {
      var node = el;
      while (node && node !== document.body && node !== document.documentElement) {
        var pos = window.getComputedStyle(node).position;
        if (pos === "fixed" || pos === "sticky") return node;
        node = node.parentElement;
      }
      return null;
    }

    function updateIndexAvoidance() {
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      if (vw >= 768) {
        indexHost.classList.remove("pm-index-lifted");
        indexHost.style.bottom = "";
        return;
      }
      var candidates = document.querySelectorAll(
        'nav[data-tone-glass-host], nav, [role="tablist"], [class*="bottom-bar"], [class*="tabbar"], [data-slot*="bottom"]'
      );
      var minTop = vh;
      var found = false;
      for (var i = 0; i < candidates.length; i++) {
        var cand = candidates[i];
        if (cand.closest("#proto-mark-root") || cand.closest("[data-tone-inspector-root]")) continue;
        if (!isElementVisible(cand)) continue;
        var stickyEl = findFixedOrStickyAncestor(cand);
        if (!stickyEl) continue;
        var r = cand.getBoundingClientRect();
        // 同时约束视口上下界与贴底容差：兼容带 pb-safe 的 ToneBottomTabBar(fixed)（下沿约 vh-10），
        // 并排除位于屏外（top >= vh）的默认 sticky 导航。
        if (
          r.width >= vw * 0.4 &&
          r.height >= 36 &&
          r.height <= 120 &&
          r.top < vh &&
          r.top >= vh - 160 &&
          r.bottom >= vh - 48 &&
          r.bottom <= vh + 8
        ) {
          var effTop = r.top;
          if (stickyEl !== cand) {
            var wr = stickyEl.getBoundingClientRect();
            if (
              wr.height >= 36 &&
              wr.height <= 160 &&
              wr.top < vh &&
              wr.top >= vh - 160 &&
              wr.bottom >= vh - 48 &&
              wr.bottom <= vh + 8
            ) {
              effTop = Math.min(effTop, wr.top);
            }
          }
          if (effTop < minTop) minTop = effTop;
          found = true;
        }
      }
      if (!found) {
        indexHost.classList.remove("pm-index-lifted");
        indexHost.style.bottom = "";
        return;
      }
      var barOccupy = Math.ceil(vh - minTop);
      indexHost.classList.add("pm-index-lifted");
      if (barOccupy > 56) {
        indexHost.style.bottom = 16 + barOccupy + "px";
      } else {
        indexHost.style.bottom = "";
      }
    }

    function updateOverlayPositions() {
      updateIndexAvoidance();
      var activeEntry = state.openUid !== null ? getEntryByUid(state.openUid) : null;
      var matchedEl = activeEntry ? state.matches.get(activeEntry.uid) || null : null;
      var rect = matchedEl && isElementVisible(matchedEl) ? matchedEl.getBoundingClientRect() : null;

      if (activeEntry && rect) {
        outlineEl.style.display = "block";
        outlineEl.style.top = rect.top - 2 + "px";
        outlineEl.style.left = rect.left - 2 + "px";
        outlineEl.style.width = rect.width + 4 + "px";
        outlineEl.style.height = rect.height + 4 + "px";
      } else {
        outlineEl.style.display = "none";
      }

      var popupEl = popupHost.firstElementChild;
      if (popupEl && activeEntry) {
        var pw = popupEl.offsetWidth || Math.min(420, window.innerWidth - 16);
        var ph = popupEl.offsetHeight || Math.min(window.innerHeight * 0.7, 560);
        var dialogEl = matchedEl ? enclosingDialog(matchedEl) : null;
        var coords = placePopupCoords(
          rect,
          pw,
          ph,
          state.indexOpen,
          dialogEl ? dialogEl.getBoundingClientRect() : null
        );
        popupEl.style.top = coords.top + "px";
        popupEl.style.left = coords.left + "px";
      }
    }

    function renderBadges() {
      badgesLayer.textContent = "";
      if (state.badgesHidden) return;
      var controlEntries = state.pageEntries.filter(function (e) {
        return e.anchor !== "page";
      });
      var vw = window.innerWidth;
      var frag = document.createDocumentFragment();
      controlEntries.forEach(function (entry) {
        var el = state.matches.get(entry.uid);
        if (!el || !isElementVisible(el)) return;
        var rect = el.getBoundingClientRect();
        if (!isRectBadgeable(el, rect)) return;

        var btn = createEl(
          "button",
          "pm-badge" + (state.openUid === entry.uid ? " pm-badge-active" : ""),
          entry.id
        );
        btn.type = "button";
        btn.style.top = Math.max(4, rect.top - 8) + "px";
        btn.style.left = Math.max(4, Math.min(vw - 26, rect.right - 8)) + "px";
        btn.title = entry.id + " " + entry.label + (entry.block ? "（" + entry.block + "）" : "");
        btn.setAttribute("aria-label", "第 " + entry.id + " 条标注：" + entry.label);
        btn.addEventListener(
          "click",
          function (ev) {
            stopMarkEvent(ev);
            if (state.openUid === entry.uid) {
              state.openUid = null;
              renderAll();
            } else {
              openEntry(entry, 0);
            }
          },
          true
        );
        frag.appendChild(btn);
      });
      badgesLayer.appendChild(frag);
    }

    function renderPopup() {
      var activeEntry = state.openUid !== null ? getEntryByUid(state.openUid) : null;
      if (!activeEntry) {
        if (state.lastPopupSig !== "") {
          popupHost.textContent = "";
          state.lastPopupSig = "";
        }
        return;
      }

      var matchedEl = state.matches.get(activeEntry.uid) || null;
      var isRendered = Boolean(matchedEl && isElementVisible(matchedEl));
      var cats = activeEntry.categories || [];
      if (state.activeTab >= cats.length) state.activeTab = 0;
      var sig = [activeEntry.uid, state.activeTab, isRendered ? 1 : 0].join(":");

      if (sig === state.lastPopupSig && popupHost.firstElementChild) {
        return;
      }
      state.lastPopupSig = sig;
      popupHost.textContent = "";

      var popup = createEl("div", "pm-popup");
      popup.setAttribute("role", "dialog");
      popup.setAttribute("aria-label", activeEntry.label + " 的说明");

      var head = createEl("div", "pm-popup-head");
      head.appendChild(createEl("span", "pm-popup-id", activeEntry.id));
      head.appendChild(createEl("span", "pm-popup-title", activeEntry.label));
      if (activeEntry.block) {
        var blockTag = createEl("span", "pm-popup-block", activeEntry.block);
        blockTag.title = activeEntry.block;
        head.appendChild(blockTag);
      }
      head.appendChild(
        createEl("span", "pm-popup-anchor", ANCHOR_LABELS[activeEntry.anchor] || activeEntry.anchor)
      );
      if (!isRendered && activeEntry.anchor !== "page") {
        head.appendChild(createEl("span", "pm-popup-unrendered", "当前态未渲染"));
      }
      var closeBtn = createEl("button", "pm-popup-close", "×");
      closeBtn.type = "button";
      closeBtn.setAttribute("aria-label", "关闭");
      closeBtn.addEventListener(
        "click",
        function (ev) {
          stopMarkEvent(ev);
          state.openUid = null;
          renderAll();
        },
        true
      );
      head.appendChild(closeBtn);
      popup.appendChild(head);

      if (cats.length > 1) {
        var tabs = createEl("div", "pm-tabs");
        tabs.setAttribute("role", "tablist");
        cats.forEach(function (cat, idx) {
          var tab = createEl(
            "button",
            "pm-tab" + (idx === state.activeTab ? " pm-tab-active" : ""),
            cat.title
          );
          tab.type = "button";
          tab.setAttribute("role", "tab");
          tab.setAttribute("aria-selected", idx === state.activeTab ? "true" : "false");
          tab.addEventListener(
            "click",
            function (ev) {
              stopMarkEvent(ev);
              state.activeTab = idx;
              renderPopup();
              updateOverlayPositions();
            },
            true
          );
          tabs.appendChild(tab);
        });
        popup.appendChild(tabs);
      }

      var body = createEl("div", "pm-popup-body");
      var currentCat = cats[state.activeTab] || cats[0] || null;
      if (currentCat && currentCat.items.length > 0) {
        var ul = createEl("ul", "pm-section-list");
        currentCat.items.forEach(function (item) {
          ul.appendChild(createEl("li", "", item));
        });
        body.appendChild(ul);
      } else {
        body.appendChild(createEl("div", "pm-index-empty", "暂无条目内容"));
      }
      popup.appendChild(body);
      popupHost.appendChild(popup);
    }

    function renderIndex() {
      var pageEntries = state.pageEntries;
      var count = pageEntries.length;
      var dialogCount = pageEntries.filter(function (entry) {
        if (entry.anchor === "page") return false;
        var el = state.matches.get(entry.uid);
        return Boolean(el && enclosingDialog(el));
      }).length;
      var renderedMask = pageEntries
        .map(function (e) {
          return e.uid + ":" + (state.matches.get(e.uid) ? 1 : 0);
        })
        .join(",");
      var sig = [
        state.pageName,
        state.indexOpen ? 1 : 0,
        state.badgesHidden ? 1 : 0,
        state.openUid === null ? "" : state.openUid,
        parsed.issues.length,
        renderedMask,
        dialogCount,
      ].join("|");

      if (sig === state.lastIndexSig && indexHost.firstElementChild) {
        return;
      }

      var prevPanel = indexHost.querySelector(".pm-index-panel");
      var prevScrollTop = prevPanel ? prevPanel.scrollTop : 0;

      state.lastIndexSig = sig;
      indexHost.textContent = "";

      if (state.indexOpen) {
        var panel = createEl("div", "pm-index-panel");
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-label", "本页备注");
        var head = createEl("div", "pm-index-head");
        head.appendChild(
          createEl(
            "span",
            "pm-index-head-title",
            dialogCount > 0
              ? "本页 " + count + " 条备注 · 弹窗 " + dialogCount + " 条"
              : "本页 " + count + " 条备注"
          )
        );

        var badgesToggle = createEl(
          "button",
          "pm-badges-toggle",
          state.badgesHidden ? "展示标签" : "隐藏标签"
        );
        badgesToggle.type = "button";
        badgesToggle.addEventListener(
          "click",
          function (ev) {
            stopMarkEvent(ev);
            state.badgesHidden = !state.badgesHidden;
            if (state.badgesHidden) state.openUid = null;
            renderAll();
          },
          true
        );
        head.appendChild(badgesToggle);
        panel.appendChild(head);

        if (parsed.issues.length > 0) {
          var issueBox = createEl("div", "pm-issue");
          issueBox.appendChild(
            document.createTextNode("notes.md 有 " + parsed.issues.length + " 处没读懂：")
          );
          parsed.issues.forEach(function (issue) {
            issueBox.appendChild(createEl("div", "", issue));
          });
          panel.appendChild(issueBox);
        }

        var pageRules = pageEntries.filter(function (e) {
          return e.anchor === "page";
        });
        var controls = pageEntries.filter(function (e) {
          return e.anchor !== "page";
        });

        pageRules.forEach(function (note) {
          var sec = createEl("div", "pm-index-section");
          sec.appendChild(createEl("div", "pm-index-group-title", note.id + " · " + note.label));
          (note.categories || []).forEach(function (cat) {
            var noteBlock = createEl("div", "pm-index-note");
            noteBlock.appendChild(createEl("div", "pm-index-note-title", cat.title));
            var ul = createEl("ul", "pm-section-list");
            cat.items.forEach(function (item) {
              ul.appendChild(createEl("li", "", item));
            });
            noteBlock.appendChild(ul);
            sec.appendChild(noteBlock);
          });
          panel.appendChild(sec);
        });

        if (controls.length > 0) {
          var ctrlSec = createEl("div", "pm-index-section");
          controls.forEach(function (entry) {
            var isRendered = Boolean(state.matches.get(entry.uid));
            var itemBtn = createEl(
              "button",
              "pm-index-item" +
                (state.openUid === entry.uid ? " pm-index-item-active" : "") +
                (!isRendered ? " pm-index-item-unrendered" : "")
            );
            itemBtn.type = "button";
            itemBtn.appendChild(createEl("span", "pm-index-num", entry.id));
            var lbl = createEl("span", "pm-index-label", entry.label);
            lbl.title = entry.label + (entry.block ? "（" + entry.block + "）" : "");
            itemBtn.appendChild(lbl);
            if (entry.block) {
              var btag = createEl("span", "pm-index-tag", entry.block);
              btag.title = entry.block;
              itemBtn.appendChild(btag);
            }
            if (!isRendered) {
              itemBtn.appendChild(createEl("span", "pm-index-state", "未渲染"));
            }
            itemBtn.addEventListener(
              "click",
              function (ev) {
                stopMarkEvent(ev);
                openEntry(entry, 0);
              },
              true
            );
            ctrlSec.appendChild(itemBtn);
          });
          panel.appendChild(ctrlSec);
        } else if (pageRules.length === 0 && parsed.issues.length === 0) {
          panel.appendChild(createEl("div", "pm-index-empty", "当前页面暂无备注条目"));
        }

        indexHost.appendChild(panel);
        if (prevScrollTop > 0) {
          panel.scrollTop = prevScrollTop;
        }
      }

      var toggleBtn = createEl("button", "pm-index-btn");
      toggleBtn.type = "button";
      if (parsed.issues.length > 0) {
        toggleBtn.appendChild(createEl("span", "pm-index-issue-dot"));
      }
      toggleBtn.appendChild(createEl("span", "pm-index-btn-label", "需求批注"));
      toggleBtn.appendChild(
        document.createTextNode(
          dialogCount > 0
            ? " · 弹窗 " + dialogCount + " 条 · 本页共 " + count + " 条备注"
            : " · 本页 " + count + " 条备注"
        )
      );
      toggleBtn.addEventListener(
        "click",
        function (ev) {
          stopMarkEvent(ev);
          state.indexOpen = !state.indexOpen;
          renderAll();
        },
        true
      );
      indexHost.appendChild(toggleBtn);
    }

    function collectMatches() {
      var pageEl =
        document.querySelector("#app [data-page]:not([hidden]):not([data-result])") ||
        document.querySelector("[data-page]:not([hidden]):not([data-result])");
      if (!pageEl) {
        state.pageName = "";
        state.pageEntries = [];
        state.matches = new Map();
        if (debug && !state.warnedMissingRoot) {
          state.warnedMissingRoot = true;
          console.warn("[Prototype Mark] 页面缺少 [data-page] 属性，已跳过角标挂载。");
        }
        return;
      }

      state.warnedMissingRoot = false;
      var pageName = (pageEl.getAttribute("data-page") || "").trim();
      if (state.pageName !== pageName) {
        state.pageName = pageName;
        state.openUid = null;
        state.activeTab = 0;
        state.indexOpen = false;
        state.warnedMissingSig = "";
      }

      var pageEntries = parsed.entries.filter(function (e) {
        return e.page === pageName;
      });
      state.pageEntries = pageEntries;

      var overs = overlayRoots();
      var scopes = overs.length > 0 ? overs : [pageEl];
      var matches = new Map();
      var unmatched = [];

      pageEntries.forEach(function (entry) {
        if (entry.anchor === "page") return;
        var el = findControlElement(entry, scopes);
        if (el) {
          matches.set(entry.uid, el);
        } else {
          unmatched.push(entry);
        }
      });

      state.matches = matches;

      // 弹层关闭后自动清理：正在查看的条目失去可见挂点则关闭气泡，避免残留遮挡
      if (state.openUid !== null) {
        var openEntry = getEntryByUid(state.openUid);
        var openEl = state.matches.get(state.openUid);
        if (openEntry && openEntry.anchor !== "page" && (!openEl || !isElementVisible(openEl))) {
          state.openUid = null;
          state.activeTab = 0;
          state.lastPopupSig = "";
        }
      }

      if (debug && unmatched.length > 0 && overs.length === 0) {
        var missingSig =
          pageName +
          "|" +
          unmatched
            .map(function (e) {
              return e.id;
            })
            .join(",");
        if (missingSig !== state.warnedMissingSig) {
          state.warnedMissingSig = missingSig;
          var summary = unmatched
            .map(function (e) {
              return (
                "(" +
                e.id +
                ", " +
                e.label +
                ", " +
                e.anchor +
                (e.block ? ", " + e.block : "") +
                ")"
              );
            })
            .join("、");
          console.warn("[Prototype Mark][" + pageName + "] 以下条目当前未命中可见 DOM：" + summary);
        }
      }
    }

    function renderAll() {
      if (state.isRendering) return;
      state.isRendering = true;
      try {
        ensureMarkHost();
        collectMatches();
        if (!state.pageName) {
          badgesLayer.textContent = "";
          popupHost.textContent = "";
          indexHost.textContent = "";
          outlineEl.style.display = "none";
          state.lastPopupSig = "";
          state.lastIndexSig = "";
          return;
        }
        renderBadges();
        renderPopup();
        renderIndex();
        updateOverlayPositions();
      } catch (error) {
        state.lastError = String((error && error.stack) || error);
      } finally {
        state.isRendering = false;
      }
    }

    function scheduleRender() {
      if (state.rafId) return;
      state.rafId = requestAnimationFrame(function () {
        state.rafId = 0;
        renderAll();
      });
    }

    function scheduleReposition() {
      if (state.rafId) return;
      state.rafId = requestAnimationFrame(function () {
        state.rafId = 0;
        renderBadges();
        updateOverlayPositions();
      });
    }

    var observer = new MutationObserver(function (mutations) {
      if (state.isRendering) return;
      var externalChange = mutations.some(function (m) {
        return m.target !== markRoot && !markRoot.contains(m.target);
      });
      if (externalChange) {
        scheduleRender();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "style",
        "class",
        "data-page",
        "open",
        "hidden",
        "data-mark-scope",
        "data-spm-state",
      ],
    });

    window.addEventListener("resize", scheduleReposition);
    window.addEventListener("scroll", scheduleReposition, true);
    window.addEventListener("hashchange", function () {
      state.openUid = null;
      state.activeTab = 0;
      scheduleRender();
    });
    window.addEventListener(
      "keydown",
      function (ev) {
        if (ev.key !== "Escape") return;
        if (state.openUid !== null) {
          ev.stopPropagation();
          if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
          ev.preventDefault();
          state.openUid = null;
          renderAll();
        } else if (state.indexOpen) {
          ev.stopPropagation();
          if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
          ev.preventDefault();
          state.indexOpen = false;
          renderAll();
        }
      },
      true
    );
    document.addEventListener("pointerdown", function (ev) {
      if (state.openUid === null) return;
      var target = ev.target;
      if (target && target.closest && target.closest(".pm-popup, .pm-badge, .pm-index")) {
        return;
      }
      state.openUid = null;
      renderAll();
    });

    renderAll();

    function setHidden(hidden) {
      state.hidden = Boolean(hidden);
      markRoot.style.display = state.hidden ? "none" : "";
      if (state.hidden) {
        state.openUid = null;
        state.activeTab = 0;
        state.indexOpen = false;
        state.lastPopupSig = "";
        state.lastIndexSig = "";
      }
      renderAll();
    }

    window.MarkTone = {
      root: markRoot,
      setHidden: setHidden,
      isHidden: function () {
        return state.hidden;
      },
      render: renderAll,
      getOpenUid: function () {
        return state.openUid;
      },
      getEntryCount: function () {
        return parsed.entries.length;
      },
      getDebug: function () {
        var matchEls = Array.from(state.matches.values());
        return {
          pageName: state.pageName,
          pageEntries: state.pageEntries.length,
          matches: state.matches.size,
          matchVisible: matchEls.filter(isElementVisible).length,
          matchBadgeable: matchEls.filter(function (el) {
            return isRectBadgeable(el, el.getBoundingClientRect());
          }).length,
          badgeChildren: badgesLayer.childElementCount,
          entries: state.pageEntries.map(function (entry) {
            return {
              id: entry.id,
              label: entry.label,
              anchor: entry.anchor,
              block: entry.block,
              matched: state.matches.has(entry.uid),
            };
          }),
          badgesHidden: state.badgesHidden,
          hidden: state.hidden,
          lastError: state.lastError || null,
        };
      },
    };
    window.dispatchEvent(new CustomEvent("mark-tone-ready"));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
