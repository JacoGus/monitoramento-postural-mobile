import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Gyroscope } from 'expo-sensors';
import * as Device from 'expo-device';
import { SafeAreaView } from 'react-native-safe-area-context';
import PosturalAssessmentScreen from './PosturalAssessmentScreen';
import TestExecutionScreen from './TestExecutionScreen';
import { exportGlobalCollections } from '../export/globalCollectionExport';
import {
  getCollections,
  getCollectionsMetadata,
} from '../utils/collectionStorage';

const SENSOR_INTERVAL_KEY = '@monitoramento-postural/gyroscope-interval-ms';
const DEFAULT_SENSOR_INTERVAL_MS = 50;

const monotonicNow = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

const participantKey = (participant) =>
  participant.documentId.trim()
    ? `document:${participant.documentId.trim().toLocaleLowerCase()}`
    : `name:${participant.name.trim().toLocaleLowerCase()}`;

const getKnownParticipants = (collections) => {
  const participants = new Map();
  collections.forEach((collection) => {
    const name = collection.participant?.name?.trim();
    if (!name) return;
    const participant = {
      id: collection.participant.id ?? '',
      name,
      documentId: collection.participant.documentId ?? '',
    };
    const key = participantKey(participant);
    const savedParticipant = participants.get(key) ?? participant;
    if (
      collection.protocol === 'postural' &&
      collection.participant?.id
    ) {
      savedParticipant.posturalId = collection.participant.id;
    }
    participants.set(key, savedParticipant);
  });
  return [...participants.values()].sort((left, right) =>
    left.name.localeCompare(right.name)
  );
};

