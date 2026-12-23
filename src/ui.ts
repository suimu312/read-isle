import { view } from './view';
import { $ } from './utils';
import { setTab } from './render';
import { renderArchive } from './render/archive';
import { renderShelf } from './render/shelf';
import { bindCalendar } from './render/calendar';
import { bindStats } from './render/stats';
import { bindQuotes } from './render/quotes';
import { bindBookForm, openBookModal } from './render/detail';

function closeMoreMenu(): void {
  $('moreMenu').classList.remove('open');
  $('moreBtn').setAttribute('aria-expanded', 'false');
}

function setupFab(): void {
  const fab = $('fab');
  const toggle = $('fabToggle');
  const close = () => {
    fab.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  };
  toggle.onclick = () => {
    const open = fab.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  };
  $('fabAdd').onclick = () => { close(); openBookModal(null); };
  $('fabCal').onclick = () => {
    close();
    setTab('shelf');
    document.querySelector('.calendar-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('fabTop').onclick = () => { close(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  document.addEventListener('click', (e) => {
    if (fab.classList.contains('open') && !fab.contains(e.target as Node)) close();
  });
}

function setupMobileKeyboard(): void {
  const modal = $('bookModal');
  const panel = modal.querySelector('.modal') as HTMLElement;
  function syncKeyboard(): void {
    const vv = window.visualViewport;
    const focused = document.activeElement;
    const keyboardLikely = !!(vv && vv.height < window.innerHeight * 0.78 && modal.classList.contains('open'));
    modal.classList.toggle('keyboard-open', keyboardLikely);
    panel.classList.toggle('keyboard-open', keyboardLikely);
    if (keyboardLikely && focused && modal.contains(focused)) {
      requestAnimationFrame(() => focused.scrollIntoView({ block: focused.id === 'notes' ? 'center' : 'nearest', behavior: 'auto' }));
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncKeyboard);
    window.visualViewport.addEventListener('scroll', syncKeyboard);
  }
  $('notes').addEventListener('focus', () => setTimeout(syncKeyboard, 250));
  $('notes').addEventListener('click', () => setTimeout(syncKeyboard, 100));
  modal.querySelectorAll('input,textarea,select').forEach((el) => el.addEventListener('focus', () => setTimeout(syncKeyboard, 180)));
  modal.querySelectorAll('[data-close="bookModal"]').forEach((el) => el.addEventListener('click', () => {
    modal.classList.remove('keyboard-open');
    panel.classList.remove('keyboard-open');
  }));
}

function setupPwa(): void {
  const notice = $('pwaNotice');
  const title = $('pwaNoticeTitle');
  const body = $('pwaNoticeBody');
  const installBtn = $('pwaInstallBtn') as HTMLButtonElement;
  const dismissBtn = $('pwaDismissBtn');
  let deferredPrompt: Event & { prompt?: () => Promise<void>; userChoice?: Promise<{ outcome: string }> } | null = null;
  let dismissed = false;
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isAndroid = /android/i.test(navigator.userAgent);

  function showNotice(t: string, m: string, showInstall = false): void {
    if (dismissed && navigator.onLine) return;
    title.textContent = t;
    body.textContent = m;
    installBtn.hidden = !showInstall;
    notice.hidden = false;
  }
  function updateNetwork(): void {
    if (!navigator.onLine) showNotice('当前离线', '本机书架和已缓存页面仍可查看；账号登录、云同步与在线封面需要网络。');
    else if (!isStandalone && !dismissed && isIOS) showNotice('把阅屿添加到 iPhone 主屏幕', '请用 Safari 打开本页，点“分享”图标，再选择“添加到主屏幕”。添加后无需安装 Chrome。', false);
    else if (!isStandalone && !dismissed && isAndroid && !deferredPrompt) showNotice('把阅屿安装到手机桌面', '打开浏览器菜单，选择“安装应用”或“添加到主屏幕”。', false);
  }
  if (isStandalone) notice.hidden = true;
  else if (isIOS) showNotice('把阅屿添加到 iPhone 主屏幕', '请用 Safari 打开本页，点“分享”图标，再选择“添加到主屏幕”。添加后无需安装 Chrome。', false);
  else if (isAndroid) showNotice('把阅屿安装到手机桌面', '如果出现“安装阅屿”按钮，点击即可；也可打开浏览器菜单，选择“安装应用”或“添加到主屏幕”。', false);

  dismissBtn.addEventListener('click', () => { dismissed = true; notice.hidden = true; });
  window.addEventListener('online', () => { dismissed = false; updateNetwork(); });
  window.addEventListener('offline', updateNetwork);
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as typeof deferredPrompt;
    showNotice('把阅屿安装到设备', '安装后可从主屏幕打开，体验更接近独立 App。', true);
  });
  installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) {
      showNotice('如何安装阅屿', isIOS ? '请使用 Safari 打开本页，点分享图标，再选择“添加到主屏幕”。' : '请使用浏览器菜单中的“安装应用”或“添加到主屏幕”。');
      return;
    }
    deferredPrompt.prompt?.();
    try { await deferredPrompt.userChoice; } catch { /* ignore */ }
    deferredPrompt = null;
    installBtn.hidden = true;
    if (navigator.onLine) notice.hidden = true;
  });
  window.addEventListener('appinstalled', () => { showNotice('阅屿已安装', '你可以从设备主屏幕或应用列表打开阅屿。'); installBtn.hidden = true; });
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').then((reg) => {
      if (reg.waiting) showNotice('阅屿有可用更新', '刷新页面即可使用最新版本。');
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (worker) worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) showNotice('阅屿有可用更新', '刷新页面即可使用最新版本。');
        });
      });
    }).catch((err) => console.warn('Service worker registration failed:', err)));
  }
  updateNetwork();
}

