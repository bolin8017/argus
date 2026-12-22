// The real detection worker on a machine whose GPU refuses to start.
// The import runs first; the patch lands before the first message is handled.
import '/src/worker/vision-worker.js';

if (self.GPUAdapter) {
  GPUAdapter.prototype.requestDevice = async () => {
    throw new Error('no device');
  };
}
