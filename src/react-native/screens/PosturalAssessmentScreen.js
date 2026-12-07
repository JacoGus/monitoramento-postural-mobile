import React, { useEffect, useRef, useState } from 'react';
import { Accelerometer } from 'expo-sensors';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Line, Path, Text as SvgText } from 'react-native-svg';
import {
  DEFAULT_EDGE_EXCLUSION_SECONDS,
  GRAVITY_M_S2,
  calculatePosturalMetrics,
} from '../biomechanics/posturalMetrics';
import { exportPosturalCollection } from '../export/posturalExport';
import {
  assertPosturalSensorsAvailable,
  createPosturalSensorSession,
} from '../sensors/posturalSensor';
import {
  getCollection,
  getCollectionsMetadata,
  saveCollection,
} from '../utils/collectionStorage';

const CONDITION_OPTIONS = [
  { value: 'eyes-open', label: 'Olhos abertos (base estável)' },
  { value: 'eyes-open-dual-task', label: 'Olhos abertos + dupla tarefa' },
  { value: 'eyes-closed', label: 'Olhos fechados' },
  { value: 'eyes-closed-dual-task', label: 'Olhos fechados + dupla tarefa' },
  { value: 'semi-tandem', label: 'Semi-tandem' },
  { value: 'tandem', label: 'Tandem' },
  { value: 'single-leg', label: 'Apoio unipodal' },
  { value: 'custom', label: 'Condição personalizada' },
];
const DEVICE_POSITIONS = [
  { value: 'sternum', label: 'Torácica / esterno' },
  { value: 'lumbar', label: 'Lombar (L3–L5)' },
  { value: 'pelvis', label: 'Pélvica' },
];
const AXIS_OPTIONS = ['x', '-x', 'y', '-y', 'z', '-z'];
const ARTIFACT_LINEAR_ACCELERATION_M_S2 = 3;
const ARTIFACT_GYROSCOPE_RAD_S = 4;
const DEFAULT_SENSOR_INTERVAL_MS = 10;
const CONDITION_INSTRUCTIONS = {
  'eyes-open': 'Fixe o olhar em um ponto e permaneça parado.',
  'eyes-open-dual-task':
    'Mantenha os olhos abertos e realize a tarefa cognitiva definida pelo avaliador (ex.: subtrações seriadas de 7).',
  'eyes-closed': 'Feche os olhos somente após o avaliador confirmar segurança.',
  'eyes-closed-dual-task':
    'Combine olhos fechados e tarefa cognitiva apenas com supervisão próxima.',
  'semi-tandem': 'Posicione os pés em semi-tandem conforme orientação clínica.',
  tandem: 'Posicione um pé à frente do outro; mantenha apoio de segurança.',
  'single-leg':
    'Apoie-se em uma perna somente após o avaliador confirmar segurança.',
  custom: 'Siga a descrição da condição personalizada.',
};
const CONDITION_LABELS = Object.fromEntries(
  CONDITION_OPTIONS.map(({ value, label }) => [value, label])
);

const delay = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

const mapAxesAreValid = (mapping) =>
  Object.values(mapping).length === 3 &&
  new Set(Object.values(mapping).map((token) => token.replace('-', ''))).size ===
    3;

const getRate = (rates) => {
  if (rates.accelerometerHz === null || rates.gyroscopeHz === null) return null;
  return Math.min(rates.accelerometerHz, rates.gyroscopeHz);
};

