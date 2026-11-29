import { nativeFilePart } from '../../lib/file-part';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { AdminShell } from '../../components/admin/AdminShell';
import { Button, Card, ErrorNote, Pill, SectionTitle, SuccessNote, T } from '../../components/ui';
import { fetchText, shareText } from '../../lib/admin-files';
import type { ImportResult } from '../../lib/admin-types';
import { upload, errorText } from '../../lib/api';
import { queryClient } from '../../lib/query';
import { useTheme } from '../../lib/theme';

type FileKey = 'paradas' | 'linhas' | 'linha_paradas';
type Picked = { name: string; uri: string; file?: Blob };
const FILES: { key: FileKey; label: string; cols: string }[] = [
  { key: 'paradas', label: 'Paradas', cols: 'codigo;nome;lat;lng;zona' },
  { key: 'linhas', label: 'Linhas', cols: 'numero;nome;origem;destino;tipo_servico;cor;primeira_saida;ultima_saida;intervalo_min;status' },
  { key: 'linha_paradas', label: 'Trajetos', cols: 'numero_linha;codigo_parada;ordem;minutos_desde_inicio' },
];
const PAGE = 20;

/** US34 — importação CSV: baixar modelos, escolher arquivos, pré-visualizar (resumo + erros) e confirmar. Tudo ou nada. */
export default function AdminImport() {
  const theme = useTheme();
  const [files, setFiles] = useState<Partial<Record<FileKey, Picked>>>({});
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const pick = async (k: FileKey) => {
    setError(null);
    const DocumentPicker = await import('expo-document-picker');
    const r = await DocumentPicker.getDocumentAsync({
      type: ['text/csv', 'text/comma-separated-values', 'text/plain', 'application/vnd.ms-excel'],
      copyToCacheDirectory: true,
    });
    const a = r.canceled ? null : r.assets[0];
    if (!a) return;
    if ((a.size ?? 0) > 2 * 1024 * 1024) return setError('Cada arquivo pode ter no máximo 2 MB');
    setFiles((f) => ({ ...f, [k]: { name: a.name, uri: a.uri, file: (a as { file?: Blob }).file } }));
    setPreview(null);
  };

  const form = async () => {
    const fd = new FormData();
    for (const [k, f] of Object.entries(files) as [FileKey, Picked][]) {
      if (Platform.OS === 'web' && f.file) fd.append(k, f.file, f.name);
      else fd.append(k, await nativeFilePart(f.uri));
    }
    return fd;
  };

  const run = async (apply: boolean) => {
    setBusy(apply ? 'apply' : 'preview');
    setError(null);
    setDone(null);
    try {
      const r = await upload<ImportResult>(`/admin/import/csv?dryRun=${apply ? 0 : 1}`, await form());
      if (apply) {
        setDone('Importação concluída. A rede foi atualizada e o app dos usuários recebe as mudanças.');
        setFiles({});
        setPreview(null);
        await queryClient.invalidateQueries();
      } else {
        setPreview(r);
        setPage(0);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const template = async (k: FileKey) => {
    try {
      await shareText(`${k}.csv`, await fetchText(`/admin/import/templates/${k}.csv`), 'text/csv');
    } catch (e) {
      setError(errorText(e));
    }
  };

  const errs = preview?.errors ?? [];
  const pages = Math.max(1, Math.ceil(errs.length / PAGE));
  return (
    <AdminShell title="Importar CSV" subtitle="Paradas, linhas e trajetos em lote">
      <T v="small" style={{ marginBottom: 10 }}>
        Separador “;” ou “,”, UTF-8 (com ou sem BOM), cabeçalho obrigatório, até 5.000 linhas por arquivo. A importação é tudo ou nada: com
        qualquer erro, nada é gravado.
      </T>
      {FILES.map((f) => (
        <Card key={f.key} style={{ marginBottom: 8, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <T v="h3" style={{ flex: 1 }}>
              {f.label} ({f.key}.csv)
            </T>
            <Button title="Modelo" icon="download" variant="ghost" onPress={() => void template(f.key)} />
            <Button title={files[f.key] ? 'Trocar' : 'Escolher'} icon="upload" variant="secondary" onPress={() => void pick(f.key)} />
          </View>
          <T v="caption" numberOfLines={2}>
            {files[f.key] ? `Selecionado: ${files[f.key]!.name}` : f.cols}
          </T>
        </Card>
      ))}
      {error && <ErrorNote message={error} />}
      {done && <SuccessNote message={done} />}
      <Button
        title="Pré-visualizar"
        icon="eye"
        onPress={() => void run(false)}
        loading={busy === 'preview'}
        disabled={!Object.keys(files).length}
        style={{ marginTop: 6 }}
      />

      {preview && (
        <>
          <SectionTitle>Resumo</SectionTitle>
          <Card style={{ gap: 4 }}>
            <T v="body">
              Paradas: {preview.summary.paradas.criar} novas · {preview.summary.paradas.atualizar} alteradas ·{' '}
              {preview.summary.paradas.inalterado} iguais
            </T>
            <T v="body">
              Linhas: {preview.summary.linhas.criar} novas · {preview.summary.linhas.atualizar} alteradas ·{' '}
              {preview.summary.linhas.inalterado} iguais
            </T>
            <T v="body">Trajetos substituídos: {preview.summary.trajetos}</T>
            <Pill
              label={preview.totalErrors ? `${preview.totalErrors} erro(s)` : 'Sem erros'}
              tone={preview.totalErrors ? 'red' : 'green'}
            />
          </Card>
          {errs.length > 0 && (
            <>
              <SectionTitle>Erros</SectionTitle>
              <Card style={{ gap: 6 }}>
                {errs.slice(page * PAGE, page * PAGE + PAGE).map((e, i) => (
                  <T key={i} v="small" color={theme.colors.redDeep}>
                    {e.arquivo}.csv, linha {e.linha}
                    {e.campo ? `, ${e.campo}` : ''}: {e.mensagem}
                  </T>
                ))}
                {pages > 1 && (
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }}>
                    <Button title="Anterior" variant="ghost" disabled={page === 0} onPress={() => setPage(page - 1)} />
                    <T v="caption">
                      {page + 1}/{pages}
                    </T>
                    <Button title="Próxima" variant="ghost" disabled={page >= pages - 1} onPress={() => setPage(page + 1)} />
                  </View>
                )}
              </Card>
            </>
          )}
          <Button
            title="Confirmar importação"
            icon="check"
            variant="success"
            onPress={() => void run(true)}
            loading={busy === 'apply'}
            disabled={preview.totalErrors > 0}
            style={{ marginTop: 12 }}
          />
        </>
      )}
    </AdminShell>
  );
}
