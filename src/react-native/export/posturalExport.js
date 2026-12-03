import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';

const SERIES_HEADERS = [
  'Timestamp sensor (ms)',
  'Tempo ativo (ms)',
  'Timestamp acelerômetro (ms)',
  'Timestamp giroscópio (ms)',
  'Acelerômetro origem início (ms)',
  'Acelerômetro origem fim (ms)',
  'Giroscópio origem início (ms)',
  'Giroscópio origem fim (ms)',
  'Interpolado',
  'Aceleração com gravidade X alinhada (m/s²)',
  'Aceleração com gravidade Y alinhada (m/s²)',
  'Aceleração com gravidade Z alinhada (m/s²)',
  'Aceleração linear X (m/s²)',
  'Aceleração linear Y (m/s²)',
  'Aceleração linear Z (m/s²)',
  'Giroscópio X (rad/s)',
  'Giroscópio Y (rad/s)',
  'Giroscópio Z (rad/s)',
  'Quaternion W',
  'Quaternion X',
  'Quaternion Y',
  'Quaternion Z',
  'Aceleração bruta ML (m/s²)',
  'Aceleração bruta AP (m/s²)',
  'Aceleração bruta vertical (m/s²)',
  'Aceleração linear ML (m/s²)',
  'Aceleração linear AP (m/s²)',
  'Aceleração linear vertical (m/s²)',
  'Giroscópio ML (rad/s)',
  'Giroscópio AP (rad/s)',
  'Giroscópio vertical (rad/s)',
];
const RAW_SENSOR_HEADERS = [
  'Sensor',
  'Timestamp nativo (ms)',
  'Eixo X',
  'Eixo Y',
  'Eixo Z',
  'Unidade',
];

const seriesValues = (sample) => [
  sample.timestampMs,
  sample.elapsedMs,
  sample.accelerometerTimestampMs,
  sample.gyroscopeTimestampMs,
  sample.accelerometerSourceStartMs,
  sample.accelerometerSourceEndMs,
  sample.gyroscopeSourceStartMs,
  sample.gyroscopeSourceEndMs,
  sample.interpolated,
  sample.accXRaw,
  sample.accYRaw,
  sample.accZRaw,
  sample.accXLinear,
  sample.accYLinear,
  sample.accZLinear,
  sample.gyroX,
  sample.gyroY,
  sample.gyroZ,
  sample.quaternionW,
  sample.quaternionX,
  sample.quaternionY,
  sample.quaternionZ,
  sample.accMLRaw,
  sample.accAPRaw,
  sample.accVerticalRaw,
  sample.accML,
  sample.accAP,
  sample.accVertical,
  sample.gyroML,
  sample.gyroAP,
  sample.gyroVertical,
];

const conditionLabels = {
  'eyes-open': 'Olhos abertos (base estável)',
  'eyes-open-dual-task': 'Olhos abertos com dupla tarefa',
  'eyes-closed': 'Olhos fechados',
  'eyes-closed-dual-task': 'Olhos fechados com dupla tarefa',
  'semi-tandem': 'Semi-tandem',
  tandem: 'Tandem',
  'single-leg': 'Apoio unipodal',
  custom: 'Personalizada',
};

const getMetadataRows = (collection) => [
  ['Participante (código)', collection.participant.id],
  ['Idade', collection.participant.age ?? ''],
  ['Gênero', collection.participant.gender || ''],
  ['Histórico de quedas', collection.participant.fallsHistory || ''],
  ['Escore PPA', collection.participant.ppaScore ?? ''],
  ['Observações', collection.participant.observations || ''],
  [
    'Condição',
    collection.condition === 'custom'
      ? collection.customCondition
      : conditionLabels[collection.condition],
  ],
  ['Duração realizada (s)', collection.metrics.durationSeconds],
  ['Frequência solicitada (Hz)', collection.requestedSamplingHz],
  ['Frequência efetiva (Hz)', collection.effectiveSamplingHz ?? ''],
  ['Frequência efetiva do acelerômetro (Hz)', collection.sensorRates?.accelerometerHz ?? ''],
  ['Frequência efetiva do giroscópio (Hz)', collection.sensorRates?.gyroscopeHz ?? ''],
  ['Alerta de movimento brusco', collection.artifactDetected ? 'Sim' : 'Não'],
  ['Posição do aparelho', collection.devicePosition],
  ['Mapeamento ML/AP/Vertical', JSON.stringify(collection.axisMapping)],
  ['Fonte de aceleração linear', collection.accelerationSource],
  ['Data/hora', collection.timestamp],
  ['Recorte inicial/final (s)', `${collection.metrics.excludedStartSeconds}/${collection.metrics.excludedEndSeconds}`],
  ['Leituras completas/analisadas', `${collection.metrics.fullSampleCount}/${collection.metrics.analyzedSampleCount}`],
  ['Amostras nativas exportadas', collection.sensorReadings?.length ?? 0],
];

