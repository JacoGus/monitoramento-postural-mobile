const assert = require('node:assert/strict');
const test = require('node:test');
const {
  GLOBAL_COLLECTION_HEADERS,
  getGlobalCollectionRows,
  buildGlobalCollectionsCsv,
} = require('./globalCollectionRows');

test('exports every cervical reading with the required columns and collection order', () => {
  const rows = getGlobalCollectionRows([
    {
      id: 'legacy-1',
      orderNumber: 3,
      timestamp: '2026-12-06T12:00:00.000Z',
      participant: { name: 'Ana', documentId: '123' },
      testType: 'Olhos abertos',
      collectionType: 'padrao',
      durationSeconds: 30,
      readings: [
        { elapsedMs: 50, x: 0.1, y: 0.2, z: 0.3, phase: 'Estatico' },
      ],
    },
  ]);

  assert.deepEqual(rows[0].slice(0, 12), [
    'Ana',
    '123',
    'Olhos abertos',
    'Padrão',
    '2026-12-06T12:00:00.000Z',
    30,
    50,
    0.1,
    0.2,
    0.3,
    'Estático',
    'legacy-1 / 3',
  ]);
  assert.equal(rows[0].length, GLOBAL_COLLECTION_HEADERS.length);
  assert.deepEqual(GLOBAL_COLLECTION_HEADERS.slice(0, 11), [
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
  ]);
});

test('includes postural samples and protects spreadsheet formula-like CSV text', () => {
  const collections = [
    {
      id: 'postural-1',
      protocol: 'postural',
      orderNumber: 2,
      participant: { name: '=Ana', documentId: '' },
      testType: 'Olhos fechados',
      collectionType: 'avaliacao',
      durationSeconds: 20,
      readings: [
        {
          timestampMs: 1100,
          elapsedMs: 100,
          accelerometerTimestampMs: 1090,
          gyroscopeTimestampMs: 1110,
          accelerometerSourceStartMs: 1080,
          accelerometerSourceEndMs: 1095,
          gyroscopeSourceStartMs: 1100,
          gyroscopeSourceEndMs: 1120,
          interpolated: true,
          accXRaw: 1,
          accXLinear: 0.1,
          gyroX: 1,
          gyroY: 2,
          gyroZ: 3,
          quaternionW: 1,
          accMLRaw: 2,
          accML: 0.2,
          gyroML: 3,
        },
      ],
      sensorReadings: [
        {
          sensor: 'gyroscope',
          timestampMs: 1000,
          x: 0.1,
          y: 0.2,
          z: 0.3,
          units: 'rad/s',
        },
        {
          sensor: 'accelerometer',
          timestampMs: 1050,
          x: 0.4,
          y: 0.5,
          z: 0.6,
          units: 'g',
        },
      ],
    },
  ];

  const rows = getGlobalCollectionRows(collections);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.length === GLOBAL_COLLECTION_HEADERS.length));
  assert.deepEqual(rows[0].slice(6, 11), [
    100,
    1,
    2,
    3,
    'Não se aplica (equilíbrio estático)',
  ]);
  assert.equal(rows[0].length, GLOBAL_COLLECTION_HEADERS.length);
  const column = (name) => GLOBAL_COLLECTION_HEADERS.indexOf(name);
  assert.equal(rows[0][column('Protocolo')], 'postural');
  assert.equal(rows[0][column('Interpolado')], true);
  assert.equal(
    rows[0][column('Aceleração linear X (m/s²)')],
    0.1
  );
  assert.equal(rows[1][column('Tipo de amostra')], 'Nativa');
  assert.equal(rows[1][column('Sensor nativo')], 'gyroscope');
  assert.equal(rows[1][column('Eixo X nativo')], 0.1);
  assert.equal(rows[1][column('Giroscópio X (rad/s)')], 0.1);
  assert.equal(rows[2][column('Sensor nativo')], 'accelerometer');
  assert.equal(rows[2][column('Unidade nativa')], 'g');
  assert.match(buildGlobalCollectionsCsv(collections), /"'=Ana"/);
});
