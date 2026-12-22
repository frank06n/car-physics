import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type QuaternionLike, type Vector3Like as Vec3 } from 'three';
import { COLLISION_GROUPS, packCollisionGroups, type PhysicsWorld } from './PhysicsWorld';
import { SuspensionSystem } from './SuspensionSystem';
import {
	DEFAULT_VEHICLE_CONFIG,
	type VehicleConfig,
	type VehicleInput,
	type WheelState,
} from './VehicleTypes';
import { TireSystem } from './TireSystem';
import type { DebugDraw } from './DebugDraw';
import { Direction, Rotation } from './Utils';
import { DrivetrainSystem } from './DrivetrainSystem';

export class VehicleChassis {
	readonly config: VehicleConfig;
	readonly rigidBody: RAPIER.RigidBody;
	readonly collider: RAPIER.Collider;
	readonly wheelStates: WheelState[];

	private readonly suspension: SuspensionSystem;
	private readonly tires: TireSystem;
	private readonly drivetrain: DrivetrainSystem;

	constructor(
		physicsWorld: PhysicsWorld,
		spawnPosition: Vec3,
		config: VehicleConfig = DEFAULT_VEHICLE_CONFIG,
		debugDraw?: DebugDraw,
	) {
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
			.setMassProperties(mass, centerOfMassOffset, { x: ix, y: iy, z: iz }, Rotation.IDENTITY)
			.setFriction(friction)
			.setRestitution(restitution)
			.setCollisionGroups(packCollisionGroups(COLLISION_GROUPS.CHASSIS, COLLISION_GROUPS.ALL));

		this.collider = physicsWorld.world.createCollider(colliderDesc, this.rigidBody);

		// 4. Initialize per-wheel runtime state
		this.wheelStates = config.wheels.map((wheel) => ({
			id: wheel.id,
			compression: 0,
			compressionVelocity: 0,
			isGrounded: false,
			contactPoint: new Vector3(),
			contactNormal: new Vector3().copy(Direction.UP),
			normalForce: 0,
			steerAngle: 0,
			spinAngle: 0,
			angularVelocity: 0,
		}));

		// 5. Subsystems
		this.suspension = new SuspensionSystem(physicsWorld, config.wheels.length, debugDraw);
		this.tires = new TireSystem(physicsWorld, debugDraw);
		this.drivetrain = new DrivetrainSystem(physicsWorld, debugDraw);
	}

	/** Called once per fixed physics step, BEFORE physicsWorld.step(). */
	update(dt: number, input: VehicleInput): void {
		// Phase 2: Suspension contact & normal load
		this.suspension.update(dt, this.rigidBody, this.config.wheels, this.wheelStates);

		// Phase 3: Tire-ground contact forces & rolling dynamics plug in right here
		this.tires.update(dt, this.rigidBody, this.config.wheels, this.wheelStates);

		// Phase 4
		this.drivetrain.update(
			dt,
			this.rigidBody,
			this.config.wheels,
			this.config.drivetrain,
			this.wheelStates,
			input,
		);
	}

	/** Teleport the chassis to a spawn pose and clear velocities & wheel states. */
	reset(position: Vec3, rollRadians = 0, pitchRadians = 0): void {
		const cx = Math.cos(pitchRadians * 0.5);
		const sx = Math.sin(pitchRadians * 0.5);
		const cz = Math.cos(rollRadians * 0.5);
		const sz = Math.sin(rollRadians * 0.5);

		this.rigidBody.setTranslation(position, true);
		this.rigidBody.setRotation({ x: sx * cz, y: -sx * sz, z: cx * sz, w: cx * cz }, true);
		this.rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
		this.rigidBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
		this.rigidBody.wakeUp();

		this.suspension.reset();
		this.tires.reset();
		for (const state of this.wheelStates) {
			state.isGrounded = false;
			state.compression = 0;
			state.compressionVelocity = 0;
			state.normalForce = 0;
			state.steerAngle = 0;
			state.spinAngle = 0;
			state.angularVelocity = 0;
		}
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
		return this.rigidBody.translation();
	}

	getRotation(): QuaternionLike {
		return this.rigidBody.rotation();
	}
}
