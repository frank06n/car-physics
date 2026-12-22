import * as THREE from 'three';
import type { CameraController } from './CameraController';

export interface CameraViewPreset {
	name: string;
	/** Orbit distance from the vehicle pivot (m). */
	distance: number;
	/** Vertical pivot offset above the vehicle center (m). */
	pivotHeight: number;
}

export interface ThirdPersonCameraOptions {
	presets?: CameraViewPreset[];
	initialPresetIndex?: number;
	/** Mouse radians per pixel. */
	sensitivity?: number;
	/** Minimum pitch (negative = looking down from above). */
	minPitch?: number;
	/** Maximum pitch (positive = low-angle looking upward). */
	maxPitch?: number;
	/** Minimum vertical clearance above terrain (m). Keep > camera.near. */
	groundClearance?: number;
	/** Margin pulled in from raycast obstacle hits (m). */
	collisionMargin?: number;
	/** Minimum distance camera can pull in when blocked (m). */
	minDistance?: number;
	/** Terrain height lookup in world XZ. */
	getGroundHeight: (x: number, z: number) => number;
	/** Optional world raycast returning hit distance (m) or null if unobstructed. */
	castRay?: (
		origin: { x: number; y: number; z: number },
		direction: { x: number; y: number; z: number },
		maxDistance: number,
	) => number | null;
}

const DEFAULT_PRESETS: CameraViewPreset[] = [
	{ name: 'Close', distance: 5.5, pivotHeight: 1.0 },
	{ name: 'Medium', distance: 8.5, pivotHeight: 1.35 },
	{ name: 'Far', distance: 13.0, pivotHeight: 1.85 },
	{ name: 'Wide', distance: 19.0, pivotHeight: 2.5 },
];

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const LOCAL_RIGHT = new THREE.Vector3(1, 0, 0);
const LOCAL_BACK = new THREE.Vector3(0, 0, 1);

/**
 * Quaternion-driven 3rd-person orbit camera with view-distance presets
 * and spring-arm + heightmap terrain anti-clipping.
 */
export class ThirdPersonCamera {
	private readonly controller: CameraController;
	private readonly presets: CameraViewPreset[];
	private readonly sensitivity: number;
	private readonly minPitch: number;
	private readonly maxPitch: number;
	private readonly groundClearance: number;
	private readonly collisionMargin: number;
	private readonly minDistance: number;
	private readonly getGroundHeight: (x: number, z: number) => number;
	private readonly castRay?: ThirdPersonCameraOptions['castRay'];

	private presetIndex: number;
	private targetYaw = 0;
	private targetPitch = -0.26; // Slightly above, looking down at the car
	private currentDistance: number;
	private currentPivotHeight: number;
	private resolvedDistance: number;

	// Scratch objects to avoid per-frame allocations
	private readonly currentYawQuat = new THREE.Quaternion();
	private readonly currentPitchQuat = new THREE.Quaternion();
	private readonly targetYawQuat = new THREE.Quaternion();
	private readonly targetPitchQuat = new THREE.Quaternion();
	private readonly orientation = new THREE.Quaternion();
	private readonly adjustedPitchQuat = new THREE.Quaternion();
	private readonly pivot = new THREE.Vector3();
	private readonly backDir = new THREE.Vector3();
	private readonly desiredPos = new THREE.Vector3();

	constructor(controller: CameraController, options: ThirdPersonCameraOptions) {
		this.controller = controller;
		this.presets = options.presets ?? DEFAULT_PRESETS;
		this.presetIndex = THREE.MathUtils.clamp(
			options.initialPresetIndex ?? 1,
			0,
			this.presets.length - 1,
		);
		this.sensitivity = options.sensitivity ?? 0.0026;
		this.minPitch = options.minPitch ?? -Math.PI * 0.44;
		this.maxPitch = options.maxPitch ?? Math.PI * 0.22;
		this.groundClearance = options.groundClearance ?? 0.55;
		this.collisionMargin = options.collisionMargin ?? 0.4;
		this.minDistance = options.minDistance ?? 2.0;
		this.getGroundHeight = options.getGroundHeight;
		this.castRay = options.castRay;

		const preset = this.presets[this.presetIndex];
		this.currentDistance = preset.distance;
		this.currentPivotHeight = preset.pivotHeight;
		this.resolvedDistance = preset.distance;

		this.currentYawQuat.setFromAxisAngle(WORLD_UP, this.targetYaw);
		this.currentPitchQuat.setFromAxisAngle(LOCAL_RIGHT, this.targetPitch);
	}

	/** Cycle to the next view distance preset (bound to V). */
	cycleViewPreset(): CameraViewPreset {
		this.presetIndex = (this.presetIndex + 1) % this.presets.length;
		return this.presets[this.presetIndex];
	}

	getCurrentPreset(): CameraViewPreset {
		return this.presets[this.presetIndex];
	}