function SignalChart({ readings, fullSignal }) {
  const visibleReadings = readings.filter((sample) =>
    fullSignal
      ? true
      : sample.elapsedMs >= DEFAULT_EDGE_EXCLUSION_SECONDS * 1000 &&
        sample.elapsedMs <=
          (readings[readings.length - 1]?.elapsedMs ?? 0) -
            DEFAULT_EDGE_EXCLUSION_SECONDS * 1000
  );
  const stride = Math.max(1, Math.ceil(visibleReadings.length / 350));
  const points = visibleReadings.filter((_, index) => index % stride === 0);
  if (points.length < 2) {
    return <Text style={styles.emptyChart}>Leituras insuficientes para o gráfico.</Text>;
  }

  const axes = [
    { key: 'accML', label: 'ML', color: '#1565C0' },
    { key: 'accAP', label: 'AP', color: '#00897B' },
    { key: 'accVertical', label: 'Vertical', color: '#EF6C00' },
  ];
  const width = 340;
  const height = 190;
  const left = 38;
  const right = 330;
  const top = 14;
  const bottom = 158;
  const values = points.flatMap((point) => axes.map(({ key }) => point[key]));
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const padding = Math.max((max - min) * 0.08, 0.05);
  const lower = min - padding;
  const upper = max + padding;
  const firstTime = points[0].elapsedMs;
  const lastTime = points[points.length - 1].elapsedMs;
  const paths = axes.map(({ key }) =>
    points
      .map((point, index) => {
        const x =
          left +
          ((point.elapsedMs - firstTime) / Math.max(1, lastTime - firstTime)) *
            (right - left);
        const y = bottom - ((point[key] - lower) / (upper - lower)) * (bottom - top);
        return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ')
  );
  const zeroY = bottom - ((0 - lower) / (upper - lower)) * (bottom - top);

  return (
    <View>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line
          x1={left}
          y1={zeroY}
          x2={right}
          y2={zeroY}
          stroke="#AAB8B0"
          strokeDasharray="4 4"
        />
        {paths.map((path, index) => (
          <Path
            key={axes[index].key}
            d={path}
            fill="none"
            stroke={axes[index].color}
            strokeWidth={2}
          />
        ))}
        <SvgText x={left} y={180} fontSize={10} fill="#52645C">
          {`${(firstTime / 1000).toFixed(1)} s`}
        </SvgText>
        <SvgText x={right - 36} y={180} fontSize={10} fill="#52645C">
          {`${(lastTime / 1000).toFixed(1)} s`}
        </SvgText>
      </Svg>
      <View style={styles.chartLegend}>
        {axes.map((axis) => (
          <Text key={axis.key} style={{ color: axis.color, fontWeight: '700' }}>
            ● {axis.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

function ChoiceRow({ label, selected, onPress }) {
  return (
    <TouchableOpacity
      style={[styles.choice, selected && styles.choiceSelected]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function MetricAxisCard({ label, metrics }) {
  return (
    <View style={styles.metricAxisCard}>
      <Text style={styles.metricAxisTitle}>{label}</Text>
      <Text style={styles.metricLine}>RMS: {metrics.rms.toFixed(4)} m/s²</Text>
      <Text style={styles.metricLine}>
        Média / média absoluta: {metrics.mean.toFixed(4)} / {metrics.meanAbsolute.toFixed(4)} m/s²
      </Text>
      <Text style={styles.metricLine}>
        Desvio-padrão: {metrics.standardDeviation.toFixed(4)} m/s²
      </Text>
      <Text style={styles.metricLine}>
        Pico a pico: {metrics.peakToPeak.toFixed(4)} m/s²
      </Text>
      <Text style={styles.metricLine}>
        Pico |a|: {metrics.peakAbsolute.toFixed(4)} m/s² ({metrics.peakG.toFixed(4)} g;{' '}
        {metrics.peakPercentG.toFixed(2)}% g)
      </Text>
      <Text style={styles.metricLine}>
        Pico assinado: {metrics.peakSigned.toFixed(4)} m/s² em{' '}
        {(metrics.peakElapsedMs / 1000).toFixed(3)} s
      </Text>
    </View>
  );
}

export default function PosturalAssessmentScreen({
  onExit,
  onCollectionsChanged,
  initialCollectionId,
  participant,
  samplingIntervalMs = DEFAULT_SENSOR_INTERVAL_MS,
}) {
  const [view, setView] = useState(
    initialCollectionId ? 'loading-saved' : 'setup'
  );
  const [condition, setCondition] = useState('eyes-open');
  const [customCondition, setCustomCondition] = useState('');
  const [devicePosition, setDevicePosition] = useState('sternum');
  const targetRate = 1000 / samplingIntervalMs;
  const [durationSeconds, setDurationSeconds] = useState('30');
  const [participantId, setParticipantId] = useState(
    participant?.posturalId ?? ''
  );
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('');
  const [fallsHistory, setFallsHistory] = useState('');
  const [ppaScore, setPpaScore] = useState('');
  const [observations, setObservations] = useState('');
  const [axisMapping, setAxisMapping] = useState({
    ml: 'x',
    ap: 'y',
    vertical: 'z',
  });
  const [calibrationStatus, setCalibrationStatus] = useState('Não verificada');
  const [calibrationPassed, setCalibrationPassed] = useState(false);
  const [axisDirectionsVerified, setAxisDirectionsVerified] = useState(false);
  const [gravityMagnitude, setGravityMagnitude] = useState(null);
  const [gravityVector, setGravityVector] = useState(null);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [runState, setRunState] = useState('ready');
  const [countdown, setCountdown] = useState(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [samplingRates, setSamplingRates] = useState({
    accelerometerHz: null,
    gyroscopeHz: null,
  });
  const [samplingWarning, setSamplingWarning] = useState('');
  const [artifactDetected, setArtifactDetected] = useState(false);
  const [collection, setCollection] = useState(null);
  const [isExporting, setIsExporting] = useState(false);
  const [fullSignal, setFullSignal] = useState(false);
  const [savedCollections, setSavedCollections] = useState([]);
  const readingsRef = useRef([]);
  const rawSensorReadingsRef = useRef([]);
  const artifactDetectedRef = useRef(false);
  const sensorSessionRef = useRef(null);
  const timerRef = useRef(null);
  const samplingRatesRef = useRef({
    accelerometerHz: null,
    gyroscopeHz: null,
  });
  const lastRateUiUpdateRef = useRef(0);
  const lastSensorEventAtRef = useRef(0);
  const lastQualityCheckAtRef = useRef(0);
  const startWallTimeRef = useRef(0);
  const elapsedBaseRef = useRef(0);
  const recordingStartTimestampRef = useRef('');
  const finishRef = useRef(null);
  const finishingRef = useRef(false);
  const isMountedRef = useRef(true);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  useEffect(
    () => () => {
      isMountedRef.current = false;
      if (timerRef.current !== null) clearInterval(timerRef.current);
      sensorSessionRef.current?.stop();
      sensorSessionRef.current = null;
    },
    []
  );

  useEffect(() => {
    if (!initialCollectionId) return undefined;
    let active = true;

    getCollection(initialCollectionId)
      .then((savedCollection) => {
        if (
          savedCollection.protocol !== 'postural' ||
          !Array.isArray(savedCollection.readings) ||
          !savedCollection.metrics
        ) {
          throw new Error(
            'A coleta selecionada não contém dados posturais completos.'
          );
        }
        if (active) {
          setCollection(savedCollection);
          setView('results');
        }
      })
      .catch((error) => {
        console.error('Falha ao carregar detalhes da coleta postural:', error);
        if (active) {
          Alert.alert(
            'Não foi possível abrir os detalhes',
            error instanceof Error ? error.message : String(error),
            [{ text: 'Voltar', onPress: () => onExitRef.current?.() }]
          );
        }
      });

    return () => {
      active = false;
    };
  }, [initialCollectionId]);

  useEffect(() => {
    if (!initialCollectionId) return undefined;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        onExitRef.current?.();
        return true;
      }
    );
    return () => subscription.remove();
  }, [initialCollectionId]);

  const loadSavedCollections = async () => {
    try {
      const allCollections = await getCollectionsMetadata();
      setSavedCollections(
        allCollections
          .filter((item) => item.protocol === 'postural')
          .sort(
            (left, right) =>
              new Date(right.timestamp).getTime() -
              new Date(left.timestamp).getTime()
          )
      );
    } catch (error) {
      console.error('Falha ao carregar o histórico postural:', error);
      Alert.alert(
        'Falha ao carregar histórico',
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  const runCalibrationCheck = async () => {
    if (isCalibrating) return;
    setIsCalibrating(true);
    setCalibrationStatus('Verificando sensores e gravidade...');
    let subscription = null;
    try {
      await assertPosturalSensorsAvailable();
      Accelerometer.setUpdateInterval(20);
      const samples = [];
      subscription = Accelerometer.addListener((measurement) => {
        if (
          Number.isFinite(measurement.x) &&
          Number.isFinite(measurement.y) &&
          Number.isFinite(measurement.z)
        ) {
          samples.push([
            measurement.x * GRAVITY_M_S2,
            measurement.y * GRAVITY_M_S2,
            measurement.z * GRAVITY_M_S2,
          ]);
        }
      });
      await delay(1500);
      subscription.remove();
      subscription = null;
      if (samples.length < 5) {
        throw new Error('Poucas leituras para verificar o repouso do aparelho.');
      }
      const average = samples[0].map(
        (_, axis) =>
          samples.reduce((sum, sample) => sum + sample[axis], 0) / samples.length
      );
      const magnitude = Math.hypot(...average);
      setGravityMagnitude(magnitude);
      setGravityVector({
        ml: (axisMapping.ml.startsWith('-') ? -1 : 1) *
          average[['x', 'y', 'z'].indexOf(axisMapping.ml.replace('-', ''))],
        ap: (axisMapping.ap.startsWith('-') ? -1 : 1) *
          average[['x', 'y', 'z'].indexOf(axisMapping.ap.replace('-', ''))],
        vertical: (axisMapping.vertical.startsWith('-') ? -1 : 1) *
          average[['x', 'y', 'z'].indexOf(axisMapping.vertical.replace('-', ''))],
      });
      if (magnitude < 0.7 * GRAVITY_M_S2 || magnitude > 1.3 * GRAVITY_M_S2) {
        setCalibrationPassed(false);
        setCalibrationStatus('Verificação inconclusiva; confira o aparelho.');
        Alert.alert(
          'Verificação de repouso',
          `A magnitude média foi ${(magnitude / GRAVITY_M_S2).toFixed(2)} g. Mantenha o aparelho imóvel e repita.`
        );
      } else {
        setCalibrationPassed(true);
        setCalibrationStatus('Sensores ativos; gravidade detectada em repouso.');
      }
    } catch (error) {
      subscription?.remove();
      setCalibrationPassed(false);
      setCalibrationStatus('Verificação não concluída.');
      Alert.alert(
        'Falha na verificação',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setIsCalibrating(false);
    }
  };

  const updateAxisMapping = (axis) => {
    setCalibrationPassed(false);
    setAxisDirectionsVerified(false);
    setCalibrationStatus('Mapeamento alterado; repita as verificações.');
    setAxisMapping((current) => {
      const usedAxes = new Set(
        Object.entries(current)
          .filter(([name]) => name !== axis)
          .map(([, token]) => token.replace('-', ''))
      );
      const currentIndex = AXIS_OPTIONS.indexOf(current[axis]);
      for (let offset = 1; offset <= AXIS_OPTIONS.length; offset += 1) {
        const candidate =
          AXIS_OPTIONS[(currentIndex + offset) % AXIS_OPTIONS.length];
        if (!usedAxes.has(candidate.replace('-', ''))) {
          return { ...current, [axis]: candidate };
        }
      }
      return current;
    });
  };

  const validateSetup = () => {
    const parsedDuration = Number(durationSeconds);
    const parsedAge = age === '' ? null : Number(age);
    const parsedPpa =
      ppaScore === '' ? null : Number(ppaScore.replace(',', '.'));
    if (!participantId.trim()) {
      Alert.alert('Código obrigatório', 'Informe um código anônimo para o participante.');
      return false;
    }
    if (age !== '' && (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120)) {
      Alert.alert('Idade inválida', 'Informe uma idade entre 0 e 120 anos ou deixe em branco.');
      return false;
    }
    if (ppaScore !== '' && (!Number.isFinite(parsedPpa) || parsedPpa < 0)) {
      Alert.alert('Escore inválido', 'Informe um escore PPA válido ou deixe em branco.');
      return false;
    }
    if (!Number.isInteger(parsedDuration) || parsedDuration < 20 || parsedDuration > 30) {
      Alert.alert('Duração inválida', 'A duração deve estar entre 20 e 30 segundos.');
      return false;
    }
    if (condition === 'custom' && !customCondition.trim()) {
      Alert.alert('Condição obrigatória', 'Descreva a condição personalizada.');
      return false;
    }
    if (!mapAxesAreValid(axisMapping)) {
      Alert.alert('Mapeamento inválido', 'Associe ML, AP e Vertical a eixos diferentes do aparelho.');
      return false;
    }
    if (!calibrationPassed || !axisDirectionsVerified) {
      Alert.alert(
        'Verificação necessária',
        'Verifique os sensores e a gravidade e confirme o sentido dos eixos ML/AP antes de iniciar.'
      );
      return false;
    }
    return true;
  };

  const startTimer = () => {
    startWallTimeRef.current = Date.now();
    timerRef.current = setInterval(() => {
      const now = Date.now();
      const currentElapsed =
        elapsedBaseRef.current + now - startWallTimeRef.current;
      setElapsedMs(currentElapsed);
      if (now - lastQualityCheckAtRef.current >= 500) {
        lastQualityCheckAtRef.current = now;
        if (now - lastSensorEventAtRef.current > 500) {
          setSamplingWarning('Sem novas amostras há mais de 0,5 s; confira os sensores.');
        }
      }
      if (currentElapsed >= Number(durationSeconds) * 1000) {
        finishRef.current?.();
      }
    }, 100);
  };

  const startRecording = async () => {
    if (!validateSetup()) return;
    setRunState('checking');
    try {
      await assertPosturalSensorsAvailable();
      readingsRef.current = [];
      rawSensorReadingsRef.current = [];
      elapsedBaseRef.current = 0;
      setElapsedMs(0);
      setSamplingRates({ accelerometerHz: null, gyroscopeHz: null });
      samplingRatesRef.current = {
        accelerometerHz: null,
        gyroscopeHz: null,
      };
      lastRateUiUpdateRef.current = 0;
      setSamplingWarning('');
      setArtifactDetected(false);
      artifactDetectedRef.current = false;
      lastSensorEventAtRef.current = Date.now();
      lastQualityCheckAtRef.current = Date.now();
      finishingRef.current = false;
      setRunState('countdown');
      setView('execution');
      for (let count = 3; count > 0; count -= 1) {
        if (!isMountedRef.current) return;
        setCountdown(count);
        await delay(1000);
      }
      setCountdown(null);
      if (!isMountedRef.current) return;
      recordingStartTimestampRef.current = new Date().toISOString();
      const rateInterval = samplingIntervalMs;
      sensorSessionRef.current = createPosturalSensorSession({
        intervalMs: rateInterval,
        axisMapping,
        onSample: (sample) => {
          lastSensorEventAtRef.current = Date.now();
          readingsRef.current.push(sample);
          const linearMagnitude = Math.hypot(
            sample.accML,
            sample.accAP,
            sample.accVertical
          );
          const angularMagnitude = Math.hypot(
            sample.gyroML,
            sample.gyroAP,
            sample.gyroVertical
          );
          if (
            linearMagnitude >= ARTIFACT_LINEAR_ACCELERATION_M_S2 ||
            angularMagnitude >= ARTIFACT_GYROSCOPE_RAD_S
          ) {
            artifactDetectedRef.current = true;
            setArtifactDetected(true);
          }
        },
        onRawSample: (sample) => rawSensorReadingsRef.current.push(sample),
        onRate: (rates) => {
          samplingRatesRef.current = rates;
          if (Date.now() - lastRateUiUpdateRef.current >= 500) {
            lastRateUiUpdateRef.current = Date.now();
            setSamplingRates(rates);
          }
          const effectiveRate = getRate(rates);
          if (effectiveRate !== null && readingsRef.current.length >= 20) {
            setSamplingWarning(
              effectiveRate < targetRate * 0.8
                ? `Frequência efetiva baixa (${effectiveRate.toFixed(1)} Hz; alvo ${targetRate} Hz).`
                : ''
            );
          }
        },
      });
      setRunState('recording');
      startTimer();
    } catch (error) {
      sensorSessionRef.current?.stop();
      sensorSessionRef.current = null;
      setRunState('ready');
      setView('setup');
      setCountdown(null);
      Alert.alert(
        'Não foi possível iniciar',
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  const finishRecording = async () => {
    if (finishingRef.current || !['recording', 'paused'].includes(runState)) return;
    finishingRef.current = true;
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (runState === 'recording') {
      elapsedBaseRef.current += Date.now() - startWallTimeRef.current;
    }
    const actualDurationMs = Math.min(
      elapsedBaseRef.current,
      Number(durationSeconds) * 1000
    );
    sensorSessionRef.current?.stop();
    sensorSessionRef.current = null;
    setElapsedMs(actualDurationMs);
    setRunState('saving');

    let collectionToSave;
    try {
      const effectiveSamplingHz = getRate(samplingRatesRef.current);
      const { readings, metrics } = calculatePosturalMetrics(
        readingsRef.current,
        {
          durationSeconds: actualDurationMs / 1000,
          effectiveSamplingHz,
        }
      );
      const parsedAge = age === '' ? null : Number(age);
      collectionToSave = {
        id: `${recordingStartTimestampRef.current}-${Math.random().toString(36).slice(2, 9)}`,
        protocol: 'postural',
        timestamp: recordingStartTimestampRef.current,
        participant: {
          id: participantId.trim(),
          name: participant?.name ?? participantId.trim(),
          documentId: participant?.documentId ?? '',
          age: parsedAge,
          gender: gender.trim(),
          fallsHistory: fallsHistory.trim(),
          ppaScore:
            ppaScore === '' ? null : Number(ppaScore.replace(',', '.')),
          observations: observations.trim(),
        },
        testType:
          condition === 'custom'
            ? customCondition.trim()
            : CONDITION_LABELS[condition],
        collectionType: 'avaliacao',
        condition,
        customCondition: customCondition.trim(),
        durationSeconds: Number(durationSeconds),
        requestedSamplingHz: targetRate,
        effectiveSamplingHz,
        devicePosition:
          DEVICE_POSITIONS.find((item) => item.value === devicePosition)?.label ??
          devicePosition,
        axisMapping: { ...axisMapping },
        accelerationSource: 'complementary-accel-gyro-fusion',
        sensorRates: { ...samplingRatesRef.current },
        artifactDetected: artifactDetectedRef.current,
        metrics,
        readings,
        sensorReadings: rawSensorReadingsRef.current.slice(),
      };
      setCollection(collectionToSave);
      if (isMountedRef.current) {
        setRunState('complete');
        setView('results');
      }
    } catch (error) {
      console.error('Falha ao calcular o resumo da coleta postural:', error);
      if (isMountedRef.current) {
        setRunState('ready');
        Alert.alert(
          'Falha ao calcular resumo',
          error instanceof Error ? error.message : String(error)
        );
      }
      return;
    }

    try {
      const savedCollections = await saveCollection(collectionToSave);
      onCollectionsChanged?.(savedCollections.length, savedCollections);
    } catch (error) {
      console.error('Falha ao salvar coleta postural no dispositivo:', error);
      if (isMountedRef.current) {
        Alert.alert(
          'Falha ao salvar coleta',
          `Os resultados continuam disponíveis nesta tela, mas a coleta não foi salva no dispositivo.\n\n${
            error instanceof Error ? error.message : String(error)
          }`
        );
      }
    }
  };
  finishRef.current = finishRecording;

  const pauseRecording = () => {
    if (runState !== 'recording') return;
    elapsedBaseRef.current += Date.now() - startWallTimeRef.current;
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    sensorSessionRef.current?.pause();
    setElapsedMs(elapsedBaseRef.current);
    setRunState('paused');
  };

  const resumeRecording = () => {
    if (runState !== 'paused') return;
    sensorSessionRef.current?.resume();
    setRunState('recording');
    startTimer();
  };

  const discardAttempt = () => {
    Alert.alert(
      'Descartar tentativa?',
      'As leituras desta tentativa serão removidas e não serão salvas.',
      [
        { text: 'Continuar coleta', style: 'cancel' },
        {
          text: 'Descartar',
          style: 'destructive',
          onPress: () => {
            if (timerRef.current !== null) clearInterval(timerRef.current);
            timerRef.current = null;
            sensorSessionRef.current?.stop();
            sensorSessionRef.current = null;
            readingsRef.current = [];
            rawSensorReadingsRef.current = [];
            setElapsedMs(0);
            setRunState('ready');
            setView('setup');
          },
        },
      ]
    );
  };

  const handleExport = async (format, item = collection) => {
    if (!item || isExporting) return;
    setIsExporting(true);
    try {
      const completeCollection =
        Array.isArray(item.readings) && Array.isArray(item.sensorReadings)
          ? item
          : await getCollection(item.id);
      await exportPosturalCollection(format, completeCollection);
    } catch (error) {
      console.error(`Falha ao exportar avaliação postural ${format}:`, error);
      Alert.alert(
        'Falha ao exportar',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setIsExporting(false);
    }
  };

  const showHistory = async () => {
    await loadSavedCollections();
    setView('history');
  };

  const openSavedCollection = async (item) => {
    try {
      const completeCollection =
        Array.isArray(item.readings) && Array.isArray(item.sensorReadings)
          ? item
          : await getCollection(item.id);
      setCollection(completeCollection);
      setView('results');
    } catch (error) {
      console.error('Falha ao abrir avaliação postural salva:', error);
      Alert.alert(
        'Avaliação indisponível',
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  const restart = () => {
    setCollection(null);
    readingsRef.current = [];
    rawSensorReadingsRef.current = [];
    setRunState('ready');
    setElapsedMs(0);
    setSamplingRates({ accelerometerHz: null, gyroscopeHz: null });
    setView('setup');
  };

  const header = (backAction, backLabel) => (
    <TouchableOpacity
      style={styles.backButton}
      onPress={backAction}
      accessibilityRole="button"
    >
      <Text style={styles.backButtonText}>‹ {backLabel}</Text>
    </TouchableOpacity>
  );

  if (view === 'loading-saved') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#F4F7F5" />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#075E3B" />
          <Text style={styles.statusText}>
            Carregando gráficos e detalhes da avaliação...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (view === 'execution') {
    const effectiveRate = getRate(samplingRates);
    const remaining = Math.max(
      0,
      Number(durationSeconds) - Math.floor(elapsedMs / 1000)
    );
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#F4F7F5" />
        <ScrollView contentContainerStyle={styles.container}>
          {header(
            runState === 'recording' || runState === 'paused'
              ? () =>
                  Alert.alert(
                    'Coleta em andamento',
                    'Conclua ou descarte a tentativa antes de sair.'
                  )
              : () => {
                  setView('setup');
                  setRunState('ready');
                },
            'Configuração'
          )}
          <Text style={styles.title}>Execução do teste</Text>
          <Text style={styles.conditionBanner}>
            {condition === 'custom'
              ? customCondition
              : CONDITION_LABELS[condition]}
          </Text>
          <Text style={styles.instruction}>
            {CONDITION_INSTRUCTIONS[condition]}
          </Text>
          <Text style={styles.instruction}>
            Aparelho em {DEVICE_POSITIONS.find((item) => item.value === devicePosition)?.label}; fixação firme. O avaliador deve permanecer próximo.
          </Text>
          <View style={styles.timerCard}>
            <Text style={styles.timerValue}>
              {`${Math.floor(elapsedMs / 60000)
                .toString()
                .padStart(2, '0')}:${Math.floor((elapsedMs % 60000) / 1000)
                .toString()
                .padStart(2, '0')}`}
            </Text>
            <Text style={styles.timerCaption}>
              {runState === 'countdown'
                ? `Iniciando em ${countdown ?? 3}`
                : runState === 'paused'
                  ? 'Pausado'
                  : runState === 'recording'
                    ? `${remaining} s restantes`
                    : runState === 'saving'
                      ? 'Processando e salvando...'
                      : `Duração configurada: ${durationSeconds} s`}
            </Text>
          </View>
          <View style={styles.statusCard}>
            <Text style={styles.sectionTitle}>Sensores</Text>
            <Text style={styles.statusText}>
              Acelerômetro: {runState === 'recording' ? 'ativo' : runState === 'paused' ? 'pausado' : runState === 'saving' ? 'finalizado' : 'pronto'}
            </Text>
            <Text style={styles.statusText}>
              Giroscópio: {runState === 'recording' ? 'ativo' : runState === 'paused' ? 'pausado' : runState === 'saving' ? 'finalizado' : 'pronto'}
            </Text>
            <Text style={styles.statusText}>
              Taxa efetiva: {effectiveRate === null ? 'calculando…' : `${effectiveRate.toFixed(1)} Hz`}
              {' · '}alvo {targetRate} Hz
            </Text>
            {samplingWarning !== '' && (
              <Text style={styles.warningText}>{samplingWarning}</Text>
            )}
            {artifactDetected && (
              <Text style={styles.warningText}>
                Movimento brusco detectado. Verifique a tentativa; o alerta não identifica perda de equilíbrio.
              </Text>
            )}
          </View>
          {runState === 'ready' && (
            <TouchableOpacity style={styles.primaryButton} onPress={startRecording}>
              <Text style={styles.primaryButtonText}>Iniciar teste</Text>
            </TouchableOpacity>
          )}
          {runState === 'recording' && (
            <View style={styles.actionsRow}>
              <TouchableOpacity style={styles.secondaryButton} onPress={pauseRecording}>
                <Text style={styles.secondaryButtonText}>Pausar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryButtonCompact} onPress={finishRecording}>
                <Text style={styles.primaryButtonText}>Concluir</Text>
              </TouchableOpacity>
            </View>
          )}
          {runState === 'paused' && (
            <View style={styles.actionsRow}>
              <TouchableOpacity style={styles.secondaryButton} onPress={resumeRecording}>
                <Text style={styles.secondaryButtonText}>Retomar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryButtonCompact} onPress={finishRecording}>
                <Text style={styles.primaryButtonText}>Concluir</Text>
              </TouchableOpacity>
            </View>
          )}
          {runState === 'countdown' && (
            <Text style={styles.countdown}>{countdown ?? 3}</Text>
          )}
          {['recording', 'paused'].includes(runState) && (
            <TouchableOpacity style={styles.discardButton} onPress={discardAttempt}>
              <Text style={styles.discardButtonText}>Descartar tentativa / repetir</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (view === 'results' && collection) {
    const metrics = collection.metrics;
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#F4F7F5" />
        <ScrollView contentContainerStyle={styles.container}>
          {header(
            () => {
              if (initialCollectionId) {
                onExitRef.current?.();
              } else {
                setView('history');
              }
            },
            initialCollectionId ? 'Avaliações Salvas' : 'Histórico'
          )}
          <Text style={styles.title}>Resumo do teste</Text>
          <Text style={styles.conditionBanner}>
            {collection.condition === 'custom'
              ? collection.customCondition
              : CONDITION_LABELS[collection.condition]}
          </Text>
          <Text style={styles.subtitle}>
            Participante {collection.participant.id} · {metrics.durationSeconds.toFixed(1)} s ·{' '}
            {metrics.fullSampleCount} amostras sincronizadas ·{' '}
            {collection.sensorReadings?.length ?? 0} amostras nativas
          </Text>
          <Text style={styles.subtitle}>
            Coleta nº {collection.orderNumber ?? '—'} ·{' '}
            {new Date(collection.timestamp).toLocaleString()}
          </Text>
          <Text style={styles.subtitle}>ID da coleta: {collection.id}</Text>
          <Text style={styles.subtitle}>
            Frequência efetiva: {metrics.effectiveSamplingHz?.toFixed(1) ?? '—'} Hz
          </Text>
          <View style={styles.statusCard}>
            <Text style={styles.sectionTitle}>Janela das métricas</Text>
            <Text style={styles.statusText}>
              {metrics.excludedStartSeconds} s iniciais e {metrics.excludedEndSeconds} s finais excluídos dos cálculos; série completa mantida.
            </Text>
            <Text style={styles.statusText}>
              Jerk médio da magnitude: {metrics.jerkMeanMagnitude?.toFixed(4) ?? '—'} m/s³
            </Text>
          </View>
          {['ml', 'ap', 'vertical'].map((axis) => (
            <MetricAxisCard
              key={axis}
              label={{ ml: 'Médio-lateral (ML)', ap: 'Anteroposterior (AP)', vertical: 'Vertical' }[axis]}
              metrics={metrics.axes[axis]}
            />
          ))}
          <View style={styles.formCard}>
            <Text style={styles.sectionTitle}>Sinal de aceleração linear</Text>
            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={() => setFullSignal((current) => !current)}
            >
              <Text style={styles.secondaryButtonText}>
                {fullSignal ? 'Exibir janela sem extremos' : 'Exibir sinal completo'}
              </Text>
            </TouchableOpacity>
            <SignalChart readings={collection.readings} fullSignal={fullSignal} />
            <Text style={styles.smallNote}>
              A aceleração linear e o quaternion relativo são estimados por integração do giroscópio com correção pela gravidade (filtro complementar). O rumo/yaw não é observado sem magnetômetro; o sinal bruto e os timestamps são exportados.
            </Text>
          </View>
          <Text style={styles.smallNote}>
            Valores inerciais são descritivos, dependem do posicionamento e do mapeamento escolhidos e não constituem diagnóstico ou medida direta do centro de pressão.
          </Text>
          <TouchableOpacity
            style={[styles.primaryButton, isExporting && styles.disabledButton]}
            onPress={() => handleExport('xlsx')}
            disabled={isExporting}
          >
            <Text style={styles.primaryButtonText}>Exportar XLSX</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.secondaryButton, isExporting && styles.disabledButton]}
            onPress={() => handleExport('csv')}
            disabled={isExporting}
          >
            <Text style={styles.secondaryButtonText}>Exportar CSV</Text>
          </TouchableOpacity>
          {initialCollectionId ? (
            <TouchableOpacity
              style={styles.primaryButton}
              onPress={() => onExitRef.current?.()}
            >
              <Text style={styles.primaryButtonText}>
                Voltar às Avaliações Salvas
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.discardButton} onPress={restart}>
              <Text style={styles.discardButtonText}>
                Nova tentativa / avaliação
              </Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (view === 'history') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#F4F7F5" />
        <ScrollView contentContainerStyle={styles.container}>
          {header(() => setView('setup'), 'Configuração')}
          <Text style={styles.title}>Histórico postural</Text>
          {savedCollections.length === 0 ? (
            <Text style={styles.emptyChart}>Nenhuma avaliação postural salva.</Text>
          ) : (
            savedCollections.map((item) => (
              <View style={styles.historyCard} key={item.id}>
                <Text style={styles.historyTitle}>{item.participant.id}</Text>
                <Text style={styles.statusText}>
                  {item.condition === 'custom'
                    ? item.customCondition
                    : CONDITION_LABELS[item.condition]}
                </Text>
                <Text style={styles.statusText}>
                  {new Date(item.timestamp).toLocaleString()} · {item.metrics.fullSampleCount} leituras ·{' '}
                  {item.metrics.effectiveSamplingHz?.toFixed(1) ?? '—'} Hz
                  {' · '}amostras nativas: {item.sensorReadingsCount ?? '—'}
                </Text>
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={() => openSavedCollection(item)}
                >
                  <Text style={styles.secondaryButtonText}>Ver resultados</Text>
                </TouchableOpacity>
                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={styles.secondaryButton}
                    onPress={() => handleExport('xlsx', item)}
                  >
                    <Text style={styles.secondaryButtonText}>XLSX</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryButton}
                    onPress={() => handleExport('csv', item)}
                  >
                    <Text style={styles.secondaryButtonText}>CSV</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
          <TouchableOpacity style={styles.primaryButton} onPress={() => setView('setup')}>
            <Text style={styles.primaryButtonText}>Nova avaliação</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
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
        {header(onExit, 'Protocolos')}
        <Text style={styles.title}>Configuração postural</Text>
        <Text style={styles.subtitle}>
          Identificação mínima; use código anônimo. Os dados ficam no dispositivo.
        </Text>
        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>Participante</Text>
          <Text style={styles.fieldLabel}>Código anônimo *</Text>
          <TextInput
            style={styles.input}
            value={participantId}
            onChangeText={setParticipantId}
            placeholder="Ex.: P001"
            autoCapitalize="characters"
          />
          <View style={styles.inputRow}>
            <View style={styles.inputColumn}>
              <Text style={styles.fieldLabel}>Idade (opcional)</Text>
              <TextInput
                style={styles.input}
                value={age}
                onChangeText={(value) => setAge(value.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                placeholder="anos"
              />
            </View>
            <View style={styles.inputColumn}>
              <Text style={styles.fieldLabel}>Gênero (opcional)</Text>
              <TextInput
                style={styles.input}
                value={gender}
                onChangeText={setGender}
                placeholder="Opcional"
              />
            </View>
          </View>
          <Text style={styles.fieldLabel}>Histórico de quedas (opcional)</Text>
          <TextInput
            style={styles.input}
            value={fallsHistory}
            onChangeText={setFallsHistory}
            placeholder="Ex.: número/período ou não informado"
          />
          <Text style={styles.fieldLabel}>Escore PPA (opcional)</Text>
          <TextInput
            style={styles.input}
            value={ppaScore}
            onChangeText={(value) => setPpaScore(value.replace(/[^0-9.,-]/g, ''))}
            keyboardType="decimal-pad"
            placeholder="Se aplicável"
          />
          <Text style={styles.fieldLabel}>Observações clínicas (opcional)</Text>
          <TextInput
            style={[styles.input, styles.multilineInput]}
            value={observations}
            onChangeText={setObservations}
            multiline
            placeholder="Evite dados diretamente identificáveis."
          />
        </View>

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>Condição estática</Text>
          {CONDITION_OPTIONS.map((item) => (
            <ChoiceRow
              key={item.value}
              label={item.label}
              selected={condition === item.value}
              onPress={() => setCondition(item.value)}
            />
          ))}
          {condition === 'custom' && (
            <TextInput
              style={styles.input}
              value={customCondition}
              onChangeText={setCustomCondition}
              placeholder="Descreva a condição"
            />
          )}
          {(condition.includes('dual-task')) && (
            <Text style={styles.smallNote}>
              Defina previamente a tarefa e mantenha o mesmo procedimento entre tentativas.
            </Text>
          )}
        </View>

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>Parâmetros da coleta</Text>
          <Text style={styles.fieldLabel}>Duração (20 a 30 s; padrão 30 s)</Text>
          <TextInput
            style={styles.input}
            value={durationSeconds}
            onChangeText={(value) => setDurationSeconds(value.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
          />
          <Text style={styles.fieldLabel}>Frequência alvo</Text>
          <View style={styles.choiceRow}>
            <Text style={styles.statusText}>
              Configurada na tela inicial: {samplingIntervalMs} ms (
              {targetRate.toFixed(1)} Hz)
            </Text>
          </View>
          <Text style={styles.smallNote}>
            A frequência é solicitada ao sistema. A taxa efetiva depende do aparelho e será medida e exportada.
          </Text>
          <Text style={styles.fieldLabel}>Posicionamento do aparelho</Text>
          {DEVICE_POSITIONS.map((item) => (
            <ChoiceRow
              key={item.value}
              label={item.label}
              selected={devicePosition === item.value}
              onPress={() => {
                if (devicePosition !== item.value) {
                  setDevicePosition(item.value);
                  setCalibrationPassed(false);
                  setAxisDirectionsVerified(false);
                  setCalibrationStatus('Posicionamento alterado; repita as verificações.');
                }
              }}
            />
          ))}
        </View>

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>Mapeamento dos eixos anatômicos</Text>
          <Text style={styles.smallNote}>
            Em retrato, confira a orientação física do aparelho. Associe cada eixo anatômico a um eixo do sensor, sem repetir eixo.
          </Text>
          {[
            ['ml', 'Médio-lateral (ML)'],
            ['ap', 'Anteroposterior (AP)'],
            ['vertical', 'Vertical'],
          ].map(([axis, label]) => (
            <TouchableOpacity
              key={axis}
              style={styles.mappingRow}
              onPress={() => updateAxisMapping(axis)}
              accessibilityRole="button"
            >
              <Text style={styles.mappingLabel}>{label}</Text>
              <Text style={styles.mappingValue}>
                {axisMapping[axis].toUpperCase()} ↻
              </Text>
            </TouchableOpacity>
          ))}
          <Text style={styles.smallNote}>
            Calibração prática: fixe o celular firmemente, confirme o vetor de gravidade em repouso; peça movimentos pequenos direita–esquerda (ML) e frente–trás (AP), verificando o eixo/sentido no posicionamento escolhido. Não interprete gravidade projetada por inclinação como oscilação ML.
          </Text>
          <TouchableOpacity
            style={[styles.secondaryButton, isCalibrating && styles.disabledButton]}
            onPress={runCalibrationCheck}
            disabled={isCalibrating}
          >
            <Text style={styles.secondaryButtonText}>
              {isCalibrating ? 'Verificando…' : 'Verificar sensores e gravidade em repouso'}
            </Text>
          </TouchableOpacity>
          <Text style={styles.statusText}>{calibrationStatus}</Text>
          {gravityMagnitude !== null && (
            <Text style={styles.statusText}>
              Gravidade média: {(gravityMagnitude / GRAVITY_M_S2).toFixed(3)} g
            </Text>
          )}
          {gravityVector !== null && (
            <Text style={styles.statusText}>
              Projeção média ML/AP/Vertical: {gravityVector.ml.toFixed(2)} /{' '}
              {gravityVector.ap.toFixed(2)} / {gravityVector.vertical.toFixed(2)} m/s²
            </Text>
          )}
          <TouchableOpacity
            style={[
              styles.secondaryButton,
              axisDirectionsVerified && styles.choiceSelected,
            ]}
            onPress={() => {
              Alert.alert(
                'Confirmar mapeamento anatômico',
                'Você verificou o sentido do eixo ML com movimento direita–esquerda e do eixo AP com movimento frente–trás, mantendo a posição de teste?',
                [
                  { text: 'Ainda não', style: 'cancel' },
                  {
                    text: 'Confirmar',
                    onPress: () => setAxisDirectionsVerified(true),
                  },
                ]
              );
            }}
          >
            <Text style={styles.secondaryButtonText}>
              {axisDirectionsVerified
                ? 'Sentidos ML/AP verificados'
                : 'Confirmar verificação prática dos eixos'}
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.primaryButton}
          onPress={() => {
            if (!validateSetup()) return;
            setRunState('ready');
            setView('execution');
          }}
        >
          <Text style={styles.primaryButtonText}>Continuar para execução</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondaryButton} onPress={showHistory}>
          <Text style={styles.secondaryButtonText}>Histórico postural</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F4F7F5' },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    padding: 24,
  },
  container: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 30,
    gap: 14,
  },
  backButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  backButtonText: { color: '#075E3B', fontSize: 17, fontWeight: '700' },
  title: {
    color: '#142D25',
    fontSize: 27,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: { color: '#40564D', fontSize: 15, lineHeight: 22, textAlign: 'center' },
  formCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4DFD9',
    borderRadius: 16,
    padding: 16,
    gap: 9,
  },
  sectionTitle: { color: '#142D25', fontSize: 19, fontWeight: '800' },
  fieldLabel: { color: '#263D34', fontSize: 14, fontWeight: '700', marginTop: 3 },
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
  multilineInput: { minHeight: 90, paddingVertical: 10, textAlignVertical: 'top' },
  inputRow: { flexDirection: 'row', gap: 10 },
  inputColumn: { flex: 1, gap: 6 },
  choice: {
    minHeight: 42,
    justifyContent: 'center',
    backgroundColor: '#F8FAF9',
    borderWidth: 1,
    borderColor: '#D4DFD9',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  choiceSelected: { backgroundColor: '#E4EFE9', borderColor: '#075E3B' },
  choiceText: { color: '#40564D', fontSize: 14 },
  choiceTextSelected: { color: '#075E3B', fontWeight: '800' },
  choiceRow: { gap: 6 },
  smallNote: { color: '#52645C', fontSize: 13, lineHeight: 19 },
  mappingRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#E4EBE7',
  },
  mappingLabel: { color: '#263D34', fontSize: 15, fontWeight: '600' },
  mappingValue: { color: '#075E3B', fontSize: 16, fontWeight: '800' },
  secondaryButton: {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#E4EFE9',
    borderWidth: 1,
    borderColor: '#C4D8CC',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  secondaryButtonText: { color: '#075E3B', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  primaryButton: {
    minHeight: 58,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#075E3B',
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  primaryButtonCompact: {
    flex: 1,
    minHeight: 58,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#075E3B',
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  discardButton: {
    minHeight: 50,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FCE8E6',
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  discardButtonText: { color: '#B42318', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  disabledButton: { opacity: 0.5 },
  conditionBanner: {
    color: '#075E3B',
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
  },
  instruction: { color: '#263D34', fontSize: 16, lineHeight: 23, textAlign: 'center' },
  timerCard: {
    alignItems: 'center',
    backgroundColor: '#142D25',
    borderRadius: 18,
    padding: 22,
    gap: 6,
  },
  timerValue: { color: '#FFFFFF', fontSize: 52, fontWeight: '800', fontVariant: ['tabular-nums'] },
  timerCaption: { color: '#E4EFE9', fontSize: 16, textAlign: 'center' },
  statusCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4DFD9',
    borderRadius: 14,
    padding: 14,
    gap: 6,
  },
  statusText: { color: '#40564D', fontSize: 14, lineHeight: 20 },
  warningText: { color: '#9A3412', fontSize: 14, fontWeight: '700', lineHeight: 20 },
  actionsRow: { flexDirection: 'row', gap: 10 },
  countdown: { color: '#142D25', fontSize: 74, fontWeight: '800', textAlign: 'center' },
  metricAxisCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4DFD9',
    borderRadius: 14,
    padding: 14,
    gap: 6,
  },
  metricAxisTitle: { color: '#142D25', fontSize: 18, fontWeight: '800', marginBottom: 3 },
  metricLine: { color: '#40564D', fontSize: 13, lineHeight: 19 },
  emptyChart: { color: '#52645C', fontSize: 15, padding: 18, textAlign: 'center' },
  chartLegend: { flexDirection: 'row', justifyContent: 'center', gap: 16 },
  privacyNote: { backgroundColor: '#FFF8E1', borderRadius: 12, padding: 12 },
  historyCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4DFD9',
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  historyTitle: { color: '#142D25', fontSize: 18, fontWeight: '800' },
});
