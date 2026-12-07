const getParticipantOrderKey = (participant = {}) => {
  const documentId = String(participant.documentId ?? '').trim().toLocaleLowerCase();
  if (documentId) return `document:${documentId}`;

  const name = String(participant.name ?? '').trim().toLocaleLowerCase();
  if (name) return `name:${name}`;

  const id = String(participant.id ?? '').trim();
  return id ? `id:${id}` : 'unknown';
};

const getNextCollectionOrderNumber = (collections, counters, participant) => {
  const participantKey = getParticipantOrderKey(participant);
  const matchingCollections = collections.filter(
    (collection) =>
      getParticipantOrderKey(collection.participant) === participantKey
  );
  const highestRecordedOrder = matchingCollections.reduce(
    (highest, collection) =>
      Math.max(
        highest,
        Number.isInteger(collection.orderNumber) ? collection.orderNumber : 0
      ),
    0
  );
  const storedCounter = Number.isInteger(counters[participantKey])
    ? counters[participantKey]
    : 0;
  return Math.max(
    storedCounter,
    highestRecordedOrder,
    matchingCollections.length
  ) + 1;
};

const migrateCollectionOrderNumbers = (collections, initialCounters = {}) => {
  const highestByParticipant = new Map();
  const orderedCollections = collections
    .map((collection, index) => ({ collection, index }))
    .sort(
      (left, right) =>
        new Date(left.collection.timestamp).getTime() -
          new Date(right.collection.timestamp).getTime() ||
        left.index - right.index
    );
  const updatedByIndex = new Map();
  orderedCollections.forEach(({ collection, index }) => {
    const participantKey = getParticipantOrderKey(collection.participant);
    const currentHighest = highestByParticipant.get(participantKey) ?? 0;
    const orderNumber = Number.isInteger(collection.orderNumber)
      ? collection.orderNumber
      : currentHighest + 1;
    highestByParticipant.set(
      participantKey,
      Math.max(currentHighest, orderNumber)
    );
    if (!Number.isInteger(collection.orderNumber)) {
      updatedByIndex.set(index, { ...collection, orderNumber });
    }
  });

  const migratedCollections = collections.map(
    (collection, index) => updatedByIndex.get(index) ?? collection
  );
  const counters = { ...initialCounters };
  highestByParticipant.forEach((orderNumber, participantKey) => {
    counters[participantKey] = Math.max(
      Number.isInteger(counters[participantKey]) ? counters[participantKey] : 0,
      orderNumber
    );
  });
  return { collections: migratedCollections, counters };
};

const moveParticipantOrderCounter = (
  counters,
  previousParticipantKey,
  nextParticipantKey,
  highestRecordedOrder
) => {
  if (previousParticipantKey === nextParticipantKey) return { ...counters };

  const updatedCounters = { ...counters };
  updatedCounters[nextParticipantKey] = Math.max(
    Number.isInteger(counters[previousParticipantKey])
      ? counters[previousParticipantKey]
      : 0,
    Number.isInteger(counters[nextParticipantKey])
      ? counters[nextParticipantKey]
      : 0,
    Number.isInteger(highestRecordedOrder) ? highestRecordedOrder : 0
  );
  delete updatedCounters[previousParticipantKey];
  return updatedCounters;
};

module.exports = {
  getParticipantOrderKey,
  getNextCollectionOrderNumber,
  migrateCollectionOrderNumbers,
  moveParticipantOrderCounter,
};
