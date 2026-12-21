import * as THREE from 'three';

export class CameraController {
	public position = new THREE.Vector3(10, 8, 10);
	public quaternion = new THREE.Quaternion();

	constructor(private camera: THREE.PerspectiveCamera) {
		// Initial orientation: look at origin
		this.lookAt(new THREE.Vector3(0, 0, 0));
		this.apply();
	}

	// Set camera position
	setPosition(x: number, y: number, z: number) {
		this.position.set(x, y, z);
		this.apply();
	}

	// Set orientation directly
	setQuaternion(q: THREE.Quaternion) {
		this.quaternion.copy(q).normalize();
		this.apply();
	}

	// Look at a world-space point
	lookAt(target: THREE.Vector3) {
		const temp = new THREE.Object3D();
		temp.position.copy(this.position);
		temp.lookAt(target);

		this.quaternion.copy(temp.quaternion);
		this.apply();
	}

	// Apply state to actual Three.js camera
	apply() {
		this.camera.position.copy(this.position);
		this.camera.quaternion.copy(this.quaternion);
	}

	// Rotate relative to camera's local axes
	rotateLocal(pitch: number, yaw: number, roll: number) {
		const delta = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'XYZ'));

		this.quaternion.multiply(delta).normalize();
		this.apply();
	}

	// Rotate relative to world axes
	rotateWorld(axis: THREE.Vector3, angle: number) {
		const delta = new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), angle);

		this.quaternion.premultiply(delta).normalize();
		this.apply();
	}
}
