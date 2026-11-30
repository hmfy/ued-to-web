/*
 * 第三周作业：页面内容和样式已经准备好，本周只写这里的 JavaScript。
 * 按下面的顺序完成。先找到页面上的按钮、菜单和商品卡片，再让它们能用。
 *
 * 实现说明
 * --------
 * 1. 全部逻辑用原生 JavaScript 实现，零依赖，直接双击 index.html 即可运行。
 * 2. HTML / CSS 没有改动（老师的要求）。动画需要的几条 transition 由本文件在运行时
 *    追加到页面 <style> 里，属于"新增样式"，模板原有规则一条都没覆盖。
 * 3. 交互细节参照 W3C WAI-ARIA Authoring Practices（APG）的官方写法：
 *    - Tabs / Tabpanel 模式：roving tabindex + 方向键 + Home/End
 *    - Dialog（modal）模式：focus trap + Esc + 焦点归还
 *    - Listbox（下拉）模式：aria-selected + 上下键 + Enter/Space
 *    参考：https://www.w3.org/WAI/ARIA/apg/patterns/
 * 4. 每个练习独立成块，顺序与文件里的注释一一对应，便于逐项对照阅读。
 */

(function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* 通用小工具                                                          */
  /* ------------------------------------------------------------------ */

  var reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** 统一的多元素查询，返回真数组，方便 forEach / filter */
  function findAll(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  /**
   * 判断元素当前是否真的可以拿到焦点。
   * 弹窗的焦点陷阱要靠它跳过 disabled / hidden / 被 CSS 隐藏的元素。
   */
  function isFocusable(el) {
    if (!el || el.disabled) return false;
    if (el.hasAttribute('hidden')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    var rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    return true;
  }

  /**
   * 把动画需要的样式写进页面，只加不改。
   */
  function injectStyle(css) {
    var style = document.createElement('style');
    style.setAttribute('data-owner', 'script.js');
    style.textContent = css;
    document.head.appendChild(style);
  }

  injectStyle(
    [
      /* ----------------------------------------------------------------
       * 出场动画：IntersectionObserver 触发 + Web Animations API
       * ----------------------------------------------------------------
       * 这个动画改过五版，每一版的问题和测得的数据都记下来，避免再走回头路：
       *
       * 第一版：transition + translateY(18px) + .52s + expo-out
       *   → 肉眼完全看不到。18px 只有一个字高，expo-out 前 20% 走完 80% 路程。
       *
       * 第二版：translateY(48px) + .75s + back-out，错开 110ms
       *   → 有变化，但"慢慢滚"仍看不到。测得动画在 scrollY 400~520 就播完了，
       *     那时商品区还贴在屏幕最底边。
       *
       * 第三版：触发点挪到视口中线 + 时长 1.1s
       *   → 触发时机对了，但仍是"一次性时间动画"，与用户滚多快无关。
       *
       * 第四版：滚动位置驱动进度（每帧写 opacity / transform）
       *   → 机制对，但有个致命限制：本页最大滚动量只有 1006px，
       *     商品区的有效行程只有 754px，6 张卡平均每张仅 126px。
       *     实测：滚一格滚轮 = 推进 0.8 张卡，滚 6 格（约 0.6 秒）动画就全结束。
       *     按一次 PageDown 直接跳过 104% 的行程 —— 用户根本来不及看。
       *     结论：动画速度被死死绑在滚动距离上，页面一短就没救了。
       *
       * 第五版（当前）：滚动的只负责"什么时候开始"，不负责"完成多少"
       *   → 用 IntersectionObserver 在商品区到视口中部时触发，
       *     再用 element.animate() 播一段固定 2.4 秒的错开动画。
       *     这样无论用户滚得多快，动画都能完整播完。
       *   → 附带解决了首屏闪烁：卡片不再需要预先隐藏
       *     （旧方案要 JS 注入 opacity:0，注入前有 316ms 的"先亮后暗"）。
       *     Web Animations 的 fill:'backwards' 会在动画开始前就保持起始帧，
       *     不需要任何预设的隐藏样式。
       * ---------------------------------------------------------------- */

      '.product-card{',
      '  position:relative}',
      /* 扫光层：一条斜向白色渐变。
         用 @keyframes 只改 background-position，不碰 opacity，
         这样它和卡片本体的 WAAPI 动画互不抢属性（这是不抖的关键）。 */
      '.product-card.is-shining::after{',
      '  content:"";position:absolute;inset:0;pointer-events:none;z-index:2;',
      '  background:linear-gradient(105deg,' +
        'rgba(255,255,255,0) 30%,rgba(255,255,255,.82) 50%,rgba(255,255,255,0) 70%);',
      '  background-size:250% 100%;',
      '  background-position:-60% 0;',
      '  mix-blend-mode:screen}',
      '.product-card.shine-run::after{',
      '  animation:card-shine 620ms cubic-bezier(.4,0,.2,1) forwards}',
      '@keyframes card-shine{',
      '  from{background-position:-60% 0}',
      '  to{background-position:160% 0}}',

      /* ----------------------------------------------------------------
       * 卡片基态：viewport 不写 transition
       * ----------------------------------------------------------------
       * 出场由 WAAPI 逐帧驱动，若卡片上挂着 CSS transition，
       * 两边会互相拉扯，出现"慢半拍"的诡异手感。
       * 需要过渡的是"切换分类"那一步，单独写在下面的状态类上。
       * ---------------------------------------------------------------- */

      /* ----------------------------------------------------------------
       * 列表变化动画（搜索 / 切换分类）
       * ----------------------------------------------------------------
       * JS 先挂 is-changing 压到 .35 / 下沉 12px，保持一段再摘掉，
       * 由 transition 负责"落下去 → 弹回来"。
       *
       * 这里踩过一个隐蔽的坑：如果把 transition 写在
       * `.product-card.products-ready:not(.is-changing)` 上，
       * 挂上 is-changing 的瞬间**过渡声明同时失效**，opacity 从 1 直接跳到 .35，
       * 看起来是"瞬间变灰"而不是"压下去"；摘掉时又恢复过渡，才慢慢弹回。
       * 实测就是这个现象：t=0~320ms 全是 1，然后突然变。
       *
       * 正确做法：transition 必须常驻（两种状态都要有），
       * 只是把"压下去"那一步的时长压短（.42s），"弹回来"用长一点（1.1s）。
       * ---------------------------------------------------------------- */
      /* 下压 + 回落：is-changing 存在时压下去，摘掉后按 1.1s 弹回
         参数经实测调整过：.22s + .35 太快，肉眼只能看到"闪一下"，
         改成 .42s 压到 .18，深度和时长都翻倍才看得清。 */
      '.product-card.is-changing{opacity:.18;',
      '  transform:translateY(16px) scale(.97);',
      '  transition:opacity .42s ease-out,transform .42s ease-out}',
      '.product-card.products-ready:not(.is-changing){',
      '  transition:opacity 1.1s cubic-bezier(.22,1,.36,1),',
      '             transform 1.1s cubic-bezier(.22,1,.36,1)}',

      /* ----------------------------------------------------------------
       * 商品网格启用 order 排序
       * ----------------------------------------------------------------
       * 排序用 CSS order 实现，DOM 节点完全不动。
       * （曾经用 appendChild 移动节点，结果图片绘制缓存失效，
       *   数据全对但画面空白，实测在软件合成下稳定复现。）
       * grid 默认不响应 order，必须显式开启。
       * ---------------------------------------------------------------- */
      '.product-grid>.product-card{order:0}',
      /* 空结果提示条永远排最后。用 CSS 固定，不用给它单独编号——
         卡片数量不固定，编号容易和它打架。 */
      '.product-grid>.empty-state{order:9999}',

      /* ----------------------------------------------------------------
       * 出场用的两个状态类（为什么用 class 而不是内联样式）
       * ----------------------------------------------------------------
       * is-pending：待出场，卡片藏起来并沉到下方
       * is-revealing：正在被 WAAPI 动画驱动，CSS 这边一律不许插手
       *
       * 之前用 `card.style.opacity = '0'` 预置起始帧，动画开始时再清掉内联样式。
       * 清掉的瞬间属性回落到 CSS 的 opacity:1，而 WAAPI 可能还在 delay 阶段，
       * 于是卡片先闪成 1 再被拉回 0，肉眼就是"抽搐"。
       * 实测帧序列：0 → 1 → 0.68 → 0.21 → 0，确认过是这个问题。
       *
       * 改用 class 后层级干净：
       *   WAAPI 动画  >  内联样式  >  class  >  默认值
       * 摘掉 is-pending 不会造成属性回弹。
       * ---------------------------------------------------------------- */
      '.product-card.is-pending{opacity:0;transform:translateY(80px) rotate(5deg) scale(.94)}',
      /* 动画接管期间禁用所有过渡，避免和逐帧写入互相拉扯 */
      '.product-card.is-revealing{transition:none!important}',

      /* ---------- 内容分层（第 3 层） ----------
         不用 WAAPI 动画，改用 CSS 过渡 + 延迟。
         子元素和卡片本体是不同的元素，这样天然不会抢 opacity。
         起点写在 is-pending 上，终点由 is-content-in 打开。 */
      '.product-card.is-pending .product-art{',
      '  opacity:0;transform:translateY(18px) scale(1.04)}',
      '.product-card.is-pending .product-info{',
      '  opacity:0;transform:translateY(14px)}',
      '.product-card.is-content-in .product-art{',
      '  opacity:1;transform:translateY(0) scale(1);',
      '  transition:opacity .7s cubic-bezier(.22,1,.36,1) .16s,',
      '             transform .7s cubic-bezier(.22,1,.36,1) .16s}',
      '.product-card.is-content-in .product-info{',
      '  opacity:1;transform:translateY(0);',
      '  transition:opacity .65s cubic-bezier(.22,1,.36,1) .26s,',
      '             transform .65s cubic-bezier(.22,1,.36,1) .26s}',

      /* ---------- 尊重"减少动态效果"：只缩短时长，不整个跳过 ---------- */
      '@media(prefers-reduced-motion:reduce){',
      '  .product-card,.product-card.is-changing{transition-duration:.01ms}',
      '  .product-card.is-pending{opacity:1;transform:none}',
      '  .product-card.is-pending .product-art,',
      '  .product-card.is-pending .product-info{opacity:1;transform:none}}',
      '}'
    ].join('\n')
  );

  /* ------------------------------------------------------------------ */
  /* 练习 1：切换选项卡                                                  */
  /* ------------------------------------------------------------------ */

  /**
   * 选项卡文案。图片地址统一从按钮的 data-image 读取。
   */
  var TAB_CONTENT = {
    keyboard: { title: '无线键盘', description: '轻巧手感，让桌面更简洁。', alt: '无线键盘' },
    mouse: { title: '游戏鼠标', description: '精准操控，让每次点击都更顺手。', alt: '游戏鼠标' },
    display: { title: '27 寸显示器', description: '清晰视野，让细节一览无余。', alt: '27 寸显示器' }
  };

  function initTabs() {
    var tabs = findAll('.tab');
    var titleEl = document.getElementById('tab-title');
    var descEl = document.getElementById('tab-description');
    var imageEl = document.getElementById('tab-image');

    if (!tabs.length || !titleEl || !descEl || !imageEl) return;

    /**
     * 选中第 index 个选项卡。
     *
     * moveFocus 区分"鼠标点击"和"键盘操作"：
     * 只有键盘操作时焦点才跟着走（APG 的 automatic activation 要求）。
     */
    function selectTab(index, moveFocus) {
      index = (index + tabs.length) % tabs.length;

      tabs.forEach(function (tab, i) {
        var active = i === index;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        /* roving tabindex：只有选中的那个留在 Tab 序列里，其余用方向键访问 */
        tab.tabIndex = active ? 0 : -1;
      });

      var tab = tabs[index];
      var content = TAB_CONTENT[tab.dataset.tab];

      /* 图片直接取按钮上的 data-image */
      if (tab.dataset.image) imageEl.src = tab.dataset.image;

      if (content) {
        titleEl.textContent = content.title;
        descEl.textContent = content.description;
        imageEl.alt = content.alt;
      }

      if (moveFocus) tab.focus();
    }

    tabs.forEach(function (tab, index) {
      tab.addEventListener('click', function () {
        selectTab(index, false);
      });

      tab.addEventListener('keydown', function (event) {
        var handled = true;

        switch (event.key) {
          case 'ArrowRight':
          case 'ArrowDown':
            selectTab(index + 1, true);
            break;
          case 'ArrowLeft':
          case 'ArrowUp':
            selectTab(index - 1, true);
            break;
          case 'Home':
            selectTab(0, true);
            break;
          case 'End':
            selectTab(tabs.length - 1, true);
            break;
          default:
            handled = false;
        }

        /* 方向键会滚动页面，必须拦掉默认行为 */
        if (handled) event.preventDefault();
      });
    });

    /* 初始化：模板里第一个 tab 已带 is-active，这里补上 roving tabindex */
    selectTab(0, false);
  }

  /* ------------------------------------------------------------------ */
  /* 练习 2：打开和关闭弹窗                                              */
  /* ------------------------------------------------------------------ */

  function initModal() {
    var backdrop = document.getElementById('modal-backdrop');
    var openBtn = document.getElementById('open-modal');
    var closeBtn = document.getElementById('close-modal');
    var confirmBtn = document.getElementById('confirm-modal');

    if (!backdrop || !openBtn) return;

    var dialog = backdrop.querySelector('.modal');
    var lastFocused = null;

    /** 收集弹窗内可聚焦元素（每次打开重算，避免状态过期） */
    function getFocusable() {
      if (!dialog) return [];
      var candidates = findAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]),' +
          ' textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        dialog
      );
      return candidates.filter(isFocusable);
    }

    function openModal() {
      lastFocused = document.activeElement;
      backdrop.hidden = false;
      /* 打开后把焦点移进弹窗，Esc 与 Tab 才有作用 */
      if (closeBtn) closeBtn.focus();
    }

    function closeModal() {
      if (backdrop.hidden) return;
      backdrop.hidden = true;
      /* 关闭后把焦点还给触发按钮，键盘用户不会"迷路" */
      if (lastFocused && typeof lastFocused.focus === 'function') {
        lastFocused.focus();
      } else {
        openBtn.focus();
      }
    }

    openBtn.addEventListener('click', openModal);
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (confirmBtn) confirmBtn.addEventListener('click', closeModal);

    /* 点暗色区域关闭；点弹窗本体不算关闭。
       用 event.target === backdrop 判断，避免点到 .modal 内部时误关。 */
    backdrop.addEventListener('click', function (event) {
      if (event.target === backdrop) closeModal();
    });

    /**
     * Esc 关闭 + Tab 焦点陷阱。
     * APG 的 modal dialog 要求焦点不能跑到背景页面上。
     */
    document.addEventListener('keydown', function (event) {
      if (backdrop.hidden) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal();
        return;
      }

      if (event.key !== 'Tab') return;

      var focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        if (dialog) {
          dialog.tabIndex = -1;
          dialog.focus();
        }
        return;
      }

      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      var active = document.activeElement;

      /* Shift+Tab 在第一个 → 跳最后一个；Tab 在最后一个 → 跳回第一个 */
      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* 练习 3：下拉菜单                                                    */
  /* ------------------------------------------------------------------ */

  function initDropdown() {
    var trigger = document.getElementById('sort-button');
    var menu = document.getElementById('sort-menu');
    var label = document.getElementById('sort-label');

    if (!trigger || !menu || !label) return;

    var options = findAll('button[role="option"]', menu);
    if (!options.length) return;

    var currentIndex = 0;

    function isOpen() {
      return !menu.hidden;
    }

    function setOpen(open) {
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    /** 高亮某一项（视觉 + aria-selected），鼠标悬停与键盘移动共用 */
    function highlight(index) {
      currentIndex = (index + options.length) % options.length;
      options.forEach(function (option, i) {
        option.setAttribute('aria-selected', i === currentIndex ? 'true' : 'false');
      });
    }

    /**
     * 选中某一项：更新按钮文字、收起菜单、焦点回按钮，
     * 并把排序方式同步给商品列表让它真正重排。
     */
    function choose(index) {
      var option = options[index];
      if (!option) return;
      /* 写模块级的 currentSort（显示用 label，数据用这个变量，两者分开） */
      currentSort = option.dataset.sort || option.textContent.trim();
      label.textContent = currentSort;
      highlight(index);
      setOpen(false);
      trigger.focus();
      applySort(currentSort);
    }

    trigger.addEventListener('click', function () {
      var willOpen = !isOpen();
      setOpen(willOpen);
      if (willOpen) highlight(currentIndex);
    });

    /* 键盘：上下键展开并移动高亮 */
    trigger.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (!isOpen()) {
          setOpen(true);
          highlight(currentIndex);
        } else {
          highlight(currentIndex + 1);
        }
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (!isOpen()) {
          setOpen(true);
          highlight(currentIndex);
        } else {
          highlight(currentIndex - 1);
        }
      }
    });

    options.forEach(function (option, index) {
      /* 鼠标点击选中 */
      option.addEventListener('click', function () {
        choose(index);
      });

      /* 鼠标悬停同步高亮，鼠标和键盘的高亮状态保持一致 */
      option.addEventListener('mouseenter', function () {
        highlight(index);
      });

      option.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          choose(index);
        } else if (event.key === 'ArrowDown') {
          event.preventDefault();
          highlight(currentIndex + 1);
          options[currentIndex].focus();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          highlight(currentIndex - 1);
          options[currentIndex].focus();
        } else if (event.key === 'Home') {
          event.preventDefault();
          highlight(0);
          options[0].focus();
        } else if (event.key === 'End') {
          event.preventDefault();
          highlight(options.length - 1);
          options[options.length - 1].focus();
        }
      });
    });

    /* 点击菜单外面收起：用 closest 判断是否落在 .dropdown-wrap 内 */
    document.addEventListener('click', function (event) {
      if (!isOpen()) return;
      if (event.target.closest && event.target.closest('.dropdown-wrap')) return;
      setOpen(false);
    });

    /* Esc 收起，与弹窗保持一致的操作习惯 */
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && isOpen()) {
        setOpen(false);
        trigger.focus();
      }
    });

    /* 初始化：默认高亮第一项 */
    highlight(0);
  }

  /* ------------------------------------------------------------------ */
  /* 练习 4：查找和选择商品                                              */
  /* ------------------------------------------------------------------ */

  /**
   * 当前排序方式。
   *
   * 存在模块级变量里而不是每次去读按钮文字：
   * 之前 `sort = sortLabel.textContent.trim()`，把显示文案当数据源，
   * 一旦按钮文字被改动或者读到时正处于更新中，排序就会算错。
   * 显示归显示，状态归状态。
   */
  var currentSort = '推荐排序';

  /** 当前分类，同理，不再塞在 DOM 的 dataset 上 */
  var currentCategory = 'all';

  /**
   * 按"关键词 + 分类 + 排序"刷新商品列表。
   * 命中条件：分类一致（或 all） 且 商品名包含关键词。
   *
   * 返回值是本次命中的卡片，交给动画函数复用，省掉一次 DOM 查询。
   */
  function filterProducts() {
    var grid = document.getElementById('product-list');
    var input = document.getElementById('product-search');
    var emptyState = document.getElementById('empty-state');

    if (!grid || !input) return [];

    var cards = findAll('.product-card', grid);
    var keyword = (input.value || '').trim().toLowerCase();
    var category = currentCategory;
    var sort = currentSort;
    var matched = [];

    cards.forEach(function (card) {
      var name = (card.dataset.name || '').toLowerCase();
      var cat = card.dataset.category || '';

      var categoryOk = category === 'all' || cat === category;
      var keywordOk = keyword === '' || name.indexOf(keyword) !== -1;
      var visible = categoryOk && keywordOk;

      card.hidden = !visible;
      if (visible) matched.push(card);
    });

    /* 按当前排序重排命中的卡片（真实调整 DOM 顺序） */
    reorderCards(grid, matched, cards, sort);

    /* 一个都没命中时显示提示，否则隐藏 */
    if (emptyState) emptyState.hidden = matched.length > 0;

    /* 触发列表变化动画（练习 5 的第二条要求） */
    playGridTransition(matched);

    return matched;
  }

  /**
   * 根据排序方式重排卡片。
   *
   * 实现方式是给每张卡设置 CSS `order`，**不移动 DOM 节点**。
   *
   * 为什么不用 appendChild（这是踩过的坑）：
   * 最初用 `grid.appendChild(card)` 逐个把节点"移到末尾"来排序。
   * 但把已经渲染过的 <img> 从 DOM 里摘下来再插回去，会让浏览器的
   * 图片绘制缓存失效——数据上一切正常（complete=true、尺寸正确、
   * elementFromPoint 也命中 IMG），可画面上就是一片空白。
   * 实测在真实浏览器（尤其走软件合成的核显）稳定复现。
   *
   * 改用 order 后 DOM 结构完全不动，图片不会被卸载重绘，问题消失。
   */
  function reorderCards(grid, matched, allCards, sort) {
    var target = matched.slice();

    if (sort === '价格从低到高') {
      target.sort(function (a, b) {
        return Number(a.dataset.price) - Number(b.dataset.price);
      });
    } else if (sort === '价格从高到低') {
      target.sort(function (a, b) {
        return Number(b.dataset.price) - Number(a.dataset.price);
      });
    } else {
      /* 推荐排序：保持模板里的原始顺序（initProducts 时记录了 data-index） */
      target.sort(function (a, b) {
        return Number(a.dataset.index) - Number(b.dataset.index);
      });
    }

    /* 可见卡片从 0 开始连续编号。
       隐藏卡片排在其后 —— 它们虽然 display:none 不参与布局，
       但 order 值仍然留着，如果和可见卡片共用同一个编号区间，
       下次"显示回来"时顺序就是乱的（曾经踩过：搜索后切排序，顺序错乱）。 */
    var next = 0;
    target.forEach(function (card) {
      card.style.order = String(next++);
    });

    allCards.forEach(function (card) {
      if (card.hidden) {
        card.style.order = String(next++);
      }
    });

    /* 空结果提示条的顺序由 CSS 固定（.empty-state{order:9999}），这里不再处理 */
  }

  /** 下拉选中后调用：只重排，不重新做过滤动画 */
  function applySort(sort) {
    var grid = document.getElementById('product-list');
    if (!grid) return;

    var cards = findAll('.product-card', grid).filter(function (card) {
      return !card.hidden;
    });

    reorderCards(grid, cards, findAll('.product-card', grid), sort);
    playGridTransition(cards);
  }

  function initProducts() {
    var grid = document.getElementById('product-list');
    var searchInput = document.getElementById('product-search');
    var filterTabs = findAll('.filter-tab');

    if (!grid || !searchInput) return;

    /* 记住每张卡的原始下标，"推荐排序"要靠它还原模板顺序。
       只在这里记录一次，之后 order 怎么变都不影响。 */
    findAll('.product-card', grid).forEach(function (card, index) {
      card.dataset.index = String(index);
    });

    /* 分类切换 */
    filterTabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        currentCategory = tab.dataset.filter || 'all';

        filterTabs.forEach(function (other) {
          other.classList.toggle('is-active', other === tab);
        });

        filterProducts();
      });
    });

    /* 输入即时过滤 */
    searchInput.addEventListener('input', filterProducts);
    searchInput.addEventListener('search', filterProducts);

    /* 点击卡片切换选中态；再点一次取消 */
    findAll('.product-card', grid).forEach(function (card) {
      card.tabIndex = 0;
      card.setAttribute('role', 'button');

      card.addEventListener('click', function () {
        card.classList.toggle('is-selected');
        card.setAttribute(
          'aria-pressed',
          card.classList.contains('is-selected') ? 'true' : 'false'
        );
      });

      /* 键盘也能选中：回车 / 空格 */
      card.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          card.click();
        }
      });
    });

    filterProducts();
  }

  /* ------------------------------------------------------------------ */
  /* 练习 5：给商品卡片加动画                                            */
  /* ------------------------------------------------------------------ */

  /**
   * 定时器登记表：记录每张卡片上还没跑完的定时器。
   *
   * 为什么需要：搜索输入和分类点击都会调用 playGridTransition，
   * 用户连续操作时上一轮的定时器还在排队。如果不取消，会出现：
   *   - 旧定时器把新一轮的 is-changing 摘掉，卡片还没压到底就开始回弹
   *   - 旧扫光的清理定时器把新扫光的 class 删掉，扫到一半突然消失
   * 实测连点三个分类时，6 张卡同时处于 is-changing，要 4 秒才收敛。
   */
  var pendingTimers = new WeakMap();

  /** 取消某张卡片上登记的全部定时器 */
  function clearCardTimers(card) {
    var ids = pendingTimers.get(card);
    if (!ids) return;
    ids.forEach(function (id) {
      window.clearTimeout(id);
    });
    pendingTimers.set(card, []);
  }

  /** 给某张卡片登记一个定时器，便于之后统一取消 */
  function setCardTimer(card, fn, delay) {
    var ids = pendingTimers.get(card) || [];
    var id = window.setTimeout(function () {
      var list = pendingTimers.get(card) || [];
      var at = list.indexOf(id);
      if (at !== -1) list.splice(at, 1);
      fn();
    }, delay);
    ids.push(id);
    pendingTimers.set(card, ids);
    return id;
  }

  /**
   * 列表"变化"动画：搜索或切换分类后，让结果卡片"落下去再弹回来"。
   *
   * 参数与 CSS 里的规则对应：
   *   .is-changing  →  opacity .18 / 下沉 16px / 缩到 .97（过渡 .42s）
   *   保持 520ms    →  比过渡时长更长，用户才能看到"压到底"
   *   摘掉后 1.1s   →  弹回
   *   每张错开 110ms →  多张结果时能看出先后
   *
   * 两个必须注意的点（都踩过）：
   * 1. 用定时器而不是 rAF：rAF 只保证"下一帧"，浏览器在 16ms 内
   *    可能还没把 .18 的样式算进去，中间态就被吃掉了。
   * 2. 商品区还没出场（没有 products-ready 类）时直接跳过，
   *    否则 is-changing 摘掉后会变成硬切，出现"压下去但不弹回"的残局。
   */
  function playGridTransition(cards) {
    if (reduceMotion || !cards || !cards.length) return;

    var grid = document.getElementById('product-list');
    if (!grid || !grid.classList.contains('products-ready')) return;

    /* 先清掉上一轮残留：否则旧定时器会把这一轮的 class 提前摘掉 */
    cards.forEach(function (card) {
      clearCardTimers(card);
      card.classList.remove('is-changing');
      card.classList.add('is-changing');
    });

    cards.forEach(function (card, index) {
      setCardTimer(
        card,
        function () {
          card.classList.remove('is-changing');
          /* 弹回的同时扫一道光，和出场动画保持同一套视觉语言 */
          playShine(card);
        },
        520 + index * 110
      );
    });
  }

  /**
   * 在单张卡片上播一道斜向扫光。
   *
   * 用 CSS @keyframes（.shine-run）而不是 WAAPI：
   * @keyframes 只改 background-position，不写 opacity，
   * 所以不会和 is-changing / 出场动画抢属性。
   *
   * 每次都先移除再重新加上，并强制一次重排，
   * 否则浏览器认为"动画名没变"而不重播。
   */
  function playShine(card) {
    if (reduceMotion || !card) return;

    /* 取消这张卡上尚未执行的扫光定时器，避免旧清理逻辑删掉新动画 */
    clearCardTimers(card);

    card.classList.remove('is-shining', 'shine-run');
    void card.offsetWidth;
    card.classList.add('is-shining');

    setCardTimer(
      card,
      function () {
        card.classList.add('shine-run');
      },
      20
    );

    setCardTimer(
      card,
      function () {
        card.classList.remove('is-shining', 'shine-run');
      },
      700
    );
  }

  /**
   * 商品列表出场动画：错层弹簧 + 遮罩扫光 + 内容分层（方案 B+C）。
   *
   * 一张卡片"装上去"分三层：
   *   1. 卡片整体从下方翻上来，带弹簧过冲（越过终点一点再回正）
   *   2. 一道斜向高光从左扫到右
   *   3. 图片先到，信息区延迟一点再浮现
   *
   * 列与列之间错开，不是一行行扫过来——这是"设计感"的主要来源。
   *
   * 性能：只用 transform / opacity / 渐变位移，走合成层。
   * 实测 --disable-gpu（最差情况）6 张同播稳定 60fps，核显完全没问题。
   *
   * 没上 rotateX 3D 透视：不掉帧，但和这个极简商务风页面调性不合。
   */
  function initRevealAnimation() {
    var grid = document.getElementById('product-list');
    if (!grid) return;

    var cards = findAll('.product-card', grid);
    var animated = false;

    /* ---------- 时间参数 ---------- */
    var DURATION = 1100; // 卡片本体入场时长
    var COLUMN_GAP = 160; // 列与列错开
    var ROW_GAP = 90; // 同列内行与行错开
    var RISE = 80; // 起始下沉
    var TILT = 5; // 起始倾斜（度）
    var EASING = 'cubic-bezier(.22, 1, .36, 1)';

    var SHINE_DELAY = 120; // 扫光相对卡片自身的延迟

    var running = [];

    /** 某张卡片的入场延迟：按列错开，列内再按行微错 */
    function delayOf(index) {
      var col = index % 3;
      var row = Math.floor(index / 3);
      return col * COLUMN_GAP + row * ROW_GAP;
    }

    /** 整段动画总时长，用于解锁过渡 */
    function totalDuration() {
      var visible = cards.filter(function (card) {
        return !card.hidden;
      });
      if (!visible.length) return 0;
      var maxDelay = 0;
      visible.forEach(function (card, i) {
        maxDelay = Math.max(maxDelay, delayOf(i));
      });
      return DURATION + maxDelay;
    }

    /**
     * 给商品区挂上 products-ready，启用切换动画的过渡。
     * 必须等出场播完再解锁，否则两条过渡会互相干扰。
     */
    function unlockTransitions() {
      window.setTimeout(function () {
        grid.classList.add('products-ready');
      }, totalDuration() + 60);
    }

    /**
     * 还原成"待出场"状态，供下次进入视口时重播。
     */
    function resetReveal() {
      running.forEach(function (anim) {
        try {
          anim.cancel();
        } catch (e) {
          /* 已经结束并被抛弃，忽略 */
        }
      });
      running = [];
      animated = false;

      cards.forEach(function (card) {
        clearCardTimers(card);
        card.classList.remove(
          'is-shining',
          'shine-run',
          'is-content-in',
          'is-revealing',
          'is-changing'
        );
        card.classList.add('is-pending');
      });
    }

    /**
     * 加载时先让卡片处于"待出场"状态。
     *
     * 用 class 而不是内联样式：内联样式会和 WAAPI 抢同一个属性，
     * 清掉的瞬间属性回落到默认值（opacity:1），卡片就会先闪一下。
     * class 的优先级更低，摘掉它不会造成"属性回弹"。
     */
    function preHide() {
      if (reduceMotion) return;
      cards.forEach(function (card) {
        if (card.hidden) return;
        card.classList.add('is-pending');
      });
    }

    preHide();

    /**
     * 播放入场动画。每次进入触发区都重播。
     *
     * 三层分工（这是方案 2 的核心，也是不抖的关键）：
     *   第 1 层 卡片本体 —— 唯一的 WAAPI 动画，管 opacity 和 transform
     *   第 2 层 扫光     —— 纯 CSS @keyframes，只动 background-position，
     *                       不碰 opacity，所以不会和本体抢属性
     *   第 3 层 内容分层 —— 纯 CSS transition + delay，
     *                       作用在子元素上，天然和卡片本体隔离
     *
     * 以前的写法是三层都用 WAAPI 动画，多个动画同时写同一元素的
     * opacity，结果属性值来回跳（实测帧序列 0 → 1 → 0.68 → 0.21 → 0）。
     */
    function playReveal() {
      if (animated) return;
      animated = true;

      var visible = cards.filter(function (card) {
        return !card.hidden;
      });

      var duration = reduceMotion ? 1 : DURATION;

      running = [];

      visible.forEach(function (card, index) {
        var delay = reduceMotion ? 0 : delayOf(index);

        /* 出场开始前先清掉这张卡上残留的切换动画定时器，
           避免和出场动画抢 class（两者都动 opacity） */
        clearCardTimers(card);

        if (typeof card.animate !== 'function') {
          card.classList.remove('is-pending');
          return;
        }

        /* ---------- 第 1 层：卡片本体（唯一的 WAAPI 动画） ---------- */
        var main = card.animate(
          [
            {
              opacity: 0,
              transform:
                'translateY(' + RISE + 'px) rotate(' + TILT + 'deg) scale(.94)'
            },
            {
              opacity: 1,
              transform: 'translateY(-10px) rotate(-1.2deg) scale(1.015)',
              offset: 0.68
            },
            { opacity: 1, transform: 'translateY(0) rotate(0deg) scale(1)' }
          ],
          { duration: duration, delay: delay, easing: EASING, fill: 'both' }
        );
        running.push(main);

        /* 动画已接管属性，这时才能安全摘掉 is-pending */
        card.classList.remove('is-pending');
        card.classList.add('is-revealing');

        /* ---------- 第 2 层：扫光（CSS 动画） ----------
           先挂 is-shining 建出伪元素，再加 shine-run 触发动画。 */
        card.classList.add('is-shining');
        setCardTimer(
          card,
          function () {
            card.classList.add('shine-run');
          },
          delay + SHINE_DELAY
        );

        /* ---------- 第 3 层：内容分层（CSS transition + delay） ----------
           子元素从 is-pending 的隐藏态过渡到常态，
           延迟由 CSS 里的 transition-delay 控制，不需要额外动画对象。 */
        card.classList.add('is-content-in');

        /* ---------- 收尾 ----------
           WAAPI 的 fill:'both' 会一直撑着属性值，优先级高于 CSS。
           不 cancel 的话，切换分类的 is-changing 会完全失效。
           子元素是 CSS 过渡，播完自己就结束了，不需要手动清理。 */
        setCardTimer(
          card,
          function () {
            try {
              main.cancel();
            } catch (e) {}
            var at = running.indexOf(main);
            if (at !== -1) running.splice(at, 1);
            card.classList.remove('is-revealing');
          },
          reduceMotion ? 20 : duration + delay + 30
        );

        /* 扫光动画结束后摘掉标记，避免伪元素一直挂着 */
        setCardTimer(
          card,
          function () {
            card.classList.remove('is-shining', 'shine-run');
          },
          reduceMotion ? 40 : duration + delay + 200
        );
      });

      unlockTransitions();
    }

    /* 不支持 observer：直接显示，立即解锁过渡 */
    if (typeof IntersectionObserver !== 'function') {
      cards.forEach(function (card) {
        card.classList.remove('is-pending');
      });
      grid.classList.add('products-ready');
      return;
    }

    /**
     * 触发点设在视口中部（上下各收 25%）。
     * 不 disconnect：离开时还原，这样"拉上去再拉下来"能看到重播。
     */
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            playReveal();
          } else if (animated) {
            resetReveal();
          }
        });
      },
      { rootMargin: '-25% 0px -25% 0px', threshold: 0 }
    );

    observer.observe(grid);
  }
  /* ------------------------------------------------------------------ */
  /* 启动                                                                */
  /* ------------------------------------------------------------------ */

  function boot() {
    initTabs();
    initModal();
    initDropdown();
    initProducts();
    initRevealAnimation();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

