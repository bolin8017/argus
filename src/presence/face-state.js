/**
 * Face alert state: records fresh face detector samples per person track.
 *
 * A track reaches the face level after `faceHits` samples inside `faceWindowMs`
 * and keeps it until that window holds no sample at all. Without the gap
 * between the two limits, an occasional missed face would drop the level and
 * raise it again, sounding a new alert each time.
 */

export class FacePresenceState {
  constructor() {
    /** @type {Map<number, number[]>} */
    this.samplesByTrackId = new Map();
    /** Tracks currently at the face level. @type {Set<number>} */
    this.qualified = new Set();
  }

  reset() {
    this.samplesByTrackId.clear();
    this.qualified.clear();
  }

  /**
   * @param {Array<{ trackId: number, fresh?: boolean }>} faces
   * @param {Set<number>} qualifyingTrackIds
   * @param {{ faceWindowMs: number, faceHits: number }} settings
   * @param {number} nowMs
   * @param {boolean} [personThresholdMet=true] when false, only expire old samples
   * @returns {{ present: boolean, pending: boolean }} pending: some samples, not yet enough
   */
  tick(faces, qualifyingTrackIds, settings, nowMs, personThresholdMet = true) {
    const windowStart = nowMs - settings.faceWindowMs;
    for (const [trackId, samples] of this.samplesByTrackId) {
      const recent = samples.filter((sampleMs) => sampleMs >= windowStart);
      if (recent.length) {
        this.samplesByTrackId.set(trackId, recent);
      } else {
        this.samplesByTrackId.delete(trackId);
        this.qualified.delete(trackId);
      }
    }

    if (personThresholdMet) {
      const seen = new Set(faces.filter((face) => face.fresh).map((face) => face.trackId));
      for (const trackId of seen) {
        if (!qualifyingTrackIds.has(trackId)) continue;
        const samples = this.samplesByTrackId.get(trackId) ?? [];
        samples.push(nowMs);
        this.samplesByTrackId.set(trackId, samples);
        if (samples.length >= settings.faceHits) this.qualified.add(trackId);
      }
    }

    const present = this.qualified.size > 0;
    return { present, pending: !present && this.samplesByTrackId.size > 0 };
  }
}
