import type { QuaternionLike, Vector3, Vector3Like } from 'three';
import type { WheelState } from './VehicleTypes';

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

export class VehicleTire {
	static getProjectedForward(
		out: Vector3,
		steerAngle: number,
		chassisRotation: QuaternionLike,
		contactNormal: Vector3Like,
	) {
		out
			.copy(Direction.FORWARD)
			.applyAxisAngle(Direction.UP, steerAngle)
			.applyQuaternion(chassisRotation);

		const normalProjectionScale = -out.dot(contactNormal);
		out.addScaledVector(contactNormal, normalProjectionScale);
		if (out.lengthSq() < 1e-6) {
			return false;
		}
		out.normalize();
		return true;
	}

	static getTotalNormalForce(wheelStates: WheelState[]) {
		let totalNormalForce = 0;
		for (let i = 0; i < wheelStates.length; i += 1) {
			const state = wheelStates[i];
			if (state.isGrounded && state.normalForce > 0) {
				totalNormalForce += state.normalForce;
			}
		}
		return totalNormalForce;
	}
}