export default function HomeScreen() {
  const [screen, setScreen] = useState('home');
  const [initialTestSection, setInitialTestSection] = useState('home');
  const [testHistoryOrigin, setTestHistoryOrigin] = useState('execution');
  const [posturalCollectionId, setPosturalCollectionId] = useState(null);
  const [participantName, setParticipantName] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [participants, setParticipants] = useState([]);
  const [activeParticipant, setActiveParticipant] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sampleIntervalText, setSampleIntervalText] = useState(
    String(DEFAULT_SENSOR_INTERVAL_MS)
  );
  const [sensorModalVisible, setSensorModalVisible] = useState(false);
  const [sensorAvailable, setSensorAvailable] = useState(null);
  const [measuredRateHz, setMeasuredRateHz] = useState(null);
  const [lastMeasurement, setLastMeasurement] = useState(null);
  const [isExporting, setIsExporting] = useState(false);
  const [collectionCount, setCollectionCount] = useState(0);
  const isMountedRef = useRef(true);

  const sampleIntervalMs = useMemo(() => {
    const parsed = Number(sampleIntervalText);
    return Number.isInteger(parsed) && parsed >= 1 && parsed <= 1000
      ? parsed
      : DEFAULT_SENSOR_INTERVAL_MS;
  }, [sampleIntervalText]);

  useEffect(() => {
    isMountedRef.current = true;
    Promise.all([
      getCollectionsMetadata(),
      AsyncStorage.getItem(SENSOR_INTERVAL_KEY),
    ])
      .then(([collections, storedInterval]) => {
        if (!isMountedRef.current) return;
        const validInterval = Number(storedInterval);
        if (
          Number.isInteger(validInterval) &&
          validInterval >= 1 &&
          validInterval <= 1000
        ) {
          setSampleIntervalText(String(validInterval));
        }
        setParticipants(getKnownParticipants(collections));
        setCollectionCount(collections.length);
      })
      .catch((error) => {
        console.error('Falha ao carregar participantes e configurações:', error);
        if (isMountedRef.current) {
          Alert.alert(
            'Falha ao carregar dados',
            error instanceof Error ? error.message : String(error)
          );
        }
      })
      .finally(() => {
        if (isMountedRef.current) setIsLoading(false);
      });

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!sensorModalVisible) return undefined;
    let active = true;
    let lastAt = null;
    const intervals = [];

    Gyroscope.isAvailableAsync()
      .then((available) => {
        if (active) setSensorAvailable(available);
      })
      .catch((error) => {
        console.error('Falha ao verificar o giroscópio:', error);
        if (active) setSensorAvailable(false);
      });

    Gyroscope.setUpdateInterval(sampleIntervalMs);
    const subscription = Gyroscope.addListener((measurement) => {
      const currentAt = monotonicNow();
      if (lastAt !== null) {
        const interval = currentAt - lastAt;
        if (interval > 0) {
          intervals.push(interval);
          if (intervals.length > 12) intervals.shift();
          const sorted = intervals.slice().sort((left, right) => left - right);
          const middle = Math.floor(sorted.length / 2);
          const medianInterval =
            sorted.length % 2 === 0
              ? (sorted[middle - 1] + sorted[middle]) / 2
              : sorted[middle];
          setMeasuredRateHz(1000 / medianInterval);
        }
      }
      lastAt = currentAt;
      setLastMeasurement(measurement);
    });

    return () => {
      active = false;
      subscription.remove();
      setMeasuredRateHz(null);
      setLastMeasurement(null);
    };
  }, [sensorModalVisible, sampleIntervalMs]);

  const chooseParticipant = (participant) => {
    setParticipantName(participant.name);
    setDocumentId(participant.documentId);
    setActiveParticipant(participant);
  };

  const continueToTests = () => {
    const name = participantName.trim();
    const normalizedDocumentId = documentId.trim();
    if (!name) {
      Alert.alert('Nome obrigatório', 'Informe o nome do indivíduo.');
      return;
    }

    const participant = {
      id: participantKey({ name, documentId: normalizedDocumentId }),
      name,
      documentId: normalizedDocumentId,
      posturalId: activeParticipant?.posturalId ?? '',
    };
    setInitialTestSection('home');
    setTestHistoryOrigin('execution');
    setActiveParticipant(participant);
    setScreen('tests');
  };

  const saveSensorInterval = async () => {
    const interval = Number(sampleIntervalText);
    if (!Number.isInteger(interval) || interval < 1 || interval > 1000) {
      Alert.alert(
        'Intervalo inválido',
        'Informe um intervalo inteiro entre 1 e 1000 ms.'
      );
      return;
    }
    try {
      await AsyncStorage.setItem(SENSOR_INTERVAL_KEY, String(interval));
      Gyroscope.setUpdateInterval(interval);
      setSampleIntervalText(String(interval));
      setSensorModalVisible(false);
    } catch (error) {
      console.error('Falha ao salvar o intervalo do giroscópio:', error);
      Alert.alert(
        'Falha ao salvar configuração',
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  const exportAllCollections = async (format) => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const collections = await getCollections();
      await exportGlobalCollections(format, collections);
    } catch (error) {
      console.error(`Falha na exportação global ${format.toUpperCase()}:`, error);
      Alert.alert(
        'Falha ao exportar',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleCollectionsChanged = (count, collections) => {
    setCollectionCount(count);
    if (Array.isArray(collections)) {
      const knownParticipants = getKnownParticipants(collections);
      setParticipants(knownParticipants);
      setActiveParticipant((currentParticipant) => {
        if (!currentParticipant) return currentParticipant;
        const savedParticipant = knownParticipants.find(
          (item) => participantKey(item) === participantKey(currentParticipant)
        );
        return savedParticipant?.posturalId
          ? { ...currentParticipant, posturalId: savedParticipant.posturalId }
          : currentParticipant;
      });
    }
  };

  const handleParticipantUpdated = (previousKey, participant) => {
    const updatedParticipant = {
      ...participant,
      id: participant.id || participantKey(participant),
      name: participant.name,
      documentId: participant.documentId ?? '',
      posturalId: participant.posturalId ?? '',
    };
    const updatedKey = participantKey(updatedParticipant);
    setParticipants((currentParticipants) =>
      [
        ...currentParticipants.filter(
          (item) =>
            participantKey(item) !== previousKey &&
            participantKey(item) !== updatedKey
        ),
        updatedParticipant,
      ].sort((left, right) => left.name.localeCompare(right.name))
    );
    setActiveParticipant((currentParticipant) =>
      currentParticipant &&
      participantKey(currentParticipant) === previousKey
        ? updatedParticipant
        : currentParticipant
    );
    const currentFormParticipant = {
      name: participantName.trim(),
      documentId: documentId.trim(),
    };
    if (
      currentFormParticipant.name &&
      participantKey(currentFormParticipant) === previousKey
    ) {
      setParticipantName(updatedParticipant.name);
      setDocumentId(updatedParticipant.documentId);
    }
  };

  const openPosturalProtocol = () => {
    setInitialTestSection('home');
    setTestHistoryOrigin('execution');
    setPosturalCollectionId(null);
    setScreen('postural');
  };

  const openPosturalCollection = (collection) => {
    setInitialTestSection('history');
    setPosturalCollectionId(collection.id);
    setScreen('postural');
  };

  if (screen === 'tests' && activeParticipant) {
    return (
      <TestExecutionScreen
        participant={activeParticipant}
        samplingIntervalMs={sampleIntervalMs}
        initialSection={initialTestSection}
        historyOrigin={testHistoryOrigin}
        onExit={() => {
          setInitialTestSection('home');
          setTestHistoryOrigin('execution');
          setScreen('home');
        }}
        onOpenPostural={openPosturalProtocol}
        onViewPosturalDetails={openPosturalCollection}
        onCollectionsChanged={handleCollectionsChanged}
        onParticipantUpdated={handleParticipantUpdated}
      />
    );
  }

  if (screen === 'postural' && activeParticipant) {
    return (
      <PosturalAssessmentScreen
        participant={activeParticipant}
        samplingIntervalMs={sampleIntervalMs}
        initialCollectionId={posturalCollectionId}
        onCollectionsChanged={handleCollectionsChanged}
        onExit={() => {
          const returnToHistory = posturalCollectionId !== null;
          setPosturalCollectionId(null);
          setInitialTestSection(returnToHistory ? 'history' : 'home');
          if (!returnToHistory) setTestHistoryOrigin('execution');
          setScreen('tests');
        }}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#F4F7F5" />
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>Monitoramento postural</Text>
        <Text style={styles.subtitle}>Cadastro do indivíduo e do dispositivo</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Indivíduo participante</Text>
          <Text style={styles.fieldLabel}>Nome do indivíduo *</Text>
          <TextInput
            style={styles.input}
            value={participantName}
            onChangeText={(value) => {
              setParticipantName(value);
              setActiveParticipant(null);
            }}
            placeholder="Nome completo"
            autoCapitalize="words"
            accessibilityLabel="Nome do indivíduo, obrigatório"
          />
          <Text style={styles.fieldLabel}>CPF/RG (opcional)</Text>
          <TextInput
            style={styles.input}
            value={documentId}
            onChangeText={(value) => {
              setDocumentId(value);
              setActiveParticipant(null);
            }}
            placeholder="CPF ou RG"
            autoCapitalize="none"
            accessibilityLabel="CPF ou RG, opcional"
          />
          {isLoading ? (
            <ActivityIndicator color="#075E3B" />
          ) : participants.length > 0 ? (
            <View style={styles.participantList}>
              <Text style={styles.fieldLabel}>Selecionar indivíduo cadastrado</Text>
              {participants.map((participant) => (
                <TouchableOpacity
                  key={participantKey(participant)}
                  style={[
                    styles.participantOption,
                    activeParticipant &&
                      participantKey(activeParticipant) === participantKey(participant) &&
                      styles.participantOptionSelected,
                  ]}
                  onPress={() => chooseParticipant(participant)}
                  accessibilityRole="button"
                >
                  <Text style={styles.participantName}>{participant.name}</Text>
                  {participant.documentId ? (
                    <Text style={styles.participantDocument}>
                      CPF/RG: {participant.documentId}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <TouchableOpacity
            style={[
              styles.primaryButton,
              isLoading && styles.disabledButton,
            ]}
            onPress={continueToTests}
            disabled={isLoading}
            accessibilityRole="button"
            accessibilityState={{ disabled: isLoading }}
          >
            <Text style={styles.primaryButtonText}>Avançar para execução dos testes</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            Exportação global — todos os participantes
          </Text>
          <Text style={styles.collectionCount}>
            {collectionCount}{' '}
            {collectionCount === 1 ? 'coleta salva' : 'coletas salvas'} no dispositivo
          </Text>
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[styles.secondaryButton, isExporting && styles.disabledButton]}
              onPress={() => exportAllCollections('csv')}
              disabled={isExporting}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryButtonText}>
                {isExporting
                  ? 'Exportando…'
                  : 'Exportar todas as coletas (CSV)'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.secondaryButton, isExporting && styles.disabledButton]}
              onPress={() => exportAllCollections('xlsx')}
              disabled={isExporting}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryButtonText}>
                {isExporting
                  ? 'Exportando…'
                  : 'Exportar todas as coletas (XLSX)'}
              </Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={styles.linkButton}
            onPress={() => {
              setActiveParticipant(
                activeParticipant ?? {
                  id: '',
                  name: participantName.trim(),
                  documentId: documentId.trim(),
                }
              );
              setTestHistoryOrigin('home');
              setInitialTestSection('history');
              setScreen('tests');
            }}
          >
            <Text style={styles.linkButtonText}>Abrir histórico de coletas</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Configuração do giroscópio</Text>
          <Text style={styles.bodyText}>
            Intervalo configurado: {sampleIntervalMs} ms (
            {(1000 / sampleIntervalMs).toFixed(1)} Hz)
          </Text>
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={() => setSensorModalVisible(true)}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryButtonText}>Especificações dos Sensores</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.disclaimer}>
          Os sensores do telefone apoiam a coleta exploratória; o aplicativo não fornece diagnóstico.
          Proteja dados pessoais e use identificadores conforme o protocolo aprovado.
        </Text>
      </ScrollView>

      <Modal
        visible={sensorModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSensorModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View style={styles.modalCard}>
              <Text style={styles.cardTitle}>Especificações dos Sensores</Text>
              <Text style={styles.hardwareLine}>
                Fabricante: {Device.manufacturer ?? 'Indisponível'}
              </Text>
              <Text style={styles.hardwareLine}>
                Modelo: {Device.modelName ?? Device.modelId ?? 'Indisponível'}
              </Text>
              <Text style={styles.hardwareLine}>
                Sistema:{' '}
                {[Device.osName, Device.osVersion].filter(Boolean).join(' ') ||
                  'Indisponível'}
              </Text>
              <Text style={styles.hardwareLine}>
                Giroscópio: {sensorAvailable === null
                  ? 'Verificando…'
                  : sensorAvailable
                    ? 'Disponível'
                    : 'Indisponível'}
              </Text>
              <Text style={styles.hardwareLine}>
                Taxa observada: {measuredRateHz === null
                  ? 'Aguardando amostras'
                  : `${measuredRateHz.toFixed(2)} Hz (intervalo mediano ${(1000 / measuredRateHz).toFixed(2)} ms)`}
              </Text>
              {lastMeasurement ? (
                <Text style={styles.hardwareLine}>
                  Última leitura X/Y/Z: {lastMeasurement.x.toFixed(4)} /{' '}
                  {lastMeasurement.y.toFixed(4)} / {lastMeasurement.z.toFixed(4)} rad/s
                </Text>
              ) : null}
              <Text style={styles.fieldLabel}>Intervalo amostral (ms)</Text>
              <TextInput
                style={styles.input}
                value={sampleIntervalText}
                onChangeText={(value) => setSampleIntervalText(value.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                accessibilityLabel="Intervalo amostral do giroscópio em milissegundos"
              />
              <Text style={styles.bodyText}>
                Frequência solicitada: {(1000 / sampleIntervalMs).toFixed(1)} Hz.
                Padrão: 50 ms (20 Hz). A taxa efetiva depende do dispositivo.
              </Text>
              <View style={styles.buttonRow}>
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={() => setSensorModalVisible(false)}
                >
                  <Text style={styles.secondaryButtonText}>Fechar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.primaryButton}
                  onPress={saveSensorInterval}
                >
                  <Text style={styles.primaryButtonText}>Salvar configuração</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F4F7F5' },
  container: { flexGrow: 1, padding: 20, gap: 16 },
  title: { color: '#142D25', fontSize: 27, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: '#40564D', fontSize: 16, textAlign: 'center', marginBottom: 4 },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4DFD9',
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  cardTitle: { color: '#142D25', fontSize: 19, fontWeight: '800', marginBottom: 2 },
  fieldLabel: { color: '#263D34', fontSize: 14, fontWeight: '700', marginTop: 2 },
  input: {
    minHeight: 48,
    backgroundColor: '#F8FAF9',
    borderWidth: 1,
    borderColor: '#B9C9C0',
    borderRadius: 10,
    color: '#142D25',
    fontSize: 16,
    paddingHorizontal: 12,
  },
  participantList: { gap: 7, marginTop: 6 },
  participantOption: {
    borderColor: '#D4DFD9',
    borderWidth: 1,
    borderRadius: 10,
    padding: 11,
  },
  participantOptionSelected: { backgroundColor: '#E4EFE9', borderColor: '#075E3B' },
  participantName: { color: '#142D25', fontSize: 15, fontWeight: '700' },
  participantDocument: { color: '#52645C', fontSize: 13, marginTop: 2 },
  primaryButton: {
    minHeight: 48,
    backgroundColor: '#075E3B',
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  buttonRow: { flexDirection: 'row', gap: 8 },
  secondaryButton: {
    flex: 1,
    minHeight: 46,
    backgroundColor: '#E4EFE9',
    borderColor: '#A8C4B5',
    borderWidth: 1,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  secondaryButtonText: { color: '#075E3B', fontSize: 14, fontWeight: '700', textAlign: 'center' },
  disabledButton: { opacity: 0.6 },
  linkButton: { minHeight: 40, justifyContent: 'center', alignItems: 'center' },
  linkButtonText: { color: '#075E3B', fontSize: 15, fontWeight: '700' },
  collectionCount: { color: '#075E3B', fontSize: 26, fontWeight: '800' },
  bodyText: { color: '#40564D', fontSize: 14, lineHeight: 20 },
  hardwareLine: { color: '#263D34', fontSize: 14, lineHeight: 20 },
  disclaimer: { color: '#52645C', fontSize: 13, lineHeight: 19, textAlign: 'center', marginVertical: 4 },
  modalBackdrop: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', padding: 18 },
  modalScroll: { flexGrow: 1, justifyContent: 'center' },
  modalCard: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 20, gap: 10 },
});