const getMetricRows = (collection) => {
  const rows = [
    ['Métrica', 'ML', 'AP', 'Vertical'],
    ['Média (m/s²)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].mean)],
    ['Média absoluta (m/s²)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].meanAbsolute)],
    ['Desvio-padrão (m/s²)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].standardDeviation)],
    ['RMS (m/s²)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].rms)],
    ['Pico a pico (m/s²)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].peakToPeak)],
    ['Pico absoluto (m/s²)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].peakAbsolute)],
    ['Pico assinado (m/s²)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].peakSigned)],
    ['Instante do pico (s)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].peakElapsedMs / 1000)],
    ['Pico absoluto (g)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].peakG)],
    ['Pico absoluto (% g)', ...['ml', 'ap', 'vertical'].map((axis) => collection.metrics.axes[axis].peakPercentG)],
    ['Jerk médio da magnitude (m/s³)', collection.metrics.jerkMeanMagnitude],
  ];
  return rows;
};

const escapeCsvCell = (value) => {
  const text = String(value ?? '');
  const safeText =
    typeof value === 'string' && /^[\t\r ]*[=+\-@]/.test(text)
      ? `'${text}`
      : text;
  return `"${safeText.replace(/"/g, '""')}"`;
};

const timestampForFilename = () => new Date().toISOString().replace(/[:.]/g, '-');

async function shareFile(fileUri, mimeType, uti, title) {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('O compartilhamento não está disponível neste dispositivo.');
  }
  await Sharing.shareAsync(fileUri, { mimeType, UTI: uti, dialogTitle: title });
}

/**
 * Compartilha metadados, métricas da janela analisada e séries completas:
 * amostras nativas e leituras sincronizadas.
 *
 * @param {'xlsx' | 'csv'} format
 * @param {import('../types/assessment').PosturalCollection} collection
 */
export async function exportPosturalCollection(format, collection) {
  if (!FileSystem.cacheDirectory) {
    throw new Error('Não foi possível acessar o armazenamento temporário.');
  }
  if (!Array.isArray(collection.readings) || !collection.metrics) {
    throw new Error('A avaliação não contém leituras e métricas exportáveis.');
  }

  const filename = `avaliacao-postural-${timestampForFilename()}.${format}`;
  const fileUri = `${FileSystem.cacheDirectory}${filename}`;
  const metadataRows = getMetadataRows(collection);
  const metricRows = getMetricRows(collection);

  if (format === 'csv') {
    const rawSensorReadings = (collection.sensorReadings ?? [])
      .slice()
      .sort((left, right) => left.timestampMs - right.timestampMs);
    const csvRows = [
      ['Metadados'],
      ['Campo', 'Valor'],
      ...metadataRows,
      [],
      ['Métricas (janela analisada)'],
      ...metricRows,
      [],
      ['Amostras nativas sem interpolação'],
      RAW_SENSOR_HEADERS,
      ...rawSensorReadings.map((sample) => [
        sample.sensor,
        sample.timestampMs,
        sample.x,
        sample.y,
        sample.z,
        sample.units,
      ]),
      [],
      ['Série temporal sincronizada; dados completos'],
      SERIES_HEADERS,
      ...collection.readings.map(seriesValues),
    ];
    const csv = csvRows
      .map((row) => row.map(escapeCsvCell).join(','))
      .join('\r\n');
    await FileSystem.writeAsStringAsync(fileUri, `\uFEFF${csv}`, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    await shareFile(fileUri, 'text/csv', 'public.comma-separated-values-text', 'Compartilhar avaliação postural CSV');
    return;
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      RAW_SENSOR_HEADERS,
      ...(collection.sensorReadings ?? [])
        .slice()
        .sort((left, right) => left.timestampMs - right.timestampMs)
        .map((sample) => [
          sample.sensor,
          sample.timestampMs,
          sample.x,
          sample.y,
          sample.z,
          sample.units,
        ]),
    ]),
    'Sensores brutos'
  );
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ['Metadados'],
      ['Campo', 'Valor'],
      ...metadataRows,
      [],
      ['Métricas (janela analisada)'],
      ...metricRows,
    ]),
    'Resumo'
  );
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      SERIES_HEADERS,
      ...collection.readings.map(seriesValues),
    ]),
    'Série temporal'
  );

  const base64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' });
  await FileSystem.writeAsStringAsync(fileUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  await shareFile(
    fileUri,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'org.openxmlformats.spreadsheetml.sheet',
    'Compartilhar avaliação postural'
  );
}
