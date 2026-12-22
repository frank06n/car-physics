import * as THREE from 'three';
import type { DebugDraw } from '../physics/DebugDraw';

export interface DebugDrawRendererOptions {
	/** Initial line-segment buffer capacity (auto-grows if exceeded). */
	initialLineCapacity?: number;
	/** When true, gizmos draw on top of the car and terrain (depthTest disabled). */
	overlay?: boolean;
}

/**
 * Renders physics DebugDraw commands using a single dynamic LineSegments buffer
 * and a pool of 3-ring wireframe sphere gizmos.
 */
export class DebugDrawRenderer {
	readonly group = new THREE.Group();

	private readonly overlay: boolean;
	private readonly channelVisibility = new Map<string, boolean>();
	private readonly tempColor = new THREE.Color();

	// Batched lines (rays, vectors, points, axes)
	private lineCapacity: number;
	private positionArray: Float32Array;
	private colorArray: Float32Array;
	private readonly lineGeometry: THREE.BufferGeometry;
	private readonly lineMaterial: THREE.LineBasicMaterial;
	private readonly lineSegments: THREE.LineSegments;

	// Pooled wireframe spheres
	private readonly unitSphereGeometry: THREE.BufferGeometry;
	private readonly sphereMaterialCache = new Map<number, THREE.LineBasicMaterial>();
	private readonly spherePool: THREE.LineSegments[] = [];

	constructor(scene: THREE.Scene, options: DebugDrawRendererOptions = {}) {
		this.overlay = options.overlay ?? true;
		this.lineCapacity = options.initialLineCapacity ?? 1024;
		this.group.name = 'DebugDraw';

		this.positionArray = new Float32Array(this.lineCapacity * 6);
		this.colorArray = new Float32Array(this.lineCapacity * 6);

		this.lineGeometry = new THREE.BufferGeometry();
		this.lineGeometry.setAttribute(
			'position',
			new THREE.BufferAttribute(this.positionArray, 3).setUsage(THREE.DynamicDrawUsage),
		);
		this.lineGeometry.setAttribute(
			'color',
			new THREE.BufferAttribute(this.colorArray, 3).setUsage(THREE.DynamicDrawUsage),
		);
		this.lineGeometry.setDrawRange(0, 0);

		this.lineMaterial = new THREE.LineBasicMaterial({
			vertexColors: true,
			depthTest: !this.overlay,
			depthWrite: !this.overlay,
			transparent: this.overlay,
			opacity: this.overlay ? 0.92 : 1,
		});

		this.lineSegments = new THREE.LineSegments(this.lineGeometry, this.lineMaterial);
		this.lineSegments.frustumCulled = false;
		if (this.overlay) {
			this.lineSegments.renderOrder = 999;
		}
		this.group.add(this.lineSegments);

		this.unitSphereGeometry = this.createUnitSphereGeometry(24);
		scene.add(this.group);
	}

	/** Show or hide a named gizmo channel (e.g. 'suspension', 'tire'). */
	setChannelEnabled(channel: string, enabled: boolean): void {
		this.channelVisibility.set(channel, enabled);
	}

	isChannelEnabled(channel: string): boolean {
		return this.channelVisibility.get(channel) ?? true;
	}

	toggleChannel(channel: string): boolean {
		const next = !this.isChannelEnabled(channel);
		this.setChannelEnabled(channel, next);
		return next;
	}

