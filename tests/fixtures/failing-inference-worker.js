// The real detection worker, whose frames all fail after the first few.
import '/src/worker/vision-worker.js';

const { getImageData } = OffscreenCanvasRenderingContext2D.prototype;
let calls = 0;
OffscreenCanvasRenderingContext2D.prototype.getImageData = function (...args) {
  calls += 1;
  if (calls > 8) throw new Error('simulated inference failure');
  return getImageData.apply(this, args);
};
