import * as THREE from 'three';

export class DebugCube {
  readonly mesh: THREE.Mesh;

  constructor(size = 2, color = 0xe05b42) {
    const geometry = new THREE.BoxGeometry(size, size, size);
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.55,
      metalness: 0.05,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'DebugCube';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  /** Place the cube so its bottom face rests on the supplied terrain height. */
  placeOnGround(x: number, z: number, groundHeight: number): void {
    const halfHeight = (this.mesh.geometry as THREE.BoxGeometry).parameters.height / 2;
    this.mesh.position.set(x, groundHeight + halfHeight, z);
  }
}
