const GLOBAL_COLLECTION_HEADERS = [
  'Nome do Individuo',
  'CPF/RG',
  'Tipo de teste',
  'Tipo de coleta',
  'Data/hora da coleta',
  'Tempo configurado (s)',
  'Tempo (ms)',
  'Giroscópio X (rad/s)',
  'Giroscópio Y (rad/s)',
  'Giroscópio Z (rad/s)',
  'Fase',
  'ID da Coleta / Ordem',
  'Protocolo',
  'Condição',
  'Frequência solicitada (Hz)',
  'Frequência efetiva (Hz)',
  'Frequência do acelerômetro (Hz)',
  'Frequência do giroscópio (Hz)',
  'Posição do aparelho',
  'Mapeamento ML/AP/vertical',
  'Tipo de amostra',
  'Sensor nativo',
  'Unidade nativa',
  'Timestamp nativo (ms)',
  'Eixo X nativo',
  'Eixo Y nativo',
  'Eixo Z nativo',
  'Timestamp sensor (ms)',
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

const getCollectionTypeLabel = (collection) =>
  collection.collectionType === 'padrao' ? 'Padrão' : 'Avaliação';

const getPosturalMetadata = (collection) => [
  collection.protocol ?? 'cervical',
  collection.condition === 'custom'
    ? collection.customCondition ?? collection.testType ?? ''
    : collection.testType ?? '',
  collection.requestedSamplingHz ?? '',
  collection.effectiveSamplingHz ?? '',
  collection.sensorRates?.accelerometerHz ?? '',
  collection.sensorRates?.gyroscopeHz ?? '',
  collection.devicePosition ?? '',
  collection.axisMapping ? JSON.stringify(collection.axisMapping) : '',
];

const getPosturalSampleValues = (sample, sampleType = 'Sincronizada') => [
  sampleType,
  '',
  '',
  '',
  '',
  '',
  '',
  sample.timestampMs ?? '',
  sample.accelerometerTimestampMs ?? '',
  sample.gyroscopeTimestampMs ?? '',
  sample.accelerometerSourceStartMs ?? '',
  sample.accelerometerSourceEndMs ?? '',
  sample.gyroscopeSourceStartMs ?? '',
  sample.gyroscopeSourceEndMs ?? '',
  sample.interpolated ?? '',
  sample.accXRaw ?? '',
  sample.accYRaw ?? '',
  sample.accZRaw ?? '',
  sample.accXLinear ?? '',
  sample.accYLinear ?? '',
  sample.accZLinear ?? '',
  sample.quaternionW ?? '',
  sample.quaternionX ?? '',
  sample.quaternionY ?? '',
  sample.quaternionZ ?? '',
  sample.accMLRaw ?? '',
  sample.accAPRaw ?? '',
  sample.accVerticalRaw ?? '',
  sample.accML ?? '',
  sample.accAP ?? '',
  sample.accVertical ?? '',
  sample.gyroML ?? '',
  sample.gyroAP ?? '',
  sample.gyroVertical ?? '',
];

const getCommonValues = (collection, elapsedMs, gyroX, gyroY, gyroZ, phase) => [
  collection.participant?.name ?? '',
  collection.participant?.documentId ?? '',
  collection.testType ?? '',
  getCollectionTypeLabel(collection),
  collection.timestamp ?? '',
  collection.durationSeconds ?? '',
  elapsedMs ?? '',
  gyroX ?? '',
  gyroY ?? '',
  gyroZ ?? '',
  phase,
  `${collection.id ?? ''}${Number.isInteger(collection.orderNumber) ? ` / ${collection.orderNumber}` : ''}`,
  ...getPosturalMetadata(collection),
];

function getGlobalCollectionRows(collections) {
  return collections.flatMap((collection) => {
    const readings = Array.isArray(collection.readings)
      ? collection.readings
      : [];
    const synchronizedRows = readings.map((reading) => {
      const phase = reading.phase
        ? reading.phase === 'Estatico' || reading.phase === 'Estático'
          ? 'Estático'
          : 'Dinâmico'
        : collection.protocol === 'postural'
          ? 'Não se aplica (equilíbrio estático)'
          : '';
      return [
        ...getCommonValues(
          collection,
          reading.elapsedMs,
          reading.x ?? reading.gyroX,
          reading.y ?? reading.gyroY,
          reading.z ?? reading.gyroZ,
          phase
        ),
        ...(collection.protocol === 'postural'
          ? getPosturalSampleValues(reading)
          : ['Sincronizada', ...Array(33).fill('')]),
      ];
    });

    if (collection.protocol !== 'postural') return synchronizedRows;

    const nativeReadings = Array.isArray(collection.sensorReadings)
      ? collection.sensorReadings
          .slice()
          .sort((left, right) => left.timestampMs - right.timestampMs)
      : [];
    if (nativeReadings.length === 0) return synchronizedRows;
    const firstNativeTimestamp = nativeReadings.reduce(
      (first, sample) =>
        Number.isFinite(sample.timestampMs)
          ? Math.min(first, sample.timestampMs)
          : first,
      Infinity
    );
    const nativeRows = nativeReadings.map((sample) => {
      const isGyroscope = sample.sensor === 'gyroscope';
      const elapsedMs = Number.isFinite(firstNativeTimestamp) &&
        Number.isFinite(sample.timestampMs)
        ? sample.timestampMs - firstNativeTimestamp
        : '';
      const sensorValues = [
        'Nativa',
        sample.sensor ?? '',
        sample.units ?? '',
        sample.timestampMs ?? '',
        sample.x ?? '',
        sample.y ?? '',
        sample.z ?? '',
        ...Array(27).fill(''),
      ];
      return [
        ...getCommonValues(
          collection,
          elapsedMs,
          isGyroscope ? sample.x : '',
          isGyroscope ? sample.y : '',
          isGyroscope ? sample.z : '',
          'Não se aplica (amostra nativa)'
        ),
        ...sensorValues,
      ];
    });
    return [...synchronizedRows, ...nativeRows];
  });
}

const escapeCsvCell = (value) => {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[\t\r ]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
};

function buildGlobalCollectionsCsv(collections) {
  return [
    GLOBAL_COLLECTION_HEADERS,
    ...getGlobalCollectionRows(collections),
  ]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
}

module.exports = {
  GLOBAL_COLLECTION_HEADERS,
  getGlobalCollectionRows,
  buildGlobalCollectionsCsv,
};