export function bindShell(): void {
  $('moreBtn').onclick = (e) => {
    e.stopPropagation();
    const open = $('moreMenu').classList.toggle('open');
    $('moreBtn').setAttribute('aria-expanded', String(open));
  };
  $('moreMenu').onclick = (e) => { if ((e.target as HTMLElement).closest('button')) closeMoreMenu(); };
  document.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('.ds-more-wrap')) closeMoreMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMoreMenu(); });
  document.querySelectorAll<HTMLElement>('[data-close]').forEach((b) => {
    b.onclick = () => $(b.dataset.close || '').classList.remove('open');
  });
  document.querySelectorAll<HTMLElement>('.modal-backdrop').forEach((m) => {
    m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('open'); });
  });
  document.querySelectorAll<HTMLElement>('.tab').forEach((b) => {
    b.onclick = () => setTab((b.dataset.tab || 'shelf') as typeof view.activeTab);
  });
  $('authorToggle').onclick = () => {
    const list = $('authorList');
    const open = list.hidden;
    list.hidden = !open;
    $('authorToggle').textContent = open ? '作者 ▴' : '作者 ▾';
    $('authorToggle').setAttribute('aria-expanded', String(open));
  };
  $('authorClear').onclick = () => { view.activeAuthor = ''; renderShelf(); };
  document.querySelectorAll<HTMLElement>('[data-waitmode]').forEach((b) => {
    b.onclick = () => {
      view.waitingMode = (b.dataset.waitmode || 'none') as typeof view.waitingMode;
      document.querySelectorAll<HTMLElement>('[data-waitmode]').forEach((x) => x.classList.toggle('active', x === b));
      renderShelf();
    };
  });
  document.querySelectorAll<HTMLElement>('#viewSwitch button').forEach((b) => {
    b.onclick = () => {
      view.shelfViewMode = (b.dataset.view || 'grid') as typeof view.shelfViewMode;
      document.querySelectorAll<HTMLElement>('#viewSwitch button').forEach((x) => x.classList.toggle('active', x === b));
      renderShelf();
    };
  });
  ['search', 'statusFilter', 'typeFilter', 'sortBy', 'yearFilter'].forEach((id) => {
    $(id).addEventListener(id === 'search' ? 'input' : 'change', () => {
      if (id === 'yearFilter') view.activeMonth = 'all';
      renderShelf();
    });
  });
  ($('archiveMode') as HTMLSelectElement).onchange = renderArchive;
  ($('archiveYear') as HTMLSelectElement).onchange = renderArchive;
  bindStats();
  bindCalendar();
  bindQuotes();
  bindBookForm();
  setupFab();
  setupMobileKeyboard();
  setupPwa();
}
