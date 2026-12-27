// A skirt, shaped to how whoever's in it stands (src/npc/skirt.ts, which this follows line for line). In the script engine
// it took 50 ms a frame, and one's never far away in a town.
#pragma once

#include <cstddef>

/** The numbers a pose is: for the left leg, the right and the body, where it's moved to (3), its turns (3) and the matrix
 * of them (9, by columns); then how the hem swings. */
constexpr size_t SKIRT_POSE = 46;

/** Its points and which way they face, three numbers each, from its `cut` (skirt.ts skirtSpec) and the `pose`. False, and
 * nothing written, if the cut's not whole or `room` (in floats) isn't what it needs. */
bool drapeSkirt(const float* cut, size_t size, const float* pose, float* position, float* normal, size_t room);
