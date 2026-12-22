import type RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Quaternion, Vector3 } from 'three';
import type { PhysicsWorld } from './PhysicsWorld';
import type { DrivetrainConfig, VehicleInput, WheelConfig, WheelState } from './VehicleTypes';
import { VehicleTire } from './Utils';
import type { DebugDraw } from './DebugDraw';

/** Scale factor for DebugDraw force arrows (Newtons -> meters; 2000 N = 1 m). */
const FORCE_DEBUG_SCALE = 0.0005;

/**
 * Phase 3 Tire System:
 * Computes per-wheel contact basis, load-weighted lateral friction with gravity feed-forward,
 * longitudinal rolling resistance, and free-rolling wheel spin.
 */
export class DrivetrainSystem {
	private readonly physicsWorld: PhysicsWorld;
	private readonly debugDraw?: DebugDraw;

	// Pre-allocated scratch math objects (zero per-step allocations at 120 Hz)
	private readonly chassisRot = new Quaternion();
	private readonly tireForward = new Vector3();
	private readonly driveImpulse = new Vector3();

	constructor(physicsWorld: PhysicsWorld, debugDraw?: DebugDraw) {
		this.physicsWorld = physicsWorld;
		this.debugDraw = debugDraw;
	}

	/** Reset (call when teleporting/resetting the vehicle). */
	reset(): void {}

	/**
	 * Compute load-based lateral friction and rolling resistance for grounded wheels,
	 * update wheel spin, and apply tire impulses at each wheel's contact point.
	 */
	update(
		dt: number,
		rigidBody: RAPIER.RigidBody,
		wheelConfigs: readonly WheelConfig[],
		drivetrainConfig: DrivetrainConfig,
		wheelStates: WheelState[],
		input: VehicleInput,
	): void {
		this.chassisRot.copy(rigidBody.rotation());
		// const totalMass = rigidBody.mass();
		// const totalNormalForce = VehicleTire.getTotalNormalForce(wheelStates);

		for (let i = 0; i < wheelStates.length; i += 1) {
			const config = wheelConfigs[i];
			const state = wheelStates[i];

			if (config.isSteerable) {
				const steerDelta =
					(drivetrainConfig.maxSteerAngle * dt) / drivetrainConfig.fullSteerDuration;
				let steerMult = 0;
				if (input.steer === 0) {
					if (state.steerAngle === 0) continue;
					steerMult = -1.5 * Math.sign(state.steerAngle);
				} else {
					const steerChange = Math.sign(state.steerAngle * input.steer) === +1;
					steerMult = (steerChange ? -2.5 : -1) * input.steer;
				}
				state.steerAngle += steerMult * steerDelta;
				state.steerAngle = MathUtils.clamp(
					state.steerAngle,
					-drivetrainConfig.maxSteerAngle,
					drivetrainConfig.maxSteerAngle,
				);
			}

			if (!state.isGrounded || state.normalForce <= 0) {
				// state.angularVelocity *= AIRBORNE_SPIN_DAMPING;
				// state.spinAngle -= state.angularVelocity * dt;

				// No drivetrain output for airborne wheel
				// BUT NEED TO SPIN or STOP SPIN the wheel
				continue;
			}

			// 2. Build orthogonal tangent basis (tireForward, tireRight) on the ground plane
			const projectionSuccess = VehicleTire.getProjectedForward(
				this.tireForward,
				state.steerAngle,
				this.chassisRot,
				state.contactNormal,
			);
			if (!projectionSuccess) continue;
			// this.tireRight.crossVectors(this.tireForward, state.contactNormal).normalize();

			// // 3. Contact-patch velocity decomposed into longitudinal and lateral speeds
			// const contactVelocity = rigidBody.velocityAtPoint(state.contactPoint);
			// const velLong = this.tireForward.dot(contactVelocity);

			// // 4. Effective mass carried by this wheel via normalized load share w_i
			// const wheelMass = totalMass * state.normalForce / totalNormalForce;

			// 6. brake force to be applied
			// const maxRollForce = C_ROLLING * state.normalForce;
			// const rollForce = MathUtils.clamp(
			// 	-(ROLLING_DAMPING_FACTOR * wheelMass * velLong) / dt,
			// 	-maxRollForce,
			// 	maxRollForce,
			// );
			// this.frictionLong.copy(this.tireForward).multiplyScalar(rollForce);

			if (this.debugDraw) {
				// // Local contact basis
				// this.debugDraw.addVector(
				// 	state.contactPoint,
				// 	this.tireForward,
				// 	0.65,
				// 	0x00b0ff,
				// 	0.12,
				// 	'tire',
				// );
				// this.debugDraw.addVector(state.contactPoint, this.tireRight, 0.65, 0xffd500, 0.12, 'tire');

				// // Force arrows (scaled from Newtons to meters)
				// this.debugDraw.addVector(
				// 	state.contactPoint,
				// 	this.frictionLong,
				// 	FORCE_DEBUG_SCALE,
				// 	0xff5522,
				// 	undefined,
				// 	'tire',
				// );
				// this.debugDraw.addVector(
				// 	state.contactPoint,
				// 	this.frictionLat,
				// 	FORCE_DEBUG_SCALE,
				// 	0xd500f9,
				// 	undefined,
				// 	'tire',
				// );
			}

			// // 7. Free-rolling wheel rotation and impulse application
			// state.angularVelocity = velLong / config.radius;
			// state.spinAngle -= state.angularVelocity * dt;

			// this.frictionImpulse.addVectors(this.frictionLat, this.frictionLong).multiplyScalar(dt);
			// rigidBody.applyImpulseAtPoint(this.frictionImpulse, state.contactPoint, true);

			if (config.isDriven) {
				if (input.throttle) {
					this.driveImpulse
						.copy(this.tireForward)
						.multiplyScalar(drivetrainConfig.maxDriveTorque * dt);
					rigidBody.applyImpulseAtPoint(this.driveImpulse, state.contactPoint, true);
				}
			}
		}
	}
}
