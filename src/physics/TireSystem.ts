import type RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Quaternion, Vector3 } from 'three';
import type { PhysicsWorld } from './PhysicsWorld';
import type { WheelConfig, WheelState } from './VehicleTypes';
import { Direction } from './Utils';
import type { DebugDraw } from './DebugDraw';

/** Lateral tire-ground friction coefficient (asphalt ~0.9 - 1.1). */
const MU_LATERAL = 1.0;

/** Rolling resistance coefficient (pneumatic tire on asphalt ~0.015 - 0.02). */
const C_ROLLING = 0.02;

/**
 * Fraction of lateral velocity cancelled per fixed step [0..1].
 * Kept below 1.0 so 4 wheels acting in parallel never overshoot and jitter.
 */
const LATERAL_DAMPING_FACTOR = 0.45;

/** Fraction of longitudinal creep velocity damped per step before clamping to rolling resistance. */
const ROLLING_DAMPING_FACTOR = 0.25;

/** Slight bearing drag applied to airborne spinning wheels per fixed step. */
const AIRBORNE_SPIN_DAMPING = 0.998;

/** Scale factor for DebugDraw force arrows (Newtons -> meters; 2000 N = 1 m). */
const FORCE_DEBUG_SCALE = 0.0005;

/**
 * Phase 3 Tire System:
 * Computes per-wheel contact basis, load-weighted lateral friction with gravity feed-forward,
 * longitudinal rolling resistance, and free-rolling wheel spin.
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
	 * Compute load-based lateral friction and rolling resistance for grounded wheels,
	 * update wheel spin, and apply tire impulses at each wheel's contact point.
	 */
	update(
		dt: number,
		rigidBody: RAPIER.RigidBody,
		wheelConfigs: readonly WheelConfig[],
		wheelStates: WheelState[],
	): void {
		// 1. Sum total normal load across all grounded wheels to compute load shares (w_i)
		let totalNormalForce = 0;
		for (let i = 0; i < wheelStates.length; i += 1) {
			const state = wheelStates[i];
			if (state.isGrounded && state.normalForce > 0) {
				totalNormalForce += state.normalForce;
			}
		}

		this.chassisRot.copy(rigidBody.rotation());
		const totalMass = rigidBody.mass();

		for (let i = 0; i < wheelStates.length; i += 1) {
			const config = wheelConfigs[i];
			const state = wheelStates[i];

			if (!state.isGrounded || state.normalForce <= 0 || totalNormalForce <= 0) {
				// Keep airborne wheels coasting visually instead of freezing mid-air
				state.angularVelocity *= AIRBORNE_SPIN_DAMPING;
				state.spinAngle -= state.angularVelocity * dt;
				continue;
			}

			// 2. Build orthogonal tangent basis (tireForward, tireRight) on the ground plane
			this.tireForward
				.copy(Direction.FORWARD)
				.applyAxisAngle(Direction.UP, state.steerAngle)
				.applyQuaternion(this.chassisRot);

			const normalProjectionScale = -this.tireForward.dot(state.contactNormal);
			this.tireForward.addScaledVector(state.contactNormal, normalProjectionScale);
			if (this.tireForward.lengthSq() < 1e-6) {
				continue;
			}
            this.tireForward.normalize();
			this.tireRight.crossVectors(this.tireForward, state.contactNormal).normalize();

			// 3. Contact-patch velocity decomposed into longitudinal and lateral speeds
			const contactVelocity = rigidBody.velocityAtPoint(state.contactPoint);
			const velLong = this.tireForward.dot(contactVelocity);
			const velLat = this.tireRight.dot(contactVelocity);

			// 4. Effective mass carried by this wheel via normalized load share w_i
			const loadShare = state.normalForce / totalNormalForce;
			const wheelMass = totalMass * loadShare;

			// 5. Lateral friction: static gravity cancellation + effective-mass velocity damping
			const gravityLat = this.tireRight.dot(this.physicsWorld.world.gravity);
			const holdLatForce = -wheelMass * gravityLat;
			const dampLatForce = -(LATERAL_DAMPING_FACTOR * wheelMass * velLat) / dt;
			const maxLatForce = MU_LATERAL * state.normalForce;
			const latForce = MathUtils.clamp(holdLatForce + dampLatForce, -maxLatForce, maxLatForce);
			this.frictionLat.copy(this.tireRight).multiplyScalar(latForce);

			// 6. Longitudinal rolling resistance (no gravity feed-forward so the car rolls downhill freely)
			const maxRollForce = C_ROLLING * state.normalForce;
			const rollForce = MathUtils.clamp(
				-(ROLLING_DAMPING_FACTOR * wheelMass * velLong) / dt,
				-maxRollForce,
				maxRollForce,
			);
			this.frictionLong.copy(this.tireForward).multiplyScalar(rollForce);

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
					FORCE_DEBUG_SCALE,
					0xff5522,
					undefined,
					'tire',
				);
				this.debugDraw.addVector(
					state.contactPoint,
					this.frictionLat,
					FORCE_DEBUG_SCALE,
					0xd500f9,
					undefined,
					'tire',
				);
			}

			// 7. Free-rolling wheel rotation and impulse application
			state.angularVelocity = velLong / config.radius;
			state.spinAngle -= state.angularVelocity * dt;

			this.frictionImpulse.addVectors(this.frictionLat, this.frictionLong).multiplyScalar(dt);
			rigidBody.applyImpulseAtPoint(this.frictionImpulse, state.contactPoint, true);
		}
	}
}
