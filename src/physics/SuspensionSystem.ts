import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import type { PhysicsWorld } from './PhysicsWorld';
import type { WheelConfig, WheelState } from './VehicleTypes';
import type { DebugDraw } from './DebugDraw';

/** Start sphere cast slightly above the mount so hard bottom-outs don't start overlapping ground. */
const CAST_START_OFFSET = 0.2;

/** Progressive stiffness multiplier once compression exceeds maxTravel. */
const BUMP_STOP_STIFFNESS_MULTIPLIER = 4;

/**
 * Simulates four independent spring-damper suspensions via sphere casts.
 * Writes contact & normal-force data into WheelState for downstream tire dynamics.
 */
export class SuspensionSystem {
	private readonly physicsWorld: PhysicsWorld;
	private readonly debugDraw?: DebugDraw;
	private readonly prevCompressions: number[];

	// Pre-allocated scratch math objects (zero per-step allocations at 120 Hz)
	private readonly chassisPos = new Vector3();
	private readonly chassisRot = new Quaternion();
	private readonly chassisDown = new Vector3();
	private readonly chassisUp = new Vector3();
	private readonly wheelMountWorld = new Vector3();
	private readonly castOrigin = new Vector3();
	private readonly contactNormal = new Vector3();
	private readonly impulse = new Vector3();
	private readonly hubWorld = new Vector3();

	constructor(physicsWorld: PhysicsWorld, wheelCount: number, debugDraw?: DebugDraw) {
		this.physicsWorld = physicsWorld;
		this.debugDraw = debugDraw;
		this.prevCompressions = new Array<number>(wheelCount).fill(0);
	}

	/** Reset cached per-wheel compression history (call when teleporting/resetting the vehicle). */
	reset(): void {
		this.prevCompressions.fill(0);
	}

	/**
	 * Query ground contact for each wheel, update WheelState, and apply suspension impulses
	 * to the chassis rigid body.
	 */
	update(
		dt: number,
		rigidBody: RAPIER.RigidBody,
		wheelConfigs: readonly WheelConfig[],
		wheelStates: WheelState[],
	): void {
		this.chassisPos.copy(rigidBody.translation());
		this.chassisRot.copy(rigidBody.rotation());
		this.chassisDown.set(0, -1, 0).applyQuaternion(this.chassisRot);
		this.chassisUp.copy(this.chassisDown).negate();

		for (let i = 0; i < wheelStates.length; i += 1) {
			const config = wheelConfigs[i];
			const state = wheelStates[i];

			this.wheelMountWorld
				.copy(config.mountPoint)
				.applyQuaternion(this.chassisRot)
				.add(this.chassisPos);

			this.castOrigin.copy(this.wheelMountWorld).addScaledVector(this.chassisUp, CAST_START_OFFSET);

			const maxCastDistance = config.suspensionRestLength + CAST_START_OFFSET;
			const hit = this.physicsWorld.castSphere(
				this.castOrigin,
				this.chassisDown,
				config.radius,
				maxCastDistance,
				rigidBody,
			);

			if (hit === null) {
				this.debugDraw?.addRay(
					this.castOrigin,
					this.chassisDown,
					maxCastDistance,
					0x888888,
					'suspension',
				);
				this.hubWorld.copy(this.castOrigin).addScaledVector(this.chassisDown, maxCastDistance);
				this.debugDraw?.addSphere(this.hubWorld, config.radius, 0x555555, 'suspension');

				this.clearGroundedState(i, state);
				continue;
			}

			const springLength = hit.distance - CAST_START_OFFSET;
			const rawCompression = config.suspensionRestLength - springLength;

			if (rawCompression <= 0) {
				this.clearGroundedState(i, state);
				continue;
			}

			const compressionVelocity = (rawCompression - this.prevCompressions[i]) / dt;
			this.prevCompressions[i] = rawCompression;

			// Spring + damper + bump stop past maxTravel
			const springForce = config.stiffness * rawCompression;
			const dampingForce = config.damping * compressionVelocity;
			const bumpStopExcess = Math.max(0, rawCompression - config.maxTravel);
			const bumpStopForce = bumpStopExcess * config.stiffness * BUMP_STOP_STIFFNESS_MULTIPLIER;

			// Unilateral contact: a tire can push up, never glue/pull the chassis downward
			const strutForce = Math.max(0, springForce + dampingForce + bumpStopForce);

			// Project strut force onto ground normal so suspension never creates artificial side grip
			this.contactNormal.set(hit.normal.x, hit.normal.y, hit.normal.z);
			const alignment = Math.max(0, this.chassisUp.dot(this.contactNormal));
			const normalForce = strutForce * alignment;

			if (normalForce > 0) {
				this.impulse.copy(this.contactNormal).multiplyScalar(normalForce * dt);
				rigidBody.applyImpulseAtPoint(this.impulse, this.wheelMountWorld, true);
			}

			if (this.debugDraw) {
				this.hubWorld.copy(this.castOrigin).addScaledVector(this.chassisDown, hit.distance);
				this.debugDraw.addRay(
					this.castOrigin,
					this.chassisDown,
					hit.distance,
					0x00e5ff,
					'suspension',
				);
				this.debugDraw.addSphere(this.hubWorld, config.radius, 0x00e5ff, 'suspension');
				this.debugDraw.addPoint(state.contactPoint, 0.14, 0xffea00, 'suspension');
				this.debugDraw.addVector(
					this.wheelMountWorld,
					state.contactNormal,
					normalForce * 0.0004, // ~2943 N -> ~1.18 m arrow
					0x44ff66,
					undefined,
					'suspension',
				);
			}

			state.isGrounded = true;
			state.compression = Math.min(rawCompression, config.maxTravel);
			state.compressionVelocity = compressionVelocity;
			state.normalForce = normalForce;
			state.contactPoint.x = hit.point.x;
			state.contactPoint.y = hit.point.y;
			state.contactPoint.z = hit.point.z;
			state.contactNormal.x = hit.normal.x;
			state.contactNormal.y = hit.normal.y;
			state.contactNormal.z = hit.normal.z;
		}
	}

	private clearGroundedState(wheelIndex: number, state: WheelState): void {
		this.prevCompressions[wheelIndex] = 0;
		state.isGrounded = false;
		state.compression = 0;
		state.compressionVelocity = 0;
		state.normalForce = 0;
	}
}
