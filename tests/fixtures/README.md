# Test fixtures

`broken-webgpu-worker.js` is the real detection worker with WebGPU devices that always fail.
`failing-inference-worker.js` is the same worker with frames that fail after the first few.

`webcam-person.mjpeg` is one 1280x720 frame that Chrome plays in a loop as a fake webcam. It shows
one person with a visible face: NASA's portrait of astronaut Eileen Collins, scaled onto a gray
background. NASA released the photo into the public domain; it was taken from
[scikit-image](https://github.com/scikit-image/scikit-image/blob/v0.25.2/skimage/data/astronaut.png).

`webcam-user-and-visitor.mjpeg` is made from the same photo: a large copy as the user in front of the
camera, and a small mirrored copy as a visitor behind them.
