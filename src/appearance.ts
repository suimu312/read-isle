import { DEFAULT_APPEARANCE } from './constants';
import { imageToDataURL } from './cover-db';
import { commit, getState, subscribe } from './store';
import type { Appearance } from './types';
import { $, hexMix, prefersDark } from './utils';

export const effectiveMode = (): string => {
  const mode = getState().appearance.mode;
  return mode === 'auto' ? (prefersDark() ? 'dark' : 'light') : mode || 'light';
};

function updateMeshVars(theme: string): void {
  const root = document.documentElement;
  const a = getState().appearance;
  root.style.setProperty('--mesh-a', a.g1 || hexMix(theme, '#c8b8e8', 0.35));
  root.style.setProperty('--mesh-b', a.g2 || hexMix(theme, '#a8d8c8', 0.35));
}

export function applyAppearance(): void {
  const a = getState().appearance;
  const dark = effectiveMode() === 'dark';
  const glass = a.style === 'glass';
  const studio = a.style === 'studio';
  const root = document.documentElement;
  root.setAttribute('data-mode', dark ? 'dark' : 'light');
  root.setAttribute('data-style', glass ? 'glass' : studio ? 'studio' : 'paper');

  const theme = a.theme || '#788b72';
  const paper = a.paper || '#fffdf8';
  root.style.setProperty('--green', theme);
  updateMeshVars(theme);
  root.style.setProperty('--wallpaper-blur', String(a.blur ?? 8) + 'px');

  if (glass) {
    root.style.setProperty('--green2', dark ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.42)');
    root.style.setProperty('--custom-paper', dark ? 'rgba(23,28,44,.62)' : 'rgba(255,255,255,.56)');
    root.style.setProperty('--bg', dark ? '#0d1120' : '#eef0fb');
    root.style.setProperty('--line', dark ? 'rgba(255,255,255,.15)' : 'rgba(255,255,255,.58)');
    root.style.setProperty('--glass-card', dark ? 'rgba(23,28,44,.58)' : 'rgba(255,255,255,.58)');
    root.style.setProperty('--glass-line', dark ? 'rgba(255,255,255,.14)' : 'rgba(255,255,255,.62)');
    root.style.setProperty('--brown', hexMix(theme, '#8b6247', 0.45));
    root.style.setProperty('--panel-alpha', '1');
    root.style.setProperty('--panel-opacity-percent', '100%');
    root.style.setProperty('--wallpaper-image', a.wallpaper ? `url("${a.wallpaper}")` : 'none');
    root.style.setProperty('--wallpaper-wash', '0');
  } else if (studio) {
    root.style.setProperty('--green2', dark ? 'rgba(255,255,255,.05)' : '#f1f2f4');
    root.style.setProperty('--custom-paper', dark ? '#1c1e22' : '#ffffff');
    root.style.setProperty('--bg', dark ? '#131418' : '#f5f6f8');
    root.style.setProperty('--line', dark ? '#2c2f35' : '#e6e8ec');
    root.style.setProperty('--ink', dark ? '#e9eaed' : '#23262b');
    root.style.setProperty('--muted', dark ? '#9aa0aa' : '#8b9099');
    root.style.setProperty('--brown', dark ? '#c9ccd2' : '#5b6472');
    root.style.setProperty('--shadow', dark
      ? '0 1px 2px #00000030,0 8px 24px #00000026'
      : '0 1px 2px #23262b0a,0 2px 6px #23262b08,0 12px 32px #23262b0d');
    root.style.setProperty('--panel-alpha', '1');
    root.style.setProperty('--panel-opacity-percent', '100%');
    root.style.setProperty('--wallpaper-image', 'none');
    root.style.setProperty('--wallpaper-wash', '0');
  } else {
    root.style.setProperty('--green2', hexMix(theme, dark ? '#1d241f' : '#ffffff', dark ? 0.72 : 0.84));
    root.style.setProperty('--custom-paper', dark ? '#1d241f' : paper);
    root.style.setProperty('--bg', dark ? '#121712' : hexMix(paper, '#e7e4d9', 0.35));
    root.style.setProperty('--line', hexMix(theme, dark ? '#1d241f' : '#ffffff', dark ? 0.66 : 0.72));
    root.style.setProperty('--brown', hexMix(theme, '#8b6247', 0.55));
    root.style.setProperty('--panel-alpha', String((a.opacity ?? 94) / 100));
    root.style.setProperty('--panel-opacity-percent', dark ? '100%' : String(a.opacity ?? 94) + '%');
    if (a.wallpaper && !dark) {
      root.style.setProperty('--wallpaper-image', `url("${a.wallpaper}")`);
      root.style.setProperty('--wallpaper-wash', '0.24');
    } else {
      root.style.setProperty('--wallpaper-image', 'none');
      root.style.setProperty('--wallpaper-wash', '0');
    }
  }

  const mb = $('modeBtn');
  if (mb) {
    const next = dark ? 'light' : 'dark';
    mb.textContent = dark ? '☀' : '◐';
    mb.title = dark ? '切换到浅色模式' : '切换到深色模式';
    mb.dataset.next = next;
  }
}

