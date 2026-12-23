import './styles.css';
import { AI_IMPORT_ENABLED } from './constants';
import { applyAppearance, bindAppearance } from './appearance';
import { commit, setPersistHook, subscribe } from './store';
import { loadAppearance, loadBooks, persistState, snoozeBackup } from './storage';
import { render, bindRenderActions } from './render';
import { updateSqlRankingStatus } from './render/ranking';
import { bindAccount, ensureSupabaseSDK, getClient, getCloudUser, initCloud, queueCloudSave } from './sync';
import { bindShell } from './ui';
import { aiImport, commitBatch, parseBatch } from './import/batch';
import { exportBackup, importBackup } from './import/json';
import { importTxtFiles } from './import/txt';
import { $ } from './utils';

function bindImportActions(): void {
  $('exportBtn').onclick = () => { void exportBackup(); };
  $('backupTipExport').onclick = () => $('exportBtn').click();
  $('backupTipLater').onclick = snoozeBackup;
  $('importBtn').onclick = () => $('importFile').click();
  ($('importFile') as HTMLInputElement).onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) await importBackup(file);
    (e.target as HTMLInputElement).value = '';
  };
  $('importTxtBtn').onclick = () => $('importTxtFile').click();
  ($('importTxtFile') as HTMLInputElement).addEventListener('change', async (e) => {
    const files = Array.from((e.target as HTMLInputElement).files || []);
    if (files.length) await importTxtFiles(files);
    (e.target as HTMLInputElement).value = '';
  });
  $('batchImportBtn').onclick = () => $('batchImportModal').classList.add('open');
  $('batchParseBtn').onclick = parseBatch;
  $('batchCommitBtn').onclick = commitBatch;
  const aiBtn = $('batchAiBtn') as HTMLButtonElement;
  aiBtn.hidden = !AI_IMPORT_ENABLED;
  aiBtn.style.display = AI_IMPORT_ENABLED ? '' : 'none';
  aiBtn.onclick = () => { void aiImport(getClient, getCloudUser); };
}

async function bootstrap(): Promise<void> {
  setPersistHook(persistState);
  subscribe((_state, reason) => {
    if (reason === 'init') return;
    render();
    if (reason === 'books' || reason === 'appearance') queueCloudSave();
    if (reason === 'cloud' || reason === 'ranking') updateSqlRankingStatus();
  });

  bindAppearance(() => render());
  bindRenderActions();
  bindShell();
  bindAccount();
  bindImportActions();

  commit((d) => {
    d.appearance = loadAppearance();
  }, 'init');
  applyAppearance();
  const loaded = await loadBooks();
  commit((d) => { d.books = loaded; }, 'init');
  render();

  await ensureSupabaseSDK();
  await initCloud();
}

void bootstrap();
