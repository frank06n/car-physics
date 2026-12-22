import RAPIER from '@dimforge/rapier3d-compat';
import { COLLISION_GROUPS, packCollisionGroups, type PhysicsWorld } from './PhysicsWorld';
import {
	DEFAULT_VEHICLE_CONFIG,
	type Vec3,
	type VehicleConfig,
	type WheelState,
} from './VehicleTypes';

export class VehicleChassis {
	readonly config: VehicleConfig;
	readonly rigidBody: RAPIER.RigidBody;
	readonly collider: RAPIER.Collider;
	readonly wheelStates: WheelState[];

	private readonly physicsWorld: PhysicsWorld;

	constructor(
		physicsWorld: PhysicsWorld,
		spawnPosition: Vec3,
		config: VehicleConfig = DEFAULT_VEHICLE_CONFIG,
	) {
		this.physicsWorld = physicsWorld;
		this.config = config;

		const { width, height, length, mass, centerOfMassOffset, friction, restitution } =
			config.chassis;

		// 1. Dynamic rigid body for the chassis
		const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
			.setTranslation(spawnPosition.x, spawnPosition.y, spawnPosition.z)
			.setLinearDamping(0.05)
			.setAngularDamping(0.15)
			.setCcdEnabled(true);

		this.rigidBody = physicsWorld.world.createRigidBody(bodyDesc);

		// 2. Principal moments of inertia for a solid cuboid: I = (1/12) * m * (a^2 + b^2)
		const ix = (1 / 12) * mass * (height * height + length * length);
		const iy = (1 / 12) * mass * (width * width + length * length);
		const iz = (1 / 12) * mass * (width * width + height * height);

		// 3. Cuboid collider (Rapier takes half-extents)
		const colliderDesc = RAPIER.ColliderDesc.cuboid(width / 2, height / 2, length / 2)
			.setMassProperties(
				mass,
				centerOfMassOffset,
				{ x: ix, y: iy, z: iz },
				{ x: 0, y: 0, z: 0, w: 1 },
			)
			.setFriction(friction)
			.setRestitution(restitution)
			.setCollisionGroups(packCollisionGroups(COLLISION_GROUPS.CHASSIS, COLLISION_GROUPS.ALL));

		this.collider = physicsWorld.world.createCollider(colliderDesc, this.rigidBody);

		// 4. Initialize per-wheel runtime state (ready for Phase 2+)
		this.wheelStates = config.wheels.map((wheel) => ({
			id: wheel.id,
			compression: 0,
			compressionVelocity: 0,
			isGrounded: false,
			contactPoint: { x: 0, y: 0, z: 0 },
			contactNormal: { x: 0, y: 1, z: 0 },
			normalForce: 0,
			steerAngle: 0,
			spinAngle: 0,
			angularVelocity: 0,
		}));
	}

	/**
	 * Called once per fixed physics step, BEFORE physicsWorld.step().
	 * Phase 1: Chassis is driven purely by Rapier gravity and terrain collisions.
	 * Phase 2+: Cast suspension rays, compute spring-damper & tire forces, and apply them here.
	 */
	update(_dt: number): void {
		// Provision for next steps:
		// 1. Update each wheel's suspension raycast via this.physicsWorld.castRay(..., this.rigidBody)
		// 2. Compute spring-damper force F_s = -k * x - c * v
		// 3. Update wheel rotational dynamics & tire slip forces
		// 4. Apply net forces at wheel contact / attachment points on this.rigidBody
		void this.physicsWorld;
	}

	/** Teleport the chassis to a spawn pose and clear velocities (useful for drop tests). */
	reset(position: Vec3, rollRadians = 0, pitchRadians = 0): void {
		// Build a small X-then-Z tilt quaternion so drop tests demonstrate roll & pitch response
		const cx = Math.cos(pitchRadians * 0.5);
		const sx = Math.sin(pitchRadians * 0.5);
		const cz = Math.cos(rollRadians * 0.5);
		const sz = Math.sin(rollRadians * 0.5);

		this.rigidBody.setTranslation(position, true);
		this.rigidBody.setRotation({ x: sx * cz, y: -sx * sz, z: cx * sz, w: cx * cz }, true);
		this.rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
		this.rigidBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
		this.rigidBody.wakeUp();
	}

	/** Apply an instantaneous world-space impulse (handy for testing collision response). */
	applyTestImpulse(impulse: Vec3, worldPoint?: Vec3): void {
		if (worldPoint) {
			this.rigidBody.applyImpulseAtPoint(impulse, worldPoint, true);
		} else {
			this.rigidBody.applyImpulse(impulse, true);
		}
	}

	getPosition(): Vec3 {
		const t = this.rigidBody.translation();
		return { x: t.x, y: t.y, z: t.z };
	}

	getRotation(): { x: number; y: number; z: number; w: number } {
		const r = this.rigidBody.rotation();
		return { x: r.x, y: r.y, z: r.z, w: r.w };
	}
}