function syncAppearanceForm(): void {
  const a = getState().appearance;
  ($('themeColor') as HTMLInputElement).value = a.theme || '#788b72';
  ($('paperColor') as HTMLInputElement).value = a.paper || '#fffdf8';
  ($('panelOpacity') as HTMLInputElement).value = String(a.opacity ?? 94);
  $('opacityValue').textContent = ($('panelOpacity') as HTMLInputElement).value + '%';
  ($('wallpaperBlur') as HTMLInputElement).value = String(a.blur ?? 8);
  $('blurValue').textContent = ($('wallpaperBlur') as HTMLInputElement).value + 'px';
  ($('gradientA') as HTMLInputElement).value = a.g1 || '#c8b8e8';
  ($('gradientB') as HTMLInputElement).value = a.g2 || '#a8d8c8';
  const style = $('styleSelect') as HTMLSelectElement | null;
  if (style) style.value = a.style || 'paper';
  const mode = $('modeSelect') as HTMLSelectElement | null;
  if (mode) mode.value = a.mode || 'light';
  const preview = $('appearancePreview');
  preview.style.backgroundColor = ($('paperColor') as HTMLInputElement).value;
  preview.style.backgroundImage = a.wallpaper ? `url('${a.wallpaper}')` : 'none';
  preview.style.backgroundSize = 'cover';
  preview.style.color = ($('themeColor') as HTMLInputElement).value;
}

export function bindAppearance(onSaved: () => void): void {
  let pendingWallpaper = getState().appearance.wallpaper;
  subscribe((_s, reason) => {
    if (reason === 'appearance' || reason === 'init' || reason === 'cloud') applyAppearance();
  });

  $('appearanceBtn').onclick = () => {
    $('appearanceModal').classList.add('open');
    syncAppearanceForm();
  };

  $('panelOpacity').oninput = () => {
    const v = ($('panelOpacity') as HTMLInputElement).value;
    $('opacityValue').textContent = v + '%';
    $('appearancePreview').style.opacity = String(Number(v) / 100);
    document.documentElement.style.setProperty('--panel-opacity-percent', v + '%');
  };

  $('themeColor').oninput = () => {
    const v = ($('themeColor') as HTMLInputElement).value;
    $('appearancePreview').style.color = v;
    document.documentElement.style.setProperty('--green', v);
    updateMeshVars(v);
    if (getState().appearance.style !== 'glass') {
      document.documentElement.style.setProperty('--green2', hexMix(v, '#ffffff', 0.84));
      document.documentElement.style.setProperty('--line', hexMix(v, '#ffffff', 0.72));
      document.documentElement.style.setProperty('--brown', hexMix(v, '#8b6247', 0.55));
    }
  };

  $('wallpaperBlur').oninput = () => {
    const v = ($('wallpaperBlur') as HTMLInputElement).value;
    $('blurValue').textContent = v + 'px';
    document.documentElement.style.setProperty('--wallpaper-blur', v + 'px');
  };

  $('styleSelect').onchange = () => {
    const glass = ($('styleSelect') as HTMLSelectElement).value === 'glass';
    $('appearancePreview').style.borderRadius = glass ? '18px 6px 18px 6px' : '12px';
    $('appearancePreview').style.backdropFilter = glass ? 'blur(18px)' : 'none';
  };

  $('gradientA').oninput = () => {
    document.documentElement.style.setProperty('--mesh-a', ($('gradientA') as HTMLInputElement).value);
  };
  $('gradientB').oninput = () => {
    document.documentElement.style.setProperty('--mesh-b', ($('gradientB') as HTMLInputElement).value);
  };

  $('paperColor').oninput = () => {
    const v = ($('paperColor') as HTMLInputElement).value;
    $('appearancePreview').style.backgroundColor = v;
    document.documentElement.style.setProperty('--custom-paper', v);
    document.documentElement.style.setProperty('--bg', hexMix(v, '#e7e4d9', 0.35));
  };

  $('wallpaperFile').onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      pendingWallpaper = await imageToDataURL(file, 1200, 0.6);
      $('appearancePreview').style.backgroundImage = `url('${pendingWallpaper}')`;
      $('appearancePreview').style.backgroundSize = 'cover';
      alert('壁纸已载入预览，点击“应用外观”保存。');
    } catch {
      alert('读取壁纸失败。请尝试 JPG 或 PNG 图片，并使用浏览器打开网页。');
    }
  };

  $('removeWallpaper').onclick = () => {
    pendingWallpaper = '';
    ($('wallpaperFile') as HTMLInputElement).value = '';
    $('appearancePreview').style.backgroundImage = 'none';
    alert('壁纸已移除，点击“应用外观”保存设置。');
  };

  $('saveAppearance').onclick = () => {
    const next: Appearance = {
      ...getState().appearance,
      theme: ($('themeColor') as HTMLInputElement).value,
      paper: ($('paperColor') as HTMLInputElement).value,
      opacity: Number(($('panelOpacity') as HTMLInputElement).value),
      blur: Number(($('wallpaperBlur') as HTMLInputElement).value),
      g1: ($('gradientA') as HTMLInputElement).value,
      g2: ($('gradientB') as HTMLInputElement).value,
      style: ($('styleSelect') as HTMLSelectElement)?.value || 'paper',
      mode: ($('modeSelect') as HTMLSelectElement)?.value || 'light',
      wallpaper: pendingWallpaper,
    };
    if (commit((d) => { d.appearance = next; }, 'appearance')) {
      $('appearanceModal').classList.remove('open');
      onSaved();
    }
  };

  $('resetAppearance').onclick = () => {
    pendingWallpaper = '';
    commit((d) => { d.appearance = { ...DEFAULT_APPEARANCE }; }, 'appearance');
    ($('wallpaperFile') as HTMLInputElement).value = '';
    syncAppearanceForm();
    onSaved();
  };

  $('modeBtn').onclick = () => {
    const mode = effectiveMode() === 'dark' ? 'light' : 'dark';
    commit((d) => { d.appearance = { ...d.appearance, mode }; }, 'appearance');
    onSaved();
  };

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSys = () => { if (getState().appearance.mode === 'auto') applyAppearance(); };
    if (mq.addEventListener) mq.addEventListener('change', onSys);
    else mq.addListener(onSys);
  }
}
