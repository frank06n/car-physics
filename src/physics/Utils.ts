import type { Vector3Like } from 'three';

type ConstVec3 = Readonly<Vector3Like>;
const vec = (x: number, y: number, z: number): ConstVec3 => Object.freeze({ x, y, z });

export const Direction = Object.freeze({
	UP: vec(0, 1, 0),
	FORWARD: vec(0, 0, -1),
	RIGHT: vec(1, 0, 0),
});

export const Rotation = Object.freeze({
	IDENTITY: Object.freeze({ x: 0, y: 0, z: 0, w: 1 }),
});