	/** Apply raw mouse movement deltas to orbit angles. */
	addLookDelta(deltaX: number, deltaY: number): void {
		this.targetYaw -= deltaX * this.sensitivity;
		this.targetPitch = THREE.MathUtils.clamp(
			this.targetPitch - deltaY * this.sensitivity,
			this.minPitch,
			this.maxPitch,
		);
	}

	/** Immediately snap camera behind the target without smoothing (use on startup). */
	snapTo(targetPosition: THREE.Vector3): void {
		const preset = this.presets[this.presetIndex];
		this.currentDistance = preset.distance;
		this.currentPivotHeight = preset.pivotHeight;
		this.resolvedDistance = preset.distance;

		this.currentYawQuat.setFromAxisAngle(WORLD_UP, this.targetYaw);
		this.currentPitchQuat.setFromAxisAngle(LOCAL_RIGHT, this.targetPitch);

		this.update(1, targetPosition);
	}

	/** Update camera pose for the current frame. */
	update(dt: number, targetPosition: THREE.Vector3): void {
		const preset = this.presets[this.presetIndex];

		// 1. Frame-rate-independent smoothing factors
		const rotAlpha = 1 - Math.exp(-22 * dt);
		const zoomAlpha = 1 - Math.exp(-10 * dt);

		this.currentDistance = THREE.MathUtils.lerp(this.currentDistance, preset.distance, zoomAlpha);
		this.currentPivotHeight = THREE.MathUtils.lerp(
			this.currentPivotHeight,
			preset.pivotHeight,
			zoomAlpha,
		);

		// 2. Build orientation strictly from separate yaw (world +Y) and pitch (local +X)
		//    quaternions so the horizon never acquires roll.
		this.targetYawQuat.setFromAxisAngle(WORLD_UP, this.targetYaw);
		this.targetPitchQuat.setFromAxisAngle(LOCAL_RIGHT, this.targetPitch);

		this.currentYawQuat.slerp(this.targetYawQuat, rotAlpha);
		this.currentPitchQuat.slerp(this.targetPitchQuat, rotAlpha);
		this.orientation.copy(this.currentYawQuat).multiply(this.currentPitchQuat);

		// 3. Pivot sits above the vehicle in world +Y (stays upright even if the car flips)
		this.pivot.set(targetPosition.x, targetPosition.y + this.currentPivotHeight, targetPosition.z);

		// Camera sits behind the look direction (+Z rotated by orientation)
		this.backDir.copy(LOCAL_BACK).applyQuaternion(this.orientation).normalize();

		// 4. Spring-arm raycast against terrain/obstacles to prevent hill clipping
		let targetDistance = this.currentDistance;
		if (this.castRay) {
			const hitDist = this.castRay(
				{ x: this.pivot.x, y: this.pivot.y, z: this.pivot.z },
				{ x: this.backDir.x, y: this.backDir.y, z: this.backDir.z },
				this.currentDistance + this.collisionMargin,
			);
			if (hitDist !== null) {
				targetDistance = Math.max(this.minDistance, hitDist - this.collisionMargin);
			}
		}

		// Pull in fast when obstructed, ease back out smoothly when clear
		const armSpeed = targetDistance < this.resolvedDistance ? 28 : 8;
		const armAlpha = 1 - Math.exp(-armSpeed * dt);
		this.resolvedDistance = THREE.MathUtils.lerp(this.resolvedDistance, targetDistance, armAlpha);

		this.desiredPos.copy(this.pivot).addScaledVector(this.backDir, this.resolvedDistance);

		// 5. Hard terrain floor clearance (samples a tiny 5-point footprint so steep
		//    slopes can't slice through the camera's near plane)
		const minAllowedY =
			this.sampleMaxGroundHeight(this.desiredPos.x, this.desiredPos.z) + this.groundClearance;

		if (this.desiredPos.y < minAllowedY) {
			this.desiredPos.y = minAllowedY;

			// Re-aim pitch quaternion so the vehicle stays centered after lifting
			const dx = this.desiredPos.x - this.pivot.x;
			const dz = this.desiredPos.z - this.pivot.z;
			const horizDist = Math.max(Math.hypot(dx, dz), 0.001);
			const adjustedPitch = Math.atan2(this.pivot.y - this.desiredPos.y, horizDist);

			this.adjustedPitchQuat.setFromAxisAngle(LOCAL_RIGHT, adjustedPitch);
			this.orientation.copy(this.currentYawQuat).multiply(this.adjustedPitchQuat);
		}

		// 6. Push final pose to CameraController
		this.controller.position.copy(this.desiredPos);
		this.controller.quaternion.copy(this.orientation);
		this.controller.apply();
	}

	private sampleMaxGroundHeight(x: number, z: number): number {
		const r = 0.35;
		return Math.max(
			this.getGroundHeight(x, z),
			this.getGroundHeight(x + r, z),
			this.getGroundHeight(x - r, z),
			this.getGroundHeight(x, z + r),
			this.getGroundHeight(x, z - r),
		);
	}
}
