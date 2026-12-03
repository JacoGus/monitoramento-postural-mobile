const assert = require('node:assert/strict');
const test = require('node:test');
const { calculatePosturalMetrics } = require('./posturalMetrics');

const sample = (elapsedMs, accML, accAP = 0, accVertical = 0) => ({
  timestampMs: elapsedMs,
  elapsedMs,
  accelerometerTimestampMs: elapsedMs,
  gyroscopeTimestampMs: elapsedMs,
  accelerometerSourceStartMs: elapsedMs,
  accelerometerSourceEndMs: elapsedMs,
  gyroscopeSourceStartMs: elapsedMs,
  gyroscopeSourceEndMs: elapsedMs,
  accXRaw: 0,
  accYRaw: 0,
  accZRaw: 9.80665,
  accXLinear: accML,
  accYLinear: accAP,
  accZLinear: accVertical,
  gyroX: 0,
  gyroY: 0,
  gyroZ: 0,
  quaternionW: 1,
  quaternionX: 0,
  quaternionY: 0,
  quaternionZ: 0,
  accMLRaw: accML,
  accAPRaw: accAP,
  accVerticalRaw: accVertical,
  accML,
  accAP,
  accVertical,
  gyroML: 0,
  gyroAP: 0,
  gyroVertical: 0,
});

test('excludes the edge window, ignores invalid values, and reports signed peaks', () => {
  const readings = Array.from({ length: 11 }, (_, second) =>
    sample(second * 1000, second, second * 2, -second)
  );
  readings[5].accML = Number.NaN;

  const { readings: validReadings, metrics } = calculatePosturalMetrics(
    readings,
    {
      durationSeconds: 10,
      effectiveSamplingHz: 50,
    }
  );

  assert.equal(validReadings.length, 10);
  assert.equal(metrics.fullSampleCount, 10);
  assert.equal(metrics.analyzedSampleCount, 6);
  assert.equal(metrics.axes.ml.mean, 5);
  assert.equal(metrics.axes.ml.peakSigned, 8);
  assert.equal(metrics.axes.ml.peakElapsedMs, 8000);
  assert.equal(metrics.axes.ml.peakG, 8 / 9.80665);
  assert.equal(metrics.effectiveSamplingHz, 50);
});

test('calculates jerk from irregularly timestamped linear acceleration', () => {
  const { metrics } = calculatePosturalMetrics(
    [sample(0, 0), sample(400, 0.8), sample(1300, 2.6)],
    {
      durationSeconds: 1.3,
      edgeExclusionSeconds: 0,
    }
  );

  assert.ok(Math.abs(metrics.jerkMeanMagnitude - 2) < 1e-12);
});

test('rejects attempts with too few valid samples in the analysis window', () => {
  assert.throws(
    () =>
      calculatePosturalMetrics([sample(0, 0), sample(1000, 1)], {
        durationSeconds: 20,
      }),
    /leituras suficientes/
  );
});
