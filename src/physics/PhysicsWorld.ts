import RAPIER from '@dimforge/rapier3d-compat';
import type { HeightfieldData } from '../terrain/HeightmapTerrain';

export const COLLISION_GROUPS = {
	WORLD: 0x0001,
	CHASSIS: 0x0002,
	ALL: 0xffff,
} as const;

/**
 * Pack 16-bit membership and 16-bit filter masks into Rapier's 32-bit bitmask.
 * Upper 16 bits = groups this object belongs to; lower 16 bits = groups it interacts with.
 */
export function packCollisionGroups(membership: number, filter: number): number {
	return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export interface RaycastHit {
	distance: number;
	point: { x: number; y: number; z: number };
	normal: { x: number; y: number; z: number };
}

export class PhysicsWorld {
	readonly world: RAPIER.World;
	readonly fixedDt: number;

	private readonly ballCache = new Map<number, RAPIER.Ball>();
	private readonly identityRotation = { x: 0, y: 0, z: 0, w: 1 };

	private constructor(world: RAPIER.World, fixedDt: number) {
		this.world = world;
		this.fixedDt = fixedDt;
	}

	/** Initialize Rapier WASM and construct the physics world with SI gravity. */
	static async create(fixedDt: number, gravityY = -9.81): Promise<PhysicsWorld> {
		await RAPIER.init();

		const world = new RAPIER.World({ x: 0, y: gravityY, z: 0 });
		world.timestep = fixedDt;

		return new PhysicsWorld(world, fixedDt);
	}

	/** Register a static heightfield collider matching HeightmapTerrain. */
	createTerrainCollider(data: HeightfieldData): RAPIER.Collider {
		const bodyDesc = RAPIER.RigidBodyDesc.fixed();
		const body = this.world.createRigidBody(bodyDesc);

		const colliderDesc = RAPIER.ColliderDesc.heightfield(
			data.nrows,
			data.ncols,
			data.heights,
			data.scale,
		)
			.setFriction(0.8)
			.setRestitution(0.05)
			.setCollisionGroups(packCollisionGroups(COLLISION_GROUPS.WORLD, COLLISION_GROUPS.ALL));

		return this.world.createCollider(colliderDesc, body);
	}

	/**
	 * Cast a ray against the world (provision for Phase 2 wheel suspension raycasts).
	 * Defaults to hitting only COLLISION_GROUPS.WORLD so rays ignore the car chassis.
	 */
	castRay(
		origin: { x: number; y: number; z: number },
		direction: { x: number; y: number; z: number },
		maxDistance: number,
		excludeRigidBody?: RAPIER.RigidBody,
	): RaycastHit | null {
		const ray = new RAPIER.Ray(origin, direction);
		const filterGroups = packCollisionGroups(COLLISION_GROUPS.ALL, COLLISION_GROUPS.WORLD);

		const hit = this.world.castRayAndGetNormal(
			ray,
			maxDistance,
			true,
			undefined,
			filterGroups,
			undefined,
			excludeRigidBody,
		);

		if (!hit) {
			return null;
		}

		const distance = hit.timeOfImpact;
		return {
			distance,
			point: {
				x: origin.x + direction.x * distance,
				y: origin.y + direction.y * distance,
				z: origin.z + direction.z * distance,
			},
			normal: {
				x: hit.normal.x,
				y: hit.normal.y,
				z: hit.normal.z,
			},
		};
	}

	/**
	 * Cast a sphere of the given radius along a unit direction vector.
	 * Defaults to hitting only COLLISION_GROUPS.WORLD so sweeps ignore the car chassis.
	 *
	 * Note: `distance` is how far the sphere center traveled before touching the ground
	 * (i.e. suspension length L directly, with no radius subtraction needed).
	 */
	castSphere(
		origin: { x: number; y: number; z: number },
		direction: { x: number; y: number; z: number },
		radius: number,
		maxDistance: number,
		excludeRigidBody?: RAPIER.RigidBody,
	): RaycastHit | null {
		let ball = this.ballCache.get(radius);
		if (!ball) {
			ball = new RAPIER.Ball(radius);
			this.ballCache.set(radius, ball);
		}

		const filterGroups = packCollisionGroups(COLLISION_GROUPS.ALL, COLLISION_GROUPS.WORLD);

		const hit = this.world.castShape(
			origin,
			this.identityRotation,
			direction,
			ball,
			0, // targetDistance: report contact when touching
			maxDistance,
			true, // stopAtPenetration: report immediate hit (timeOfImpact = 0) if already overlapping
			undefined,
			filterGroups,
			undefined,
			excludeRigidBody,
		);

		if (!hit) {
			return null;
		}

		return {
			distance: hit.time_of_impact,
			point: {
				x: hit.witness1.x,
				y: hit.witness1.y,
				z: hit.witness1.z,
			},
			normal: {
				x: hit.normal1.x,
				y: hit.normal1.y,
				z: hit.normal1.z,
			},
		};
	}

	/** Advance the physics simulation by one fixed timestep. */
	step(): void {
		this.world.step();
	}

	dispose(): void {
		this.world.free();
	}
}
