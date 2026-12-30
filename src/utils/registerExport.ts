import * as FileSystem from 'expo-file-system/legacy';
import { Platform, Share } from 'react-native';

export type CsvCell = string | number | boolean | null | undefined;

export function escapeCsvCell(value: CsvCell): string {
  const str = value == null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(headers: string[], rows: CsvCell[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  // UTF-8 BOM helps Excel open dates, signs, and Unicode characters properly.
  return `\uFEFF${lines.join('\r\n')}`;
}

export type ExportResult =
  | { ok: true; method: 'web' | 'saf' | 'share' }
  | { ok: false; cancelled?: boolean; error?: string };

export async function exportRegisterCsv(
  fileName: string,
  headers: string[],
  rows: CsvCell[][]
): Promise<ExportResult> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '_');
  const csvFileName = safeName.toLowerCase().endsWith('.csv') ? safeName : `${safeName}.csv`;
  const csvContent = buildCsvContent(headers, rows);

  try {
    if (Platform.OS === 'web') {
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = csvFileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      return { ok: true, method: 'web' };
    }

    const baseName = csvFileName.replace(/\.csv$/i, '');

    if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
      try {
        const perm = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (perm.granted && perm.directoryUri) {
          const destUri = await FileSystem.StorageAccessFramework.createFileAsync(
            perm.directoryUri,
            baseName,
            'text/csv'
          );
          await FileSystem.writeAsStringAsync(destUri, csvContent, {
            encoding: FileSystem.EncodingType.UTF8,
          });
          return { ok: true, method: 'saf' };
        }
      } catch (safErr) {
        console.warn('SAF CSV export failed, falling back to Share:', safErr);
      }
    }

    const targetDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? '';
    const localUri = `${targetDir}${csvFileName}`;
    await FileSystem.writeAsStringAsync(localUri, csvContent, {
      encoding: FileSystem.EncodingType.UTF8,
    });

    const shareRes = await Share.share({
      title: csvFileName,
      url: localUri,
      message: Platform.OS === 'android' ? csvContent : undefined,
    });

    if (shareRes.action === Share.dismissedAction) {
      return { ok: false, cancelled: true };
    }
    return { ok: true, method: 'share' };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Could not export register.',
    };
  }
}
