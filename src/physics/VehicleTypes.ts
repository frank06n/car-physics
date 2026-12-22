import { Vector3, type Vector3Like as Vec3 } from 'three';

export type WheelId = 'FL' | 'FR' | 'RL' | 'RR';

export interface ChassisConfig {
	/** Full dimensions in meters: width (X), height (Y), length (Z). */
	width: number;
	height: number;
	length: number;
	/** Total sprung mass in kg. */
	mass: number;
	/** Center of mass offset in chassis-local space (m). Negative Y lowers CoM for stability. */
	centerOfMassOffset: Vec3;
	/** Chassis body-to-ground friction (used during belly/rollover collisions). */
	friction: number;
	/** Chassis bounce factor [0..1]. */
	restitution: number;
}

export interface WheelConfig {
	id: WheelId;
	/** Suspension attachment point in chassis-local space (m). -Z is forward, +X is right. */
	mountPoint: Vec3;
	/** Tire outer radius (m). */
	radius: number;
	/** Tire section width (m). */
	width: number;
	/** Unloaded suspension length from mount point to wheel hub (m). */
	suspensionRestLength: number;
	/** Maximum upward travel from rest length (m). */
	maxTravel: number;
	/** Spring stiffness k (N/m) — used starting in Phase 2. */
	stiffness: number;
	/** Damper coefficient c (N·s/m) — used starting in Phase 2. */
	damping: number;
	isSteerable: boolean;
	isDriven: boolean;
}

export interface WheelState {
	id: WheelId;
	/** Current spring compression from rest length (m): 0 = full droop, >0 = compressed. */
	compression: number;
	/** Compression rate d(compression)/dt (m/s). */
	compressionVelocity: number;
	isGrounded: boolean;
	contactPoint: Vector3;
	contactNormal: Vector3;
	/** Vertical normal load F_z (N). */
	normalForce: number;
	/** Steering angle around chassis +Y (rad). */
	steerAngle: number;
	/** Visual wheel rotation angle around axle (rad). */
	spinAngle: number;
	/** Wheel angular velocity omega (rad/s). */
	angularVelocity: number;
}

export interface VehicleConfig {
	chassis: ChassisConfig;
	wheels: [WheelConfig, WheelConfig, WheelConfig, WheelConfig];
}

/**
 * Sensible SI defaults for a ~1,200 kg compact sedan.
 * Coordinate convention: -Z forward, +X right, +Y up.
 */
export const DEFAULT_VEHICLE_CONFIG: VehicleConfig = {
	chassis: {
		width: 1.8,
		height: 0.55,
		length: 4.2,
		mass: 1200,
		centerOfMassOffset: { x: 0, y: -0.15, z: 0 },
		friction: 0.45,
		restitution: 0.1,
	},
	wheels: [
		{
			id: 'FL',
			mountPoint: { x: -0.85, y: -0.15, z: -1.35 },
			radius: 0.35,
			width: 0.24,
			suspensionRestLength: 0.45,
			maxTravel: 0.25,
			stiffness: 25000,
			damping: 3200,
			isSteerable: true,
			isDriven: false,
		},
		{
			id: 'FR',
			mountPoint: { x: 0.85, y: -0.15, z: -1.35 },
			radius: 0.35,
			width: 0.24,
			suspensionRestLength: 0.45,
			maxTravel: 0.25,
			stiffness: 25000,
			damping: 3200,
			isSteerable: true,
			isDriven: false,
		},
		{
			id: 'RL',
			mountPoint: { x: -0.85, y: -0.15, z: 1.35 },
			radius: 0.35,
			width: 0.24,
			suspensionRestLength: 0.45,
			maxTravel: 0.25,
			stiffness: 25000,
			damping: 3200,
			isSteerable: false,
			isDriven: true,
		},
		{
			id: 'RR',
			mountPoint: { x: 0.85, y: -0.15, z: 1.35 },
			radius: 0.35,
			width: 0.24,
			suspensionRestLength: 0.45,
			maxTravel: 0.25,
			stiffness: 25000,
			damping: 3200,
			isSteerable: false,
			isDriven: true,
		},
	],
};
