import { Accelerometer, Gyroscope } from 'expo-sensors';
import { GRAVITY_M_S2 } from '../biomechanics/posturalMetrics';

const MAX_BUFFER_LENGTH = 256;
const GRAVITY_FILTER_TIME_CONSTANT_SECONDS = 0.6;
const MAX_ORIENTATION_STEP_SECONDS = 0.1;
const SENSOR_RATE_WINDOW = 20;
const COMPLEMENTARY_GYROSCOPE_WEIGHT = 0.98;

const isValidMeasurement = (measurement) =>
  measurement &&
  Number.isFinite(measurement.timestamp) &&
  Number.isFinite(measurement.x) &&
  Number.isFinite(measurement.y) &&
  Number.isFinite(measurement.z);

const trimBuffer = (buffer, minimumTimestamp) => {
  while (
    buffer.length > 2 &&
    buffer[1].timestamp < minimumTimestamp
  ) {
    buffer.shift();
  }
  if (buffer.length > MAX_BUFFER_LENGTH) {
    buffer.splice(0, buffer.length - MAX_BUFFER_LENGTH);
  }
};

const interpolateMeasurement = (buffer, timestamp) => {
  if (buffer.length < 2) return null;
  let rightIndex = buffer.findIndex((measurement) => measurement.timestamp >= timestamp);
  if (rightIndex < 0) return null;
  if (rightIndex === 0) {
    if (buffer[0].timestamp !== timestamp) return null;
    rightIndex = 1;
  }

  const left = buffer[rightIndex - 1];
  const right = buffer[rightIndex];
  const span = right.timestamp - left.timestamp;
  if (span <= 0 || timestamp < left.timestamp) return null;
  const ratio = (timestamp - left.timestamp) / span;
  const exact = timestamp === left.timestamp || timestamp === right.timestamp;

  return {
    timestamp,
    sourceStartTimestamp: left.timestamp,
    sourceEndTimestamp: right.timestamp,
    x: left.x + (right.x - left.x) * ratio,
    y: left.y + (right.y - left.y) * ratio,
    z: left.z + (right.z - left.z) * ratio,
    interpolated: !exact,
  };
};

const median = (values) => {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
};

const calculateRate = (timestamps) => {
  if (timestamps.length < 3) return null;
  const intervals = [];
  for (let index = 1; index < timestamps.length; index += 1) {
    const delta = timestamps[index] - timestamps[index - 1];
    if (delta > 0) intervals.push(delta);
  }
  const intervalMs = median(intervals);
  return intervalMs ? 1000 / intervalMs : null;
};

const normalizeQuaternion = (quaternion) => {
  const magnitude = Math.hypot(...quaternion);
  return magnitude === 0
    ? [1, 0, 0, 0]
    : quaternion.map((component) => component / magnitude);
};

const integrateQuaternion = (quaternion, angularVelocity, deltaSeconds) => {
  const [w, x, y, z] = quaternion;
  const [wx, wy, wz] = angularVelocity;
  const halfDelta = deltaSeconds / 2;
  return normalizeQuaternion([
    w + (-x * wx - y * wy - z * wz) * halfDelta,
    x + (w * wx + y * wz - z * wy) * halfDelta,
    y + (w * wy - x * wz + z * wx) * halfDelta,
    z + (w * wz + x * wy - y * wx) * halfDelta,
  ]);
};

const quaternionFromGravity = (gravity) => {
  const magnitude = Math.hypot(...gravity);
  if (magnitude === 0) return [1, 0, 0, 0];
  const [x, y, z] = gravity.map((component) => component / magnitude);
  const dot = z;
  if (dot < -0.999999) return [0, 1, 0, 0];
  return normalizeQuaternion([1 + dot, y, -x, 0]);
};

const fuseOrientation = (gyroscopeOrientation, accelerometerOrientation) => {
  const dot = gyroscopeOrientation.reduce(
    (sum, component, index) =>
      sum + component * accelerometerOrientation[index],
    0
  );
  const correction =
    dot < 0
      ? accelerometerOrientation.map((component) => -component)
      : accelerometerOrientation;
  return normalizeQuaternion(
    gyroscopeOrientation.map(
      (component, index) =>
        COMPLEMENTARY_GYROSCOPE_WEIGHT * component +
        (1 - COMPLEMENTARY_GYROSCOPE_WEIGHT) * correction[index]
    )
  );
};

const rotateVector = (vector, quaternion) => {
  const [w, x, y, z] = quaternion;
  const [vx, vy, vz] = vector;
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [
    vx + w * tx + y * tz - z * ty,
    vy + w * ty + z * tx - x * tz,
    vz + w * tz + x * ty - y * tx,
  ];
};

const mapSignedAxis = (vector, axisToken) => {
  const sign = axisToken.startsWith('-') ? -1 : 1;
  return sign * vector[axisToken.replace('-', '')];
};

