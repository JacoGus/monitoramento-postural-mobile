import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import {
  getNextCollectionOrderNumber,
  getParticipantOrderKey,
  migrateCollectionOrderNumbers,
  moveParticipantOrderCounter,
} from './collectionOrder';
import { replaceParticipantInCollections } from './participantCollections';

export const COLLECTIONS_STORAGE_KEY = '@monitoramento-postural/coletas';
export const COLLECTION_ORDER_COUNTERS_KEY =
  '@monitoramento-postural/ordens-coleta';

export async function getNextCollectionOrder(participant) {
  const [collections, serializedCounters] = await Promise.all([
    getCollectionsMetadata(),
    AsyncStorage.getItem(COLLECTION_ORDER_COUNTERS_KEY),
  ]);
  const counters = serializedCounters === null ? {} : JSON.parse(serializedCounters);
  if (!counters || typeof counters !== 'object' || Array.isArray(counters)) {
    throw new Error('O histórico de ordens de coleta está em formato inválido.');
  }

  return getNextCollectionOrderNumber(collections, counters, participant);
}

const getCollectionDataFileUri = (collectionId) => {
  if (typeof collectionId !== 'string' || collectionId.length === 0) {
    throw new Error('A avaliação postural não possui um identificador válido.');
  }
  if (!FileSystem.documentDirectory) {
    throw new Error('Não foi possível acessar o armazenamento do aplicativo.');
  }
  const safeId = collectionId.replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${FileSystem.documentDirectory}postural-${safeId}.json`;
};

const writePosturalCollectionData = async (collection) => {
  if (
    !Array.isArray(collection.readings) ||
    !Array.isArray(collection.sensorReadings)
  ) {
    throw new Error('A coleta postural não contém as séries IMU completas.');
  }

  const dataFileUri = getCollectionDataFileUri(collection.id);
  const data = JSON.stringify({
    readings: collection.readings,
    sensorReadings: collection.sensorReadings,
  });
  try {
    await FileSystem.writeAsStringAsync(dataFileUri, data, {
      encoding: FileSystem.EncodingType.UTF8,
    });
  } catch (error) {
    try {
      await FileSystem.deleteAsync(dataFileUri, { idempotent: true });
    } catch (cleanupError) {
      console.error('Falha ao remover arquivo IMU incompleto:', cleanupError);
    }
    throw error;
  }

  const { readings, sensorReadings, ...metadata } = collection;
  return {
    ...metadata,
    dataFileUri,
    readingCount: readings.length,
    sensorReadingsCount: sensorReadings.length,
  };
};

export async function getCollectionsMetadata() {
  const storedCollections = await AsyncStorage.getItem(COLLECTIONS_STORAGE_KEY);
  if (storedCollections === null) {
    return [];
  }

  const collections = JSON.parse(storedCollections);
  if (!Array.isArray(collections)) {
    throw new Error('O histórico armazenado não está em um formato válido.');
  }

  const hasLegacyPosturalData = collections.some(
    (collection) =>
      collection?.protocol === 'postural' &&
      !collection.dataFileUri &&
      Array.isArray(collection.readings) &&
      Array.isArray(collection.sensorReadings)
  );
  let migratedCollections = hasLegacyPosturalData
    ? await Promise.all(
        collections.map((collection) =>
          collection?.protocol === 'postural' &&
          !collection.dataFileUri &&
          Array.isArray(collection.readings) &&
          Array.isArray(collection.sensorReadings)
            ? writePosturalCollectionData(collection)
            : collection
        )
      )
    : collections;

  if (migratedCollections.some((collection) => !Number.isInteger(collection.orderNumber))) {
    const serializedCounters = await AsyncStorage.getItem(
      COLLECTION_ORDER_COUNTERS_KEY
    );
    const storedCounters =
      serializedCounters === null ? {} : JSON.parse(serializedCounters);
    if (
      !storedCounters ||
      typeof storedCounters !== 'object' ||
      Array.isArray(storedCounters)
    ) {
      throw new Error('O histórico de ordens de coleta está em formato inválido.');
    }
    const migratedOrderData = migrateCollectionOrderNumbers(
      migratedCollections,
      storedCounters
    );
    migratedCollections = migratedOrderData.collections;
    await AsyncStorage.setItem(
      COLLECTION_ORDER_COUNTERS_KEY,
      JSON.stringify(migratedOrderData.counters)
    );
    await AsyncStorage.setItem(
      COLLECTIONS_STORAGE_KEY,
      JSON.stringify(migratedCollections)
    );
  } else if (hasLegacyPosturalData) {
    await AsyncStorage.setItem(
      COLLECTIONS_STORAGE_KEY,
      JSON.stringify(migratedCollections)
    );
  }
  return migratedCollections;
}

const deleteCollectionDataFile = async (collection) => {
  if (!collection.dataFileUri) return;
  if (collection.dataFileUri !== getCollectionDataFileUri(collection.id)) {
    throw new Error('O caminho do arquivo de dados da avaliação é inválido.');
  }
  await FileSystem.deleteAsync(collection.dataFileUri, { idempotent: true });
};

const hydrateCollection = async (collection) => {
  if (!collection.dataFileUri) return collection;

  if (collection.dataFileUri !== getCollectionDataFileUri(collection.id)) {
    throw new Error('O caminho do arquivo de dados da avaliação é inválido.');
  }
  const serializedData = await FileSystem.readAsStringAsync(
    collection.dataFileUri,
    { encoding: FileSystem.EncodingType.UTF8 }
  );
  const data = JSON.parse(serializedData);
  if (
    !data ||
    !Array.isArray(data.readings) ||
    !Array.isArray(data.sensorReadings)
  ) {
    throw new Error('Os dados IMU armazenados não estão em um formato válido.');
  }
  return {
    ...collection,
    readings: data.readings,
    sensorReadings: data.sensorReadings,
  };
};

export async function getCollection(collectionId) {
  if (typeof collectionId !== 'string' || collectionId.length === 0) {
    throw new Error('A avaliação selecionada não possui um identificador válido.');
  }
  const collections = await getCollectionsMetadata();
  const collection = collections.find((item) => item.id === collectionId);
  if (!collection) {
    throw new Error('A avaliação selecionada não foi encontrada no histórico.');
  }
  return hydrateCollection(collection);
}

export async function getCollections() {
  const collections = await getCollectionsMetadata();
  return Promise.all(collections.map(hydrateCollection));
}

export async function saveCollection(collection) {
  const collections = await getCollectionsMetadata();
  const participantKey = getParticipantOrderKey(collection.participant);
  const serializedCounters = await AsyncStorage.getItem(
    COLLECTION_ORDER_COUNTERS_KEY
  );
  const counters =
    serializedCounters === null ? {} : JSON.parse(serializedCounters);
  if (!counters || typeof counters !== 'object' || Array.isArray(counters)) {
    throw new Error('O histórico de ordens de coleta está em formato inválido.');
  }
  const orderNumber = getNextCollectionOrderNumber(
    collections,
    counters,
    collection.participant
  );
  const collectionWithOrder = { ...collection, orderNumber };
  let storedCollection = collection;

  if (collectionWithOrder.protocol === 'postural') {
    storedCollection = await writePosturalCollectionData(collectionWithOrder);
  } else {
    storedCollection = collectionWithOrder;
  }

  const updatedCollections = [...collections, storedCollection];
  try {
    await AsyncStorage.setItem(
      COLLECTION_ORDER_COUNTERS_KEY,
      JSON.stringify({ ...counters, [participantKey]: orderNumber })
    );
    await AsyncStorage.setItem(
      COLLECTIONS_STORAGE_KEY,
      JSON.stringify(updatedCollections)
    );
  } catch (error) {
    if (storedCollection.dataFileUri) {
      try {
        await FileSystem.deleteAsync(storedCollection.dataFileUri, {
          idempotent: true,
        });
      } catch (cleanupError) {
        console.error(
          'Falha ao remover arquivo após falha do histórico:',
          cleanupError
        );
      }
    }
    throw error;
  }
  return updatedCollections;
}

export async function getCollectionsCount() {
  const collections = await getCollectionsMetadata();
  return collections.length;
}

export async function clearCollections() {
  const collections = await getCollectionsMetadata();
  await AsyncStorage.removeItem(COLLECTIONS_STORAGE_KEY);
  await Promise.all(collections.map(deleteCollectionDataFile));
}

export async function deleteCollection(collectionId) {
  if (typeof collectionId !== 'string' || collectionId.length === 0) {
    throw new Error('A avaliação selecionada não possui um identificador válido.');
  }

  const collections = await getCollectionsMetadata();
  if (!collections.some((collection) => collection.id === collectionId)) {
    throw new Error('A avaliação selecionada não foi encontrada no histórico.');
  }

  const updatedCollections = collections.filter(
    (collection) => collection.id !== collectionId
  );
  await AsyncStorage.setItem(
    COLLECTIONS_STORAGE_KEY,
    JSON.stringify(updatedCollections)
  );
  const deletedCollection = collections.find(
    (collection) => collection.id === collectionId
  );
  await deleteCollectionDataFile(deletedCollection);
  return updatedCollections;
}

export async function deleteParticipantCollections(participantKey) {
  if (typeof participantKey !== 'string' || participantKey.length === 0) {
    throw new Error('O indivíduo selecionado não possui uma identificação válida.');
  }

  const collections = await getCollectionsMetadata();
  const deletedCollections = collections.filter(
    (collection) =>
      getParticipantOrderKey(collection.participant) === participantKey
  );
  if (deletedCollections.length === 0) {
    throw new Error('O indivíduo selecionado não foi encontrado no histórico.');
  }

  const updatedCollections = collections.filter(
    (collection) =>
      getParticipantOrderKey(collection.participant) !== participantKey
  );
  await AsyncStorage.setItem(
    COLLECTIONS_STORAGE_KEY,
    JSON.stringify(updatedCollections)
  );
  await Promise.all(deletedCollections.map(deleteCollectionDataFile));
  return updatedCollections;
}

export async function updateParticipantCollections(
  participantKey,
  participant
) {
  if (typeof participantKey !== 'string' || participantKey.length === 0) {
    throw new Error('O indivíduo selecionado não possui uma identificação válida.');
  }
  const name = String(participant.name ?? '').trim();
  const documentId = String(participant.documentId ?? '').trim();
  const posturalId = String(participant.posturalId ?? '').trim();
  if (!name) {
    throw new Error('O nome do indivíduo é obrigatório.');
  }

  const collections = await getCollectionsMetadata();
  const updatedKey = getParticipantOrderKey({ name, documentId });
  const updatedCollections = replaceParticipantInCollections(
    collections,
    participantKey,
    { name, documentId, posturalId }
  );
  if (
    updatedKey !== participantKey &&
    collections.some(
      (collection) =>
        getParticipantOrderKey(collection.participant) === updatedKey &&
        getParticipantOrderKey(collection.participant) !== participantKey
    )
  ) {
    throw new Error(
      'Já existe outro indivíduo com esse CPF/RG ou nome. Revise os dados antes de salvar.'
    );
  }

  const updatedParticipantCollections = updatedCollections.filter(
    (collection) =>
      getParticipantOrderKey(collection.participant) === updatedKey
  );
  if (updatedKey === participantKey) {
    await AsyncStorage.setItem(
      COLLECTIONS_STORAGE_KEY,
      JSON.stringify(updatedCollections)
    );
    return updatedCollections;
  }

  const serializedCounters = await AsyncStorage.getItem(
    COLLECTION_ORDER_COUNTERS_KEY
  );
  const counters =
    serializedCounters === null ? {} : JSON.parse(serializedCounters);
  if (!counters || typeof counters !== 'object' || Array.isArray(counters)) {
    throw new Error('O histórico de ordens de coleta está em formato inválido.');
  }
  const highestRecordedOrder = updatedParticipantCollections.reduce(
    (highest, collection) =>
      Math.max(
        highest,
        Number.isInteger(collection.orderNumber) ? collection.orderNumber : 0
      ),
    0
  );
  const updatedCounters = moveParticipantOrderCounter(
    counters,
    participantKey,
    updatedKey,
    highestRecordedOrder
  );
  await AsyncStorage.multiSet([
    [COLLECTIONS_STORAGE_KEY, JSON.stringify(updatedCollections)],
    [COLLECTION_ORDER_COUNTERS_KEY, JSON.stringify(updatedCounters)],
  ]);
  return updatedCollections;
}

export async function updateCollectionParticipant(collectionId, participant) {
  if (typeof collectionId !== 'string' || collectionId.length === 0) {
    throw new Error('A avaliação selecionada não possui um identificador válido.');
  }

  const collections = await getCollectionsMetadata();
  const collection = collections.find(
    (collection) => collection.id === collectionId
  );
  if (!collection) {
    throw new Error('A avaliação selecionada não foi encontrada no histórico.');
  }
  const updatedCollections = await updateParticipantCollections(
    getParticipantOrderKey(collection.participant),
    participant
  );
  return updatedCollections.find((item) => item.id === collectionId);
}
