import type { QuaternionLike, Vector3Like as Vec3 } from 'three';

export interface DebugLineCommand {
	ax: number;
	ay: number;
	az: number;
	bx: number;
	by: number;
	bz: number;
	color: number;
	channel: string;
}

export interface DebugSphereCommand {
	x: number;
	y: number;
	z: number;
	radius: number;
	color: number;
	channel: string;
}

/**
 * Pure physics-side debug gizmo recorder.
 * Uses reusable object pools so logging at 120 Hz avoids GC churn.
 */
export class DebugDraw {
	enabled = true;

	readonly lines: DebugLineCommand[] = [];
	readonly spheres: DebugSphereCommand[] = [];

	private _lineCount = 0;
	private _sphereCount = 0;

	get lineCount(): number {
		return this._lineCount;
	}

	get sphereCount(): number {
		return this._sphereCount;
	}

	/** O(1) reset; call right before running a physics step. */
	clear(): void {
		this._lineCount = 0;
		this._sphereCount = 0;
	}

	addLine(start: Vec3, end: Vec3, color = 0xffffff, channel = 'default'): void {
		if (!this.enabled) return;
		this.pushLine(start.x, start.y, start.z, end.x, end.y, end.z, color, channel);
	}

	/** Draw a ray starting at `origin` along `direction` scaled by `length`. */
	addRay(
		origin: Vec3,
		direction: Vec3,
		length: number,
		color = 0x00e5ff,
		channel = 'default',
	): void {
		if (!this.enabled) return;
		this.pushLine(
			origin.x,
			origin.y,
			origin.z,
			origin.x + direction.x * length,
			origin.y + direction.y * length,
			origin.z + direction.z * length,
			color,
			channel,
		);
	}

	/** Draw a 3D vector arrow with a 4-rib head visible from any camera angle. */
	addVector(
		origin: Vec3,
		vector: Vec3,
		scale = 1,
		color = 0x00ff88,
		headLength?: number,
		channel = 'default',
	): void {
		if (!this.enabled) return;

		const dx = vector.x * scale;
		const dy = vector.y * scale;
		const dz = vector.z * scale;
		const len = Math.hypot(dx, dy, dz);
		if (len < 1e-6) return;

		const tx = origin.x + dx;
		const ty = origin.y + dy;
		const tz = origin.z + dz;

		// Shaft
		this.pushLine(origin.x, origin.y, origin.z, tx, ty, tz, color, channel);

		// Unit direction
		const invLen = 1 / len;
		const ux = dx * invLen;
		const uy = dy * invLen;
		const uz = dz * invLen;

		const hl = Math.min(headLength ?? Math.min(0.22, len * 0.25), len * 0.4);
		const hr = hl * 0.4;

		// Build orthonormal perpendicular basis (s, b) around u
		let sx: number;
		let sy: number;
		let sz: number;
		if (Math.abs(uy) < 0.99) {
			// u × (0, 1, 0) = (-uz, 0, ux)
			const sLen = Math.hypot(uz, ux);
			sx = -uz / sLen;
			sy = 0;
			sz = ux / sLen;
		} else {
			// u × (1, 0, 0) = (0, uz, -uy)
			const sLen = Math.hypot(uz, uy);
			sx = 0;
			sy = uz / sLen;
			sz = -uy / sLen;
		}

		// b = u × s (already unit length)
		const bx = uy * sz - uz * sy;
		const by = uz * sx - ux * sz;
		const bz = ux * sy - uy * sx;

		// Arrowhead base point
		const px = tx - ux * hl;
		const py = ty - uy * hl;
		const pz = tz - uz * hl;

		this.pushLine(tx, ty, tz, px + sx * hr, py + sy * hr, pz + sz * hr, color, channel);
		this.pushLine(tx, ty, tz, px - sx * hr, py - sy * hr, pz - sz * hr, color, channel);
		this.pushLine(tx, ty, tz, px + bx * hr, py + by * hr, pz + bz * hr, color, channel);
		this.pushLine(tx, ty, tz, px - bx * hr, py - by * hr, pz - bz * hr, color, channel);
	}

	/** Draw a 3D cross marker at `position`. */
	addPoint(position: Vec3, size = 0.14, color = 0xffea00, channel = 'default'): void {
		if (!this.enabled) return;

		const h = size * 0.5;
		const { x, y, z } = position;
		this.pushLine(x - h, y, z, x + h, y, z, color, channel);
		this.pushLine(x, y - h, z, x, y + h, z, color, channel);
		this.pushLine(x, y, z - h, x, y, z + h, color, channel);
	}

	/** Draw a local RGB (X/Y/Z) orientation triad from a quaternion. */
	addAxes(origin: Vec3, rotation: QuaternionLike, size = 0.45, channel = 'default'): void {
		if (!this.enabled) return;

		const { x: qx, y: qy, z: qz, w: qw } = rotation;
		const xx = qx * qx;
		const yy = qy * qy;
		const zz = qz * qz;
		const xy = qx * qy;
		const xz = qx * qz;
		const yz = qy * qz;
		const wx = qw * qx;
		const wy = qw * qy;
		const wz = qw * qz;

		const { x, y, z } = origin;
		// +X (Red)
		this.pushLine(
			x,
			y,
			z,
			x + (1 - 2 * (yy + zz)) * size,
			y + 2 * (xy + wz) * size,
			z + 2 * (xz - wy) * size,
			0xff4444,
			channel,
		);
		// +Y (Green)
		this.pushLine(
			x,
			y,
			z,
			x + 2 * (xy - wz) * size,
			y + (1 - 2 * (xx + zz)) * size,
			z + 2 * (yz + wx) * size,
			0x44ff44,
			channel,
		);
		// +Z (Blue)
		this.pushLine(
			x,
			y,
			z,
			x + 2 * (xz + wy) * size,
			y + 2 * (yz - wx) * size,
			z + (1 - 2 * (xx + yy)) * size,
			0x4488ff,
			channel,
		);
	}

	/** Draw a 3-ring wireframe sphere (ideal for castSphere wheel sweeps). */
	addSphere(center: Vec3, radius: number, color = 0xffffff, channel = 'default'): void {
		if (!this.enabled || radius <= 0) return;

		let cmd = this.spheres[this._sphereCount];
		if (!cmd) {
			cmd = { x: 0, y: 0, z: 0, radius: 0, color: 0, channel: '' };
			this.spheres.push(cmd);
		}

		cmd.x = center.x;
		cmd.y = center.y;
		cmd.z = center.z;
		cmd.radius = radius;
		cmd.color = color;
		cmd.channel = channel;
		this._sphereCount += 1;
	}

	private pushLine(
		ax: number,
		ay: number,
		az: number,
		bx: number,
		by: number,
		bz: number,
		color: number,
		channel: string,
	): void {
		let cmd = this.lines[this._lineCount];
		if (!cmd) {
			cmd = { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, color: 0, channel: '' };
			this.lines.push(cmd);
		}

		cmd.ax = ax;
		cmd.ay = ay;
		cmd.az = az;
		cmd.bx = bx;
		cmd.by = by;
		cmd.bz = bz;
		cmd.color = color;
		cmd.channel = channel;
		this._lineCount += 1;
	}
}
