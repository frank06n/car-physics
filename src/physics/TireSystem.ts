import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import type { PhysicsWorld } from './PhysicsWorld';
import type { WheelConfig, WheelState } from './VehicleTypes';
import { VectorUtils as VecU } from './VectorUtils';
import type { DebugDraw } from './DebugDraw';

/**
 * Tire system
 *
 */
export class TireSystem {
	private readonly physicsWorld: PhysicsWorld;
	private readonly debugDraw?: DebugDraw;

	// Pre-allocated scratch math objects (zero per-step allocations at 120 Hz)
	private readonly chassisRot = new Quaternion();
	private readonly tireForward = new Vector3();
	private readonly tireRight = new Vector3();
	private readonly frictionLong = new Vector3();
	private readonly frictionLat = new Vector3();
	private readonly frictionImpulse = new Vector3();

	constructor(physicsWorld: PhysicsWorld, debugDraw?: DebugDraw) {
		this.physicsWorld = physicsWorld;
		this.debugDraw = debugDraw;
	}

	/** Reset (call when teleporting/resetting the vehicle). */
	reset(): void {}

	/**
	 * Query ground contact for each wheel, update WheelState, and tyre impulses
	 * to the chassis rigid body.
	 */
	update(
		dt: number,
		rigidBody: RAPIER.RigidBody,
		wheelConfigs: readonly WheelConfig[],
		wheelStates: WheelState[],
	): void {
		this.chassisRot.copy(rigidBody.rotation());

		for (let i = 0; i < wheelStates.length; i += 1) {
			const config = wheelConfigs[i];
			const state = wheelStates[i];

			if (!state.isGrounded) continue;

			this.tireForward
				.copy(VecU.Forward)
				.applyAxisAngle(VecU.AxisY, state.steerAngle)
				.applyQuaternion(this.chassisRot);
			this.tireRight
				.copy(VecU.Right)
				.applyAxisAngle(VecU.AxisY, state.steerAngle)
				.applyQuaternion(this.chassisRot);

			VecU.projectOntoNormalPlaneInPlace(this.tireForward, state.contactNormal);
			// VecU.projectOntoNormalPlaneInPlace(this.tireRight, state.contactNormal);
			this.tireRight.crossVectors(this.tireForward, state.contactNormal).normalize();

			const contactVelocity = rigidBody.velocityAtPoint(state.contactPoint);

			const velLong = this.tireForward.dot(contactVelocity);
			const velLat = this.tireRight.dot(contactVelocity);

			const MUr = 0.5;
			const maxLongFricRolling = MUr * state.normalForce;
			this.frictionLong
				.copy(this.tireForward)
				.multiplyScalar(-velLong * MUr)
				.clampLength(0, maxLongFricRolling);

			const MU = 1.0;
			const maxLatFric = MU * state.normalForce;
			this.frictionLat
				.copy(this.tireRight)
				.multiplyScalar(-velLat * MU)
				.clampLength(0, maxLatFric);

			if (this.debugDraw) {
				// Local contact basis
				this.debugDraw.addVector(
					state.contactPoint,
					this.tireForward,
					0.65,
					0x00b0ff,
					0.12,
					'tire',
				);
				this.debugDraw.addVector(state.contactPoint, this.tireRight, 0.65, 0xffd500, 0.12, 'tire');

				// Force arrows (scaled from Newtons to meters)
				this.debugDraw.addVector(
					state.contactPoint,
					this.frictionLong,
					0.65,
					0xff5522,
					undefined,
					'tire',
				);
				this.debugDraw.addVector(
					state.contactPoint,
					this.frictionLat,
					0.65,
					0xd500f9,
					undefined,
					'tire',
				);
			}

			state.angularVelocity = velLong / config.radius;
			state.spinAngle -= state.angularVelocity * dt;

			this.frictionImpulse.addVectors(this.frictionLat, this.frictionLong).multiplyScalar(dt);
			rigidBody.applyImpulseAtPoint(this.frictionImpulse, state.contactPoint, true);
		}
	}
}
