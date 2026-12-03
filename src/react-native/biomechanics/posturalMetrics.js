const GRAVITY_M_S2 = 9.80665;
const DEFAULT_EDGE_EXCLUSION_SECONDS = 2;
const AXES = ['ml', 'ap', 'vertical'];
const AXIS_SAMPLE_KEYS = {
  ml: 'accML',
  ap: 'accAP',
  vertical: 'accVertical',
};
const REQUIRED_SAMPLE_FIELDS = [
  'timestampMs',
  'elapsedMs',
  'accelerometerTimestampMs',
  'gyroscopeTimestampMs',
  'accelerometerSourceStartMs',
  'accelerometerSourceEndMs',
  'gyroscopeSourceStartMs',
  'gyroscopeSourceEndMs',
  'accXRaw',
  'accYRaw',
  'accZRaw',
  'accXLinear',
  'accYLinear',
  'accZLinear',
  'gyroX',
  'gyroY',
  'gyroZ',
  'quaternionW',
  'quaternionX',
  'quaternionY',
  'quaternionZ',
  'accMLRaw',
  'accAPRaw',
  'accVerticalRaw',
  'gyroML',
  'gyroAP',
  'gyroVertical',
];

const isFiniteSample = (sample) =>
  sample &&
  REQUIRED_SAMPLE_FIELDS.every((field) => Number.isFinite(sample[field])) &&
  AXES.every((axis) => Number.isFinite(sample[AXIS_SAMPLE_KEYS[axis]]));

const calculateAxisStatistics = (samples, axis) => {
  const key = AXIS_SAMPLE_KEYS[axis];
  const values = samples.map((sample) => sample[key]);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const meanAbsolute =
    values.reduce((sum, value) => sum + Math.abs(value), 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    Math.max(1, values.length - 1);
  const peakIndex = values.reduce(
    (bestIndex, value, index) =>
      Math.abs(value) > Math.abs(values[bestIndex]) ? index : bestIndex,
    0
  );
  const peakSigned = values[peakIndex];
  const peakAbsolute = Math.abs(peakSigned);

  return {
    mean,
    meanAbsolute,
    standardDeviation: Math.sqrt(variance),
    rms: Math.sqrt(
      values.reduce((sum, value) => sum + value ** 2, 0) / values.length
    ),
    peakToPeak: Math.max(...values) - Math.min(...values),
    peakAbsolute,
    peakSigned,
    peakElapsedMs: samples[peakIndex].elapsedMs,
    peakG: peakAbsolute / GRAVITY_M_S2,
    peakPercentG: (peakAbsolute / GRAVITY_M_S2) * 100,
  };
};

const calculateMeanJerkMagnitude = (samples) => {
  if (samples.length < 2) return null;

  let weightedJerk = 0;
  let totalDuration = 0;
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1];
    const current = samples[index];
    const deltaSeconds = (current.elapsedMs - previous.elapsedMs) / 1000;
    if (deltaSeconds <= 0) continue;

    const jerk = AXES.map((axis) => {
      const key = AXIS_SAMPLE_KEYS[axis];
      return (current[key] - previous[key]) / deltaSeconds;
    });
    const magnitude = Math.hypot(...jerk);
    weightedJerk += magnitude * deltaSeconds;
    totalDuration += deltaSeconds;
  }

  return totalDuration === 0 ? null : weightedJerk / totalDuration;
};

/**
 * Calcula métricas na janela de análise sem remover as leituras originais.
 * Os dois segundos iniciais e finais são excluídos das métricas, não da exportação.
 *
 * @param {import('../types/assessment').PosturalSample[]} inputReadings
 * @param {{ durationSeconds: number, effectiveSamplingHz?: number | null, edgeExclusionSeconds?: number }} options
 * @returns {{ readings: import('../types/assessment').PosturalSample[], metrics: import('../types/assessment').PosturalMetrics }}
 */
function calculatePosturalMetrics(inputReadings, options) {
  const {
    durationSeconds,
    effectiveSamplingHz = null,
    edgeExclusionSeconds = DEFAULT_EDGE_EXCLUSION_SECONDS,
  } = options;
  const readings = inputReadings.filter(isFiniteSample);
  const lowerBoundMs = edgeExclusionSeconds * 1000;
  const upperBoundMs = (durationSeconds - edgeExclusionSeconds) * 1000;
  const analyzed = readings.filter(
    (sample) =>
      sample.elapsedMs >= lowerBoundMs && sample.elapsedMs <= upperBoundMs
  );

  if (analyzed.length < 2) {
    throw new Error(
      'A tentativa não contém leituras suficientes após o recorte dos extremos.'
    );
  }

  const axes = AXES.reduce(
    (result, axis) => ({
      ...result,
      [axis]: calculateAxisStatistics(analyzed, axis),
    }),
    {}
  );

  return {
    readings,
    metrics: {
      durationSeconds,
      fullSampleCount: readings.length,
      analyzedSampleCount: analyzed.length,
      excludedStartSeconds: edgeExclusionSeconds,
      excludedEndSeconds: edgeExclusionSeconds,
      effectiveSamplingHz,
      jerkMeanMagnitude: calculateMeanJerkMagnitude(analyzed),
      axes,
    },
  };
}

module.exports = {
  DEFAULT_EDGE_EXCLUSION_SECONDS,
  GRAVITY_M_S2,
  calculatePosturalMetrics,
};