const applyAxisMapping = (vector, mapping) => ({
  ml: mapSignedAxis(vector, mapping.ml),
  ap: mapSignedAxis(vector, mapping.ap),
  vertical: mapSignedAxis(vector, mapping.vertical),
});

export async function assertPosturalSensorsAvailable() {
  const [accelerometerAvailable, gyroscopeAvailable] = await Promise.all([
    Accelerometer.isAvailableAsync(),
    Gyroscope.isAvailableAsync(),
  ]);

  if (!accelerometerAvailable || !gyroscopeAvailable) {
    const unavailable = [
      !accelerometerAvailable && 'acelerômetro',
      !gyroscopeAvailable && 'giroscópio',
    ].filter(Boolean);
    throw new Error(
      `Sensor indisponível neste dispositivo: ${unavailable.join(' e ')}.`
    );
  }
}

/**
 * Assina os dois sensores Expo e interpola as leituras em uma grade temporal comum.
 * Timestamps Expo (segundos) são convertidos para ms; aceleração de g para m/s²;
 * giroscópio permanece em rad/s.
 *
 * @param {{ intervalMs: number, axisMapping: import('../types/assessment').AxisMapping, onSample: (sample: import('../types/assessment').PosturalSample) => void, onRawSample: (sample: import('../types/assessment').RawSensorSample) => void, onRate: (rates: { accelerometerHz: number | null, gyroscopeHz: number | null }) => void }} options
 */
