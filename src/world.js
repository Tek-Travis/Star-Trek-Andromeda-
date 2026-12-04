// Legacy world-data compatibility module.
//
// Galaxy visuals are owned by galaxy.js and created by scene.js:
// - rotating bottom and top gas/nebula/dust layers;
// - a fixed middle layer with steady background stars, 25 twinkling
//   destination stars, and decorative asteroid streams;
// - the sunset core and visual central supermassive black hole.
//
// Do not generate a second galaxy, destination list, planets, stations,
// resource deposits, or random hazard events in this module.
// Solar-system generation and random hazard events are not implemented here.

// Preserve all previous named exports for modules that may still import them.
// Empty mutable arrays maintain the previous export types. No objects are
// generated or populated here. Future system maps should own their own data.
const gasClouds = [];
const bodies = [];
const resources = [];

// Transparent compatibility placeholder ONLY. It is not a galaxy texture,
// must not be used as the visible backdrop, and has no drawing side effects.
// The rewritten scene.js does not use this canvas.
const galaxyCanvas = document.createElement('canvas');
galaxyCanvas.width = 1;
galaxyCanvas.height = 1;

export { galaxyCanvas, gasClouds, bodies, resources };
