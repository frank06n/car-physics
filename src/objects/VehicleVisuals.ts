import * as THREE from 'three';
import type { Vec3, VehicleConfig, WheelConfig, WheelState } from '../physics/VehicleTypes';

interface WheelVisual {
	/** Moves vertically along suspension travel and rotates for steering (Y). */
	steerGroup: THREE.Group;
	/** Rotates around the axle (X) for wheel spin. */
	spinGroup: THREE.Group;
}

export class VehicleVisuals {
	readonly root: THREE.Group;
	private readonly wheelVisuals: WheelVisual[];

	constructor(config: VehicleConfig) {
		this.root = new THREE.Group();
		this.root.name = 'Vehicle';

		// 1. Chassis cuboid matching physics dimensions
		const { width, height, length } = config.chassis;
		const chassisGeometry = new THREE.BoxGeometry(width, height, length);
		const chassisMaterial = new THREE.MeshStandardMaterial({
			color: 0x2c6eb5,
			roughness: 0.45,
			metalness: 0.2,
		});
		const chassisMesh = new THREE.Mesh(chassisGeometry, chassisMaterial);
		chassisMesh.castShadow = true;
		chassisMesh.receiveShadow = true;
		this.root.add(chassisMesh);

		// Small front indicator strip on the -Z nose so forward direction is obvious
		const noseGeometry = new THREE.BoxGeometry(width * 0.78, height * 0.25, 0.12);
		const noseMaterial = new THREE.MeshStandardMaterial({
			color: 0xf5d76e,
			roughness: 0.35,
		});
		const noseMesh = new THREE.Mesh(noseGeometry, noseMaterial);
		noseMesh.position.set(0, height * 0.22, -length / 2 - 0.02);
		this.root.add(noseMesh);

		// 2. Four visual wheel cylinders mounted at their suspension attachment points
		const tireMaterial = new THREE.MeshStandardMaterial({
			color: 0x22262b,
			roughness: 0.85,
			metalness: 0.05,
		});
		const spokeMaterial = new THREE.MeshStandardMaterial({
			color: 0xcfd6de,
			roughness: 0.4,
			metalness: 0.5,
		});

		this.wheelVisuals = config.wheels.map((wheelConfig) =>
			this.createWheelVisual(wheelConfig, tireMaterial, spokeMaterial),
		);
	}

	private createWheelVisual(
		wheelConfig: WheelConfig,
		tireMaterial: THREE.Material,
		spokeMaterial: THREE.Material,
	): WheelVisual {
		const steerGroup = new THREE.Group();
		steerGroup.name = `Wheel_${wheelConfig.id}`;

		const spinGroup = new THREE.Group();
		steerGroup.add(spinGroup);

		// Rotate cylinder so its axle aligns with the local X-axis
		const tireGeometry = new THREE.CylinderGeometry(
			wheelConfig.radius,
			wheelConfig.radius,
			wheelConfig.width,
			24,
		);
		tireGeometry.rotateZ(Math.PI / 2);

		const tireMesh = new THREE.Mesh(tireGeometry, tireMaterial);
		tireMesh.castShadow = true;
		tireMesh.receiveShadow = true;
		spinGroup.add(tireMesh);

		// Spoke bar across the wheel face so spin is clearly visible
		const spokeGeometry = new THREE.BoxGeometry(
			wheelConfig.width + 0.02,
			wheelConfig.radius * 1.4,
			0.07,
		);
		const spokeMesh = new THREE.Mesh(spokeGeometry, spokeMaterial);
		spinGroup.add(spokeMesh);

		this.root.add(steerGroup);
		return { steerGroup, spinGroup };
	}

	/** Synchronize Three.js transforms from the latest physics state. */
	sync(
		chassisPosition: Vec3,
		chassisRotation: { x: number; y: number; z: number; w: number },
		wheelConfigs: readonly WheelConfig[],
		wheelStates: readonly WheelState[],
	): void {
		this.root.position.set(chassisPosition.x, chassisPosition.y, chassisPosition.z);
		this.root.quaternion.set(
			chassisRotation.x,
			chassisRotation.y,
			chassisRotation.z,
			chassisRotation.w,
		);

		for (let i = 0; i < this.wheelVisuals.length; i += 1) {
			const config = wheelConfigs[i];
			const state = wheelStates[i];
			const visual = this.wheelVisuals[i];

			// Hub sits below the mount point by (restLength - compression)
			const extension = config.suspensionRestLength - state.compression;
			visual.steerGroup.position.set(
				config.mountPoint.x,
				config.mountPoint.y - extension,
				config.mountPoint.z,
			);
			visual.steerGroup.rotation.y = state.steerAngle;
			visual.spinGroup.rotation.x = state.spinAngle;
		}
	}
}