export function createPosturalSensorSession({
  intervalMs,
  axisMapping,
  onSample,
  onRawSample,
  onRate,
}) {
  const accelerometerBuffer = [];
  const gyroscopeBuffer = [];
  const accelerometerTimestamps = [];
  const gyroscopeTimestamps = [];
  let nextGridTimestamp = null;
  let segmentStartTimestamp = null;
  let activeElapsedOffsetMs = 0;
  let lastEmittedElapsedMs = 0;
  let lastOrientationTimestamp = null;
  let quaternion = [1, 0, 0, 0];
  let gravityEstimate = null;
  let isActive = true;
  let stopped = false;

  const appendTimestamp = (timestamps, timestamp) => {
    if (timestamps[timestamps.length - 1] === timestamp) return;
    timestamps.push(timestamp);
    if (timestamps.length > SENSOR_RATE_WINDOW) timestamps.shift();
  };

  const emitAlignedSamples = () => {
    if (
      accelerometerBuffer.length < 2 ||
      gyroscopeBuffer.length < 2 ||
      stopped ||
      !isActive
    ) {
      return;
    }

    if (nextGridTimestamp === null) {
      nextGridTimestamp = Math.max(
        accelerometerBuffer[0].timestamp,
        gyroscopeBuffer[0].timestamp
      );
    }

    const latestCommonTimestamp = Math.min(
      accelerometerBuffer[accelerometerBuffer.length - 1].timestamp,
      gyroscopeBuffer[gyroscopeBuffer.length - 1].timestamp
    );

    while (nextGridTimestamp <= latestCommonTimestamp) {
      const acceleration = interpolateMeasurement(
        accelerometerBuffer,
        nextGridTimestamp
      );
      const rotation = interpolateMeasurement(
        gyroscopeBuffer,
        nextGridTimestamp
      );
      if (!acceleration || !rotation) {
        nextGridTimestamp += intervalMs;
        continue;
      }

      if (segmentStartTimestamp === null) {
        segmentStartTimestamp = nextGridTimestamp;
      }
      const elapsedMs =
        activeElapsedOffsetMs + nextGridTimestamp - segmentStartTimestamp;
      const accelerationRaw = [
        acceleration.x * GRAVITY_M_S2,
        acceleration.y * GRAVITY_M_S2,
        acceleration.z * GRAVITY_M_S2,
      ];
      const deltaSeconds =
        lastOrientationTimestamp === null
          ? intervalMs / 1000
          : Math.min(
              MAX_ORIENTATION_STEP_SECONDS,
              Math.max(
                0,
                (nextGridTimestamp - lastOrientationTimestamp) / 1000
              )
            );
      const gyro = [rotation.x, rotation.y, rotation.z];

      if (gravityEstimate === null) {
        gravityEstimate = accelerationRaw.slice();
      } else {
        const alpha =
          deltaSeconds /
          (GRAVITY_FILTER_TIME_CONSTANT_SECONDS + deltaSeconds);
        gravityEstimate = gravityEstimate.map(
          (gravity, index) =>
            gravity + alpha * (accelerationRaw[index] - gravity)
        );
      }

      const gyroscopeOrientation = integrateQuaternion(
        quaternion,
        gyro,
        deltaSeconds
      );
      quaternion = fuseOrientation(
        gyroscopeOrientation,
        quaternionFromGravity(gravityEstimate)
      );
      const inverseOrientation = [
        quaternion[0],
        -quaternion[1],
        -quaternion[2],
        -quaternion[3],
      ];
      const gravityInDevice = rotateVector(
        [0, 0, GRAVITY_M_S2],
        inverseOrientation
      );
      const accelerationLinear = accelerationRaw.map(
        (value, index) => value - gravityInDevice[index]
      );
      const rawBody = applyAxisMapping(
        { x: accelerationRaw[0], y: accelerationRaw[1], z: accelerationRaw[2] },
        axisMapping
      );
      const linearBody = applyAxisMapping(
        {
          x: accelerationLinear[0],
          y: accelerationLinear[1],
          z: accelerationLinear[2],
        },
        axisMapping
      );
      const gyroBody = applyAxisMapping(
        { x: gyro[0], y: gyro[1], z: gyro[2] },
        axisMapping
      );

      onSample({
        timestampMs: nextGridTimestamp,
        elapsedMs,
        accelerometerTimestampMs: acceleration.timestamp,
        gyroscopeTimestampMs: rotation.timestamp,
        accelerometerSourceStartMs: acceleration.sourceStartTimestamp,
        accelerometerSourceEndMs: acceleration.sourceEndTimestamp,
        gyroscopeSourceStartMs: rotation.sourceStartTimestamp,
        gyroscopeSourceEndMs: rotation.sourceEndTimestamp,
        interpolated: acceleration.interpolated || rotation.interpolated,
        accXRaw: accelerationRaw[0],
        accYRaw: accelerationRaw[1],
        accZRaw: accelerationRaw[2],
        accXLinear: accelerationLinear[0],
        accYLinear: accelerationLinear[1],
        accZLinear: accelerationLinear[2],
        gyroX: gyro[0],
        gyroY: gyro[1],
        gyroZ: gyro[2],
        quaternionW: quaternion[0],
        quaternionX: quaternion[1],
        quaternionY: quaternion[2],
        quaternionZ: quaternion[3],
        accMLRaw: rawBody.ml,
        accAPRaw: rawBody.ap,
        accVerticalRaw: rawBody.vertical,
        accML: linearBody.ml,
        accAP: linearBody.ap,
        accVertical: linearBody.vertical,
        gyroML: gyroBody.ml,
        gyroAP: gyroBody.ap,
        gyroVertical: gyroBody.vertical,
      });

      lastEmittedElapsedMs = elapsedMs;
      lastOrientationTimestamp = nextGridTimestamp;
      nextGridTimestamp += intervalMs;
    }

    trimBuffer(accelerometerBuffer, nextGridTimestamp);
    trimBuffer(gyroscopeBuffer, nextGridTimestamp);
    onRate({
      accelerometerHz: calculateRate(accelerometerTimestamps),
      gyroscopeHz: calculateRate(gyroscopeTimestamps),
    });
  };

  Accelerometer.setUpdateInterval(intervalMs);
  Gyroscope.setUpdateInterval(intervalMs);
  const accelerometerSubscription = Accelerometer.addListener((measurement) => {
    if (!isActive || stopped || !isValidMeasurement(measurement)) return;
    const timestampMs = measurement.timestamp * 1000;
    accelerometerBuffer.push({
      timestamp: timestampMs,
      x: measurement.x,
      y: measurement.y,
      z: measurement.z,
    });
    onRawSample({
      sensor: 'accelerometer',
      timestampMs,
      x: measurement.x,
      y: measurement.y,
      z: measurement.z,
      units: 'g',
    });
    appendTimestamp(accelerometerTimestamps, timestampMs);
    emitAlignedSamples();
  });
  const gyroscopeSubscription = Gyroscope.addListener((measurement) => {
    if (!isActive || stopped || !isValidMeasurement(measurement)) return;
    const timestampMs = measurement.timestamp * 1000;
    gyroscopeBuffer.push({
      timestamp: timestampMs,
      x: measurement.x,
      y: measurement.y,
      z: measurement.z,
    });
    onRawSample({
      sensor: 'gyroscope',
      timestampMs,
      x: measurement.x,
      y: measurement.y,
      z: measurement.z,
      units: 'rad/s',
    });
    appendTimestamp(gyroscopeTimestamps, timestampMs);
    emitAlignedSamples();
  });

  return {
    pause() {
      if (stopped || !isActive) return;
      activeElapsedOffsetMs = lastEmittedElapsedMs + intervalMs;
      isActive = false;
      accelerometerBuffer.length = 0;
      gyroscopeBuffer.length = 0;
      nextGridTimestamp = null;
      segmentStartTimestamp = null;
      lastOrientationTimestamp = null;
    },
    resume() {
      if (stopped || isActive) return;
      isActive = true;
      accelerometerBuffer.length = 0;
      gyroscopeBuffer.length = 0;
      nextGridTimestamp = null;
      segmentStartTimestamp = null;
      lastOrientationTimestamp = null;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      accelerometerSubscription.remove();
      gyroscopeSubscription.remove();
    },
  };
}
