import { Platform } from 'react-native';
import { fetchAuthed } from './api';

/**
 * RQ-ADM-MOBILE (6, 8) — salvar/compartilhar arquivos do painel: no Android grava no cache do app e abre a folha de
 * compartilhamento; no navegador baixa (Blob) ou abre a página de impressão.
 */
export async function shareText(fileName: string, content: string, mime: string): Promise<void> {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return;
  }
  const { File, Paths } = await import('expo-file-system');
  const Sharing = await import('expo-sharing');
  const f = new File(Paths.cache, fileName);
  if (f.exists) f.delete();
  f.create();
  f.write(content);
  await Sharing.shareAsync(f.uri, { mimeType: mime, dialogTitle: fileName });
}

/** PNG em data URL (QR do ponto) → compartilhar no celular; baixar no navegador. */
export async function shareDataUrl(fileName: string, dataUrl: string): Promise<void> {
  const base64 = dataUrl.split(',')[1] ?? '';
  if (Platform.OS === 'web') {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    a.click();
    return;
  }
  const { File, Paths } = await import('expo-file-system');
  const Sharing = await import('expo-sharing');
  const f = new File(Paths.cache, fileName);
  if (f.exists) f.delete();
  f.create();
  f.write(base64, { encoding: 'base64' });
  await Sharing.shareAsync(f.uri, { mimeType: 'image/png', dialogTitle: fileName });
}

/** Baixa um recurso autenticado do painel como texto (CSV, HTML da folha de QR). */
export async function fetchText(path: string): Promise<string> {
  return (await fetchAuthed(path)).text();
}

/** Abre HTML (folha de QR para imprimir) numa aba nova no navegador; no celular, compartilha o arquivo. */
export async function openPrintable(fileName: string, html: string): Promise<void> {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  await shareText(fileName, html, 'text/html');
}

/** Nome padrão do relatório exportado: relatorio-uso-AAAA-MM-DD.csv */
export const reportFileName = (kind: 'uso' | 'avaliacoes', date: Date, ext: 'csv' | 'json') =>
  `relatorio-${kind}-${date.toISOString().slice(0, 10)}.${ext}`;
