// The real detection worker, whose person detector fails after the first few frames.
import '/src/worker/vision-worker.js';

const { getImageData } = OffscreenCanvasRenderingContext2D.prototype;
let frames = 0;
OffscreenCanvasRenderingContext2D.prototype.getImageData = function (x, y, w, h) {
  // Only the person detector reads 640x640; the face stage reads person crops, more often on slow machines.
  if (w === 640 && h === 640) frames += 1;
  if (frames > 8) throw new Error('simulated inference failure');
  return getImageData.call(this, x, y, w, h);
};
