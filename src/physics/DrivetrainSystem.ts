import type RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Quaternion, Vector3 } from 'three';
import type { PhysicsWorld } from './PhysicsWorld';
import type { DrivetrainConfig, VehicleInput, WheelConfig, WheelState } from './VehicleTypes';
import { VehicleTire } from './Utils';
import type { DebugDraw } from './DebugDraw';

const ROLLING_RESISTANCE_COEFFICIENT = 0.02;

const MU_LONGITUDINAL = 1.95;

const LONGITUDINAL_SLIP_STIFFNESS = 30000;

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
	private readonly frictionImpulse = new Vector3();

	constructor(physicsWorld: PhysicsWorld, debugDraw?: DebugDraw) {
		this.physicsWorld = physicsWorld;
		this.debugDraw = debugDraw;
	}

	/** Reset (call when teleporting/resetting the vehicle). */
	reset(): void {}

	update(
		dt: number,
		rigidBody: RAPIER.RigidBody,
		wheelConfigs: readonly WheelConfig[],
		drivetrainConfig: DrivetrainConfig,
		wheelStates: WheelState[],
		input: VehicleInput,
	): void {
		this.chassisRot.copy(rigidBody.rotation());
		const totalMass = rigidBody.mass();

		for (let i = 0; i < wheelStates.length; i += 1) {
			const config = wheelConfigs[i];
			const state = wheelStates[i];

			if (config.isSteerable) {
				const steerDelta =
					(drivetrainConfig.maxSteerAngle * dt) / drivetrainConfig.fullSteerDuration;
				let steerMult = 0;
				if (input.steer === 0) {
					if (state.steerAngle !== 0) {
						steerMult = -1.5 * Math.sign(state.steerAngle);
					}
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

			const isGrounded = state.isGrounded && state.normalForce > 0;

			// 2. Build orthogonal tangent basis (tireForward, tireRight) on the ground plane
			const projectionSuccess = VehicleTire.getProjectedForward(
				this.tireForward,
				state.steerAngle,
				this.chassisRot,
				state.contactNormal,
			);
			if (!projectionSuccess) continue;

			// 3. Contact-patch velocity decomposed into longitudinal and lateral speeds
			const contactVelocity = rigidBody.velocityAtPoint(state.contactPoint);
			const velLong = this.tireForward.dot(contactVelocity);

			const driveTorque =
				config.isDriven && input.throttle ? drivetrainConfig.maxDriveTorque / 2 : 0;

			let maxBrakeResistiveTorque = 0;
			const isRear = config.id === 'RL' || config.id === 'RR';
			if (input.brake || (input.handbrake && isRear)) {
				const frbBias = drivetrainConfig.frontRearBrakeBias;
				maxBrakeResistiveTorque =
					((isRear ? 1.0 : frbBias) / (1.0 + frbBias)) * (drivetrainConfig.maxBrakeTorque / 2);
			}

			// 1. Apply drive torque
			const omegaAfterDrive = state.angularVelocity + (driveTorque / config.inertia) * dt;

			// 2. Apply dynamic braking
			const maxBrakeDeltaOmega = (maxBrakeResistiveTorque / config.inertia) * dt;

			const usedBrakeDeltaOmega = Math.min(Math.abs(omegaAfterDrive), maxBrakeDeltaOmega);

			const omegaAfterBrake = omegaAfterDrive - Math.sign(omegaAfterDrive) * usedBrakeDeltaOmega;

			// Remaining brake capacity for holding the wheel
			const remainingBrakeDeltaOmega = maxBrakeDeltaOmega - usedBrakeDeltaOmega;

			// 3. Apply rolling resistance only while grounded and rolling
			const rollingTorque =
				isGrounded && Math.abs(omegaAfterBrake) > 0.01
					? ROLLING_RESISTANCE_COEFFICIENT * state.normalForce * config.radius
					: 0;

			const maxRollingDeltaOmega = (rollingTorque / config.inertia) * dt;

			const usedRollingDeltaOmega = Math.min(Math.abs(omegaAfterBrake), maxRollingDeltaOmega);

			const omegaFree = omegaAfterBrake - Math.sign(omegaAfterBrake) * usedRollingDeltaOmega;

			// 4. Calculate ground interaction
			let groundDeltaOmega = 0;

			if (isGrounded) {
				const effectiveInvMass = 1 / totalMass + (config.radius * config.radius) / config.inertia;

				const vSlip = velLong - config.radius * omegaFree;

				const maxForce = MU_LONGITUDINAL * state.normalForce;

				const rawForce =
					(-LONGITUDINAL_SLIP_STIFFNESS * vSlip) /
					(1 + LONGITUDINAL_SLIP_STIFFNESS * dt * effectiveInvMass);

				const Fx = MathUtils.clamp(rawForce, -maxForce, maxForce);

				// Chassis impulse
				this.frictionImpulse.copy(this.tireForward).multiplyScalar(Fx * dt);

				rigidBody.applyImpulseAtPoint(this.frictionImpulse, state.contactPoint, true);

				// Ground reaction torque
				const groundTorque = -Fx * config.radius;

				groundDeltaOmega = (groundTorque / config.inertia) * dt;

				// 5. Use remaining BRAKE capacity to hold a stopped wheel
				if (Math.abs(omegaFree) < 0.01) {
					const brakeHoldDelta = Math.min(Math.abs(groundDeltaOmega), remainingBrakeDeltaOmega);

					groundDeltaOmega -= Math.sign(groundDeltaOmega) * brakeHoldDelta;
				}

				this.debugDraw?.addTableRow(
					'Tire Dynamics',
					config.id,
					{
						velLong,
						omega: state.angularVelocity,
						wheelSpeed: config.radius * state.angularVelocity,
						vSlip,
						normalForce: state.normalForce,
						driveTorque,
						Fx,
						groundTorque,
					},
					'tire',
				);
			}

			// 6. Final wheel state
			state.angularVelocity = omegaFree + groundDeltaOmega;

			state.spinAngle -= state.angularVelocity * dt;
		}
	}
}
