import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';
import {
  GLOBAL_COLLECTION_HEADERS,
  getGlobalCollectionRows,
  buildGlobalCollectionsCsv,
} from './globalCollectionRows';

export async function exportGlobalCollections(
  format,
  collections,
  scope = 'global'
) {
  if (collections.length === 0) {
    throw new Error('Não há coletas salvas para exportar.');
  }
  if (!FileSystem.cacheDirectory) {
    throw new Error('Não foi possível acessar o armazenamento temporário.');
  }
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('O compartilhamento não está disponível neste dispositivo.');
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const isParticipantExport = scope === 'participant';
  const filePrefix = isParticipantExport
    ? 'coletas-individuo'
    : 'coletas-consolidadas';
  const exportLabel = isParticipantExport
    ? 'coletas do indivíduo'
    : 'todas as coletas';
  const fileUri = `${FileSystem.cacheDirectory}${filePrefix}-${timestamp}.${format}`;
  if (format === 'csv') {
    await FileSystem.writeAsStringAsync(
      fileUri,
      `\uFEFF${buildGlobalCollectionsCsv(collections)}`,
      { encoding: FileSystem.EncodingType.UTF8 }
    );
    await Sharing.shareAsync(fileUri, {
      mimeType: 'text/csv',
      dialogTitle: `Exportar ${exportLabel} CSV`,
      UTI: 'public.comma-separated-values-text',
    });
    return;
  }

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.aoa_to_sheet([
    GLOBAL_COLLECTION_HEADERS,
    ...getGlobalCollectionRows(collections),
  ]);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Coletas');
  const base64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' });
  await FileSystem.writeAsStringAsync(fileUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  await Sharing.shareAsync(fileUri, {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    dialogTitle: `Exportar ${exportLabel} XLSX`,
    UTI: 'org.openxmlformats.spreadsheetml.sheet',
  });
}
