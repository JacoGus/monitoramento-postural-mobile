export type AnatomicalAxis = 'ml' | 'ap' | 'vertical';
export type DeviceAxis = 'x' | 'y' | 'z';
export type SignedDeviceAxis = DeviceAxis | `-${DeviceAxis}`;

export type AxisMapping = Record<AnatomicalAxis, SignedDeviceAxis>;

export type BalanceCondition =
  | 'eyes-open'
  | 'eyes-open-dual-task'
  | 'eyes-closed'
  | 'eyes-closed-dual-task'
  | 'semi-tandem'
  | 'tandem'
  | 'single-leg'
  | 'custom';

export interface ParticipantMetadata {
  id: string;
  age: number | null;
  gender: string;
  fallsHistory: string;
  ppaScore: number | null;
  observations: string;
}

export interface CollectionParticipant {
  id?: string;
  name: string;
  documentId?: string;
  posturalId?: string;
}

export interface GyroscopeReading {
  elapsedMs: number;
  x: number;
  y: number;
  z: number;
  phase?: 'Estatico' | 'Dinamico' | 'Estático' | 'Dinâmico';
}

export interface LegacyAssessmentMetrics {
  durationSeconds: number;
  readingCount: number;
  rmsX: number | null;
  rmsY: number | null;
  confidenceEllipseArea95: number | null;
  meanAbsoluteJerk: number | null;
  meanSwayVelocity: number | null;
}

export interface LegacyCollection {
  id: string;
  orderNumber?: number;
  protocol?: 'cervical';
  timestamp: string;
  participant: CollectionParticipant;
  testType: string;
  collectionType: 'padrao' | 'avaliacao';
  durationSeconds: number | null;
  readings: GyroscopeReading[];
  metrics?: LegacyAssessmentMetrics;
}

export interface GyroscopeSamplingConfiguration {
  intervalMs: number;
  requestedFrequencyHz: number;
}

export interface PosturalSample {
  timestampMs: number;
  elapsedMs: number;
  accelerometerTimestampMs: number;
  gyroscopeTimestampMs: number;
  accelerometerSourceStartMs: number;
  accelerometerSourceEndMs: number;
  gyroscopeSourceStartMs: number;
  gyroscopeSourceEndMs: number;
  interpolated: boolean;
  accXRaw: number;
  accYRaw: number;
  accZRaw: number;
  accXLinear: number;
  accYLinear: number;
  accZLinear: number;
  gyroX: number;
  gyroY: number;
  gyroZ: number;
  quaternionW: number;
  quaternionX: number;
  quaternionY: number;
  quaternionZ: number;
  accMLRaw: number;
  accAPRaw: number;
  accVerticalRaw: number;
  accML: number;
  accAP: number;
  accVertical: number;
  gyroML: number;
  gyroAP: number;
  gyroVertical: number;
}

export interface RawSensorSample {
  sensor: 'accelerometer' | 'gyroscope';
  timestampMs: number;
  x: number;
  y: number;
  z: number;
  units: 'g' | 'rad/s';
}

export interface AxisStatistics {
  mean: number;
  meanAbsolute: number;
  standardDeviation: number;
  rms: number;
  peakToPeak: number;
  peakAbsolute: number;
  peakSigned: number;
  peakElapsedMs: number;
  peakG: number;
  peakPercentG: number;
}

export interface PosturalMetrics {
  durationSeconds: number;
  fullSampleCount: number;
  analyzedSampleCount: number;
  excludedStartSeconds: number;
  excludedEndSeconds: number;
  effectiveSamplingHz: number | null;
  jerkMeanMagnitude: number | null;
  axes: Record<AnatomicalAxis, AxisStatistics>;
}

export interface PosturalCollection {
  id: string;
  orderNumber?: number;
  protocol: 'postural';
  timestamp: string;
  participant: ParticipantMetadata & { name: string; documentId: string };
  testType: string;
  collectionType: 'avaliacao';
  condition: BalanceCondition;
  customCondition: string;
  durationSeconds: number;
  requestedSamplingHz: number;
  effectiveSamplingHz: number | null;
  devicePosition: string;
  axisMapping: AxisMapping;
  accelerationSource: 'complementary-accel-gyro-fusion';
  sensorRates: {
    accelerometerHz: number | null;
    gyroscopeHz: number | null;
  };
  artifactDetected: boolean;
  metrics: PosturalMetrics;
  readings: PosturalSample[];
  sensorReadings: RawSensorSample[];
}
