const { getParticipantOrderKey } = require('./collectionOrder');

function groupCollectionsByParticipant(collections) {
  const groups = new Map();

  collections.forEach((collection) => {
    const key = getParticipantOrderKey(collection.participant);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        participant: collection.participant ?? {},
        collections: [],
      };
      groups.set(key, group);
    } else if (!group.participant.name && collection.participant?.name) {
      group.participant = collection.participant;
    }
    group.collections.push(collection);
  });

  return [...groups.values()]
    .map((group) => ({
      ...group,
      collections: group.collections
        .slice()
        .sort(
          (left, right) =>
            new Date(right.timestamp).getTime() -
            new Date(left.timestamp).getTime()
        ),
    }))
    .sort((left, right) =>
      String(left.participant?.name ?? '').localeCompare(
        String(right.participant?.name ?? '')
      )
    );
}

function replaceParticipantInCollections(collections, participantKey, participant) {
  let matchCount = 0;
  const updatedCollections = collections.map((collection) => {
    if (getParticipantOrderKey(collection.participant) !== participantKey) {
      return collection;
    }

    matchCount += 1;
    const posturalId = String(participant.posturalId ?? '').trim();
    const updatedId =
      collection.protocol === 'postural'
        ? posturalId || collection.participant?.id
        : getParticipantOrderKey(participant);
    return {
      ...collection,
      participant: {
        ...collection.participant,
        name: participant.name,
        documentId: participant.documentId,
        ...(updatedId ? { id: updatedId } : {}),
      },
    };
  });

  if (matchCount === 0) {
    throw new Error('O indivíduo selecionado não foi encontrado no histórico.');
  }

  return updatedCollections;
}

module.exports = {
  groupCollectionsByParticipant,
  replaceParticipantInCollections,
};
