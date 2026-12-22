import * as THREE from 'three';

export interface HeightmapTerrainOptions {
	/** Horizontal distance between neighbouring height samples, in world units. */
	cellSize?: number;
	/** Multiplier applied to values read from the text file. */
	heightScale?: number;
	/** Vertical offset applied after heightScale. */
	heightOffset?: number;
}

export interface HeightfieldData {
	/** Number of cell subdivisions along +Z (rows - 1). */
	nrows: number;
	/** Number of cell subdivisions along +X (columns - 1). */
	ncols: number;
	/** World-space heights in column-major order: heights[col * rows + row]. */
	heights: Float32Array;
	/** Total world-space extents of the heightfield centered at (0, 0, 0). */
	scale: { x: number; y: number; z: number };
}

/** A heightmap-backed terrain mesh. Grid rows map to +Z; columns map to +X. */
export class HeightmapTerrain {
	readonly mesh: THREE.Mesh;
	readonly rows: number;
	readonly columns: number;
	readonly cellSize: number;

	private readonly heights: number[][];
	private readonly heightScale: number;
	private readonly heightOffset: number;

	private constructor(data: number[][], options: HeightmapTerrainOptions = {}) {
		this.heights = data;
		this.rows = data.length;
		this.columns = data[0].length;
		this.cellSize = options.cellSize ?? 2;
		this.heightScale = options.heightScale ?? 1;
		this.heightOffset = options.heightOffset ?? 0;

		const geometry = this.createGeometry();
		const material = new THREE.MeshStandardMaterial({
			vertexColors: true,
			roughness: 0.95,
			metalness: 0,
		});

		this.mesh = new THREE.Mesh(geometry, material);
		this.mesh.name = 'HeightmapTerrain';
		this.mesh.receiveShadow = true;
	}

	/** Fetch and parse a whitespace-separated rectangular height grid. */
	static async fromUrl(
		url: string,
		options: HeightmapTerrainOptions = {},
	): Promise<HeightmapTerrain> {
		const response = await fetch(url);
		if (!response.ok) {
			throw new Error(`Could not load heightmap "${url}" (${response.status}).`);
		}

		const text = await response.text();
		const data = HeightmapTerrain.parseHeightmap(text);
		return new HeightmapTerrain(data, options);
	}

	/**
	 * File format: one row per line, values separated by spaces or tabs.
	 * Blank lines and lines beginning with # are ignored.
	 */
	static parseHeightmap(text: string): number[][] {
		const rows = text
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => line.length > 0 && !line.startsWith('#'))
			.map((line) => line.split(/[\s,]+/).map(Number));

		if (rows.length < 2 || rows[0].length < 2) {
			throw new Error('Heightmap must contain at least 2 rows and 2 columns.');
		}

		const expectedColumns = rows[0].length;
		for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
			if (rows[rowIndex].length !== expectedColumns) {
				throw new Error(`Heightmap row ${rowIndex + 1} has a different number of columns.`);
			}
			if (rows[rowIndex].some((height) => !Number.isFinite(height))) {
				throw new Error(`Heightmap row ${rowIndex + 1} contains a non-numeric value.`);
			}
		}

		return rows;
	}

	/** Bilinear height lookup in world coordinates. Values outside the map clamp to its edge. */
	getHeightAt(worldX: number, worldZ: number): number {
		const gridX = THREE.MathUtils.clamp(
			worldX / this.cellSize + (this.columns - 1) / 2,
			0,
			this.columns - 1,
		);
		const gridZ = THREE.MathUtils.clamp(
			worldZ / this.cellSize + (this.rows - 1) / 2,
			0,
			this.rows - 1,
		);

		const x0 = Math.floor(gridX);
		const z0 = Math.floor(gridZ);
		const x1 = Math.min(x0 + 1, this.columns - 1);
		const z1 = Math.min(z0 + 1, this.rows - 1);
		const tx = gridX - x0;
		const tz = gridZ - z0;

		const h00 = this.toWorldHeight(this.heights[z0][x0]);
		const h10 = this.toWorldHeight(this.heights[z0][x1]);
		const h01 = this.toWorldHeight(this.heights[z1][x0]);
		const h11 = this.toWorldHeight(this.heights[z1][x1]);
		const near = THREE.MathUtils.lerp(h00, h10, tx);
		const far = THREE.MathUtils.lerp(h01, h11, tx);

		return THREE.MathUtils.lerp(near, far, tz);
	}

	private toWorldHeight(rawHeight: number): number {
		return rawHeight * this.heightScale + this.heightOffset;
	}

	private createGeometry(): THREE.BufferGeometry {
		const positions: number[] = [];
		const colors: number[] = [];
		const indices: number[] = [];

		const rawValues = this.heights.flat();
		const minHeight = Math.min(...rawValues);
		const maxHeight = Math.max(...rawValues);
		const heightRange = Math.max(maxHeight - minHeight, 0.0001);
		const color = new THREE.Color();

		for (let row = 0; row < this.rows; row += 1) {
			for (let column = 0; column < this.columns; column += 1) {
				const x = (column - (this.columns - 1) / 2) * this.cellSize;
				const z = (row - (this.rows - 1) / 2) * this.cellSize;
				const rawHeight = this.heights[row][column];
				const y = this.toWorldHeight(rawHeight);

				positions.push(x, y, z);

				const normalized = (rawHeight - minHeight) / heightRange;
				// Low areas are green, mid elevations earthy, and high areas pale.
				if (normalized < 0.52) {
					const t = normalized / 0.52;
					color.setRGB(0.12 + 0.2 * t, 0.34 + 0.13 * t, 0.12 + 0.04 * t);
				} else {
					const t = (normalized - 0.52) / 0.48;
					color.setRGB(0.32 + 0.42 * t, 0.47 + 0.39 * t, 0.16 + 0.72 * t);
				}
				colors.push(color.r, color.g, color.b);
			}
		}

		for (let row = 0; row < this.rows - 1; row += 1) {
			for (let column = 0; column < this.columns - 1; column += 1) {
				const a = row * this.columns + column;
				const b = a + 1;
				const c = a + this.columns;
				const d = c + 1;

				// Counter-clockwise winding when viewed from above (+Y).
				indices.push(a, c, b, b, c, d);
			}
		}

		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
		geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
		geometry.setIndex(indices);
		geometry.computeVertexNormals();
		geometry.computeBoundingSphere();
		return geometry;
	}

	/**
	 * Export height samples in column-major order for physics heightfield colliders.
	 * Matches createGeometry(): columns map to +X, rows map to +Z, centered at origin.
	 */
	getHeightfieldData(): HeightfieldData {
		const heights = new Float32Array(this.rows * this.columns);

		for (let column = 0; column < this.columns; column += 1) {
			for (let row = 0; row < this.rows; row += 1) {
				heights[column * this.rows + row] = this.toWorldHeight(this.heights[row][column]);
			}
		}

		const nrows = this.rows - 1;
		const ncols = this.columns - 1;

		return {
			nrows,
			ncols,
			heights,
			scale: {
				x: ncols * this.cellSize,
				y: 1,
				z: nrows * this.cellSize,
			},
		};
	}
}
