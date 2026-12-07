const assert = require('node:assert/strict');
const test = require('node:test');
const {
  getNextCollectionOrderNumber,
  migrateCollectionOrderNumbers,
  moveParticipantOrderCounter,
} = require('./collectionOrder');

test('migrates older collections in timestamp order without changing their data', () => {
  const collections = [
    {
      id: 'later',
      timestamp: '2026-02-02T00:00:00.000Z',
      participant: { name: 'Ana', documentId: 'ID-1' },
      readings: [{ elapsedMs: 20 }],
    },
    {
      id: 'earlier',
      timestamp: '2026-02-01T00:00:00.000Z',
      participant: { name: 'Ana', documentId: 'ID-1' },
      readings: [{ elapsedMs: 10 }],
    },
  ];

  const migrated = migrateCollectionOrderNumbers(collections);
  assert.deepEqual(
    migrated.collections.map(({ id, orderNumber }) => [id, orderNumber]),
    [
      ['later', 2],
      ['earlier', 1],
    ]
  );
  assert.deepEqual(migrated.collections[0].readings, collections[0].readings);
  assert.equal(getNextCollectionOrderNumber(
    migrated.collections,
    migrated.counters,
    { name: 'Renamed', documentId: 'ID-1' }
  ), 3);
});

test('keeps order counters after old collections are deleted and isolates participants', () => {
  assert.equal(
    getNextCollectionOrderNumber([], { 'document:id-1': 8 }, {
      name: 'Ana',
      documentId: 'ID-1',
    }),
    9
  );
  assert.equal(
    getNextCollectionOrderNumber([], {}, {
      name: 'Ana',
      documentId: 'ID-2',
    }),
    1
  );
});

test('preserves the next collection order when participant identity changes', () => {
  const counters = moveParticipantOrderCounter(
    { 'document:old-id': 5, 'document:new-id': 2 },
    'document:old-id',
    'document:new-id',
    4
  );

  assert.deepEqual(counters, { 'document:new-id': 5 });
  assert.equal(
    getNextCollectionOrderNumber([], counters, {
      name: 'Ana Silva',
      documentId: 'NEW-ID',
    }),
    6
  );
});