	/** Upload the latest recorded commands into GPU buffers. Call once per render frame. */
	sync(debugDraw: DebugDraw): void {
		if (!debugDraw.enabled) {
			this.lineGeometry.setDrawRange(0, 0);
			this.hideUnusedSpheres(0);
			return;
		}

		// 1. Upload lines
		const lineCount = debugDraw.lineCount;
		if (lineCount > this.lineCapacity) {
			this.growLineBuffers(Math.max(lineCount, this.lineCapacity * 2));
		}

		let offset = 0;
		for (let i = 0; i < lineCount; i += 1) {
			const cmd = debugDraw.lines[i];
			if (!this.isChannelEnabled(cmd.channel)) continue;

			this.positionArray[offset] = cmd.ax;
			this.positionArray[offset + 1] = cmd.ay;
			this.positionArray[offset + 2] = cmd.az;
			this.positionArray[offset + 3] = cmd.bx;
			this.positionArray[offset + 4] = cmd.by;
			this.positionArray[offset + 5] = cmd.bz;

			this.tempColor.setHex(cmd.color);
			this.colorArray[offset] = this.tempColor.r;
			this.colorArray[offset + 1] = this.tempColor.g;
			this.colorArray[offset + 2] = this.tempColor.b;
			this.colorArray[offset + 3] = this.tempColor.r;
			this.colorArray[offset + 4] = this.tempColor.g;
			this.colorArray[offset + 5] = this.tempColor.b;

			offset += 6;
		}

		const posAttr = this.lineGeometry.getAttribute('position') as THREE.BufferAttribute;
		const colAttr = this.lineGeometry.getAttribute('color') as THREE.BufferAttribute;
		posAttr.needsUpdate = true;
		colAttr.needsUpdate = true;
		this.lineGeometry.setDrawRange(0, offset / 3);

		// 2. Position pooled wireframe spheres
		let usedSpheres = 0;
		for (let i = 0; i < debugDraw.sphereCount; i += 1) {
			const cmd = debugDraw.spheres[i];
			if (!this.isChannelEnabled(cmd.channel)) continue;

			const sphere = this.acquireSphere(usedSpheres);
			sphere.visible = true;
			sphere.position.set(cmd.x, cmd.y, cmd.z);
			sphere.scale.setScalar(cmd.radius);
			sphere.material = this.getSphereMaterial(cmd.color);
			usedSpheres += 1;
		}

		this.hideUnusedSpheres(usedSpheres);
	}

	dispose(): void {
		this.group.removeFromParent();
		this.lineGeometry.dispose();
		this.lineMaterial.dispose();
		this.unitSphereGeometry.dispose();
		for (const material of this.sphereMaterialCache.values()) {
			material.dispose();
		}
		this.sphereMaterialCache.clear();
	}

	private growLineBuffers(newCapacity: number): void {
		this.lineCapacity = newCapacity;
		this.positionArray = new Float32Array(newCapacity * 6);
		this.colorArray = new Float32Array(newCapacity * 6);

		this.lineGeometry.setAttribute(
			'position',
			new THREE.BufferAttribute(this.positionArray, 3).setUsage(THREE.DynamicDrawUsage),
		);
		this.lineGeometry.setAttribute(
			'color',
			new THREE.BufferAttribute(this.colorArray, 3).setUsage(THREE.DynamicDrawUsage),
		);
	}

	private acquireSphere(index: number): THREE.LineSegments {
		let sphere = this.spherePool[index];
		if (!sphere) {
			sphere = new THREE.LineSegments(this.unitSphereGeometry, this.getSphereMaterial(0xffffff));
			if (this.overlay) {
				sphere.renderOrder = 999;
			}
			this.spherePool.push(sphere);
			this.group.add(sphere);
		}
		return sphere;
	}

	private hideUnusedSpheres(startIndex: number): void {
		for (let i = startIndex; i < this.spherePool.length; i += 1) {
			this.spherePool[i].visible = false;
		}
	}

	private getSphereMaterial(color: number): THREE.LineBasicMaterial {
		let material = this.sphereMaterialCache.get(color);
		if (!material) {
			material = new THREE.LineBasicMaterial({
				color,
				depthTest: !this.overlay,
				depthWrite: !this.overlay,
				transparent: this.overlay,
				opacity: this.overlay ? 0.9 : 1,
			});
			this.sphereMaterialCache.set(color, material);
		}
		return material;
	}

	private createUnitSphereGeometry(segments: number): THREE.BufferGeometry {
		const positions: number[] = [];
		const step = (Math.PI * 2) / segments;

		for (let i = 0; i < segments; i += 1) {
			const a0 = i * step;
			const a1 = (i + 1) * step;
			const c0 = Math.cos(a0);
			const s0 = Math.sin(a0);
			const c1 = Math.cos(a1);
			const s1 = Math.sin(a1);

			// XY, XZ, and YZ great circles
			positions.push(c0, s0, 0, c1, s1, 0);
			positions.push(c0, 0, s0, c1, 0, s1);
			positions.push(0, c0, s0, 0, c1, s1);
		}

		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
		return geometry;
	}
}
