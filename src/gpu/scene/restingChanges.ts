/**
 * What the renderer passes over without a look (RestingObjects) says so when
 * it changes after all: a mesh, geometry or material marked `resting` counts
 * its change here, and drops the mark.
 */
export const restingChanges = { count: 0 };
