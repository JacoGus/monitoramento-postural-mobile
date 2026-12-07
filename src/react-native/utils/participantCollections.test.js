const assert = require('node:assert/strict');
const test = require('node:test');
const {
  groupCollectionsByParticipant,
  replaceParticipantInCollections,
} = require('./participantCollections');

test('groups cervical and postural collections by shared participant identity', () => {
  const collections = [
    {
      id: 'cervical-1',
      protocol: 'cervical',
      participant: {
        id: 'document:rg-1',
        name: 'Ana Silva',
        documentId: 'RG-1',
      },
    },
    {
      id: 'postural-1',
      protocol: 'postural',
      participant: {
        id: 'P001',
        name: 'Ana Silva',
        documentId: ' rg-1 ',
      },
    },
    {
      id: 'cervical-2',
      participant: { name: 'Bruno Silva', documentId: '' },
    },
  ];

  const groups = groupCollectionsByParticipant(collections);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.map((group) => group.collections.map(({ id }) => id)),
    [['cervical-1', 'postural-1'], ['cervical-2']]
  );
});

test('updates participant metadata across protocols without changing readings or postural fields', () => {
  const collections = [
    {
      id: 'cervical-1',
      protocol: 'cervical',
      participant: { name: 'Ana', documentId: 'RG-1' },
      readings: [{ elapsedMs: 50, x: 1 }],
    },
    {
      id: 'postural-1',
      protocol: 'postural',
      participant: {
        id: 'P001',
        name: 'Ana',
        documentId: 'RG-1',
        age: 70,
      },
      readings: [{ elapsedMs: 50, gyroX: 2 }],
    },
  ];

  const updated = replaceParticipantInCollections(
    collections,
    'document:rg-1',
    { name: 'Ana Silva', documentId: 'RG-1', posturalId: 'P002' }
  );

  assert.deepEqual(
    updated.map(({ participant }) => [
      participant.name,
      participant.documentId,
    ]),
    [
      ['Ana Silva', 'RG-1'],
      ['Ana Silva', 'RG-1'],
    ]
  );
  assert.equal(updated[1].participant.id, 'P002');
  assert.equal(updated[0].participant.id, 'document:rg-1');
  assert.equal(updated[1].participant.age, 70);
  assert.deepEqual(updated[0].readings, collections[0].readings);
  assert.deepEqual(updated[1].readings, collections[1].readings);
});
