import { Vector3, type Vector3Like as Vec3 } from 'three';

const _temp = new Vector3();

export class VectorUtils {
	static readonly AxisY: Readonly<Vec3> = { x: 0, y: 1, z: 0 };
	static readonly Forward: Readonly<Vec3> = { x: 0, y: 0, z: -1 };
	static readonly Right: Readonly<Vec3> = { x: 1, y: 0, z: 0 };

	static projectOntoNormalPlaneInPlace(
		direction: Vector3, // assumed normalized
		normal: Vector3, // assumed normalized
	): Vector3 {
		_temp.copy(direction);
		direction.addScaledVector(normal, -1 * direction.dot(normal));

		if (direction.lengthSq() < 1e-12) {
			return direction.copy(_temp);
		}
		return direction.normalize();
	}
}
