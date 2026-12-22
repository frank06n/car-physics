import './style.css';
import { SceneManager } from './core/SceneManager';
import { HeightmapTerrain } from './terrain/HeightmapTerrain';
import { DebugCube } from './objects/DebugCube';
import { InputManager } from './input/InputManager';
import { CameraController } from './rendering/CameraController';
import { ThirdPersonCamera } from './rendering/ThirdPersonCamera';
import { Game } from './core/Game';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { VehicleChassis } from './physics/VehicleChassis';
import { VehicleVisuals } from './objects/VehicleVisuals';
import { DebugDraw } from './physics/DebugDraw';
import { DebugDrawRenderer } from './rendering/DebugDrawRenderer';
import type { VehicleInput } from './physics/VehicleTypes';

async function main(): Promise<void> {
	const viewport = document.querySelector<HTMLElement>('#viewport');
	if (!viewport) {
		throw new Error('Missing #viewport element.');
	}

	const app = new SceneManager(viewport);
	const input = new InputManager(app.renderer.domElement);
	const cameraController = new CameraController(app.camera);

	// Click viewport to lock mouse for modern-game free look (Esc releases)
	app.renderer.domElement.addEventListener('click', () => {
		input.requestPointerLock();
	});

	const FIXED_DT = 1 / 120;
	let physicsWorld: PhysicsWorld;
	let terrain: HeightmapTerrain;
	let vehicle: VehicleChassis;
	let vehicleVisuals: VehicleVisuals;
	let thirdPersonCamera: ThirdPersonCamera;
	let debugDraw: DebugDraw;
	let debugDrawRenderer: DebugDrawRenderer;

	try {
		physicsWorld = await PhysicsWorld.create(FIXED_DT);

		terrain = await HeightmapTerrain.fromUrl('/terrain/heightmap.txt', {
			cellSize: 2,
			heightScale: 2.8,
			heightOffset: 0,
		});
		app.scene.add(terrain.mesh);
		physicsWorld.createTerrainCollider(terrain.getHeightfieldData());

		const cube = new DebugCube(2.5);
		cube.placeOnGround(0, 0, terrain.getHeightAt(0, 0));
		app.scene.add(cube.mesh);

		debugDraw = new DebugDraw();
		debugDrawRenderer = new DebugDrawRenderer(app.scene, { overlay: true });

		const spawnX = 8;
		const spawnZ = 0;
		const spawnY = terrain.getHeightAt(spawnX, spawnZ) + 4;

		vehicle = new VehicleChassis(
			physicsWorld,
			{ x: spawnX, y: spawnY, z: spawnZ },
			undefined,
			debugDraw,
		);
		vehicle.reset({ x: spawnX, y: spawnY, z: spawnZ }, 0.25, 0.1);

		vehicleVisuals = new VehicleVisuals(vehicle.config);
		vehicleVisuals.sync(
			vehicle.getPosition(),
			vehicle.getRotation(),
			vehicle.config.wheels,
			vehicle.wheelStates,
		);
		app.scene.add(vehicleVisuals.root);

		thirdPersonCamera = new ThirdPersonCamera(cameraController, {
			getGroundHeight: (x, z) => terrain.getHeightAt(x, z),
			castRay: (origin, direction, maxDistance) => {
				const hit = physicsWorld.castRay(origin, direction, maxDistance, vehicle.rigidBody);
				return hit ? hit.distance : null;
			},
		});
		thirdPersonCamera.snapTo(vehicleVisuals.root.position);
	} catch (error) {
		console.error('Scene setup failed:', error);
		showError(viewport, error);
		return;
	}

	let accumulator = 0;
	let wasResetDown = false;
	let wasImpulseDown = false;
	let wasViewDown = false;

	const game = new Game(
		(dt) => {
			// Edge-triggered controls
			const isResetDown = input.isKeyDown('KeyR');
			if (isResetDown && !wasResetDown) {
				const dropY = terrain.getHeightAt(8, 0) + 4;
				vehicle.reset({ x: 8, y: dropY, z: 0 }, 0.25, 0.1);
			}
			wasResetDown = isResetDown;

			const isImpulseDown = input.isKeyDown('KeyF');
			if (isImpulseDown && !wasImpulseDown) {
				const pos = vehicle.getPosition();
				vehicle.applyTestImpulse(
					{ x: 1500, y: 6500, z: 0 },
					{ x: pos.x - 0.5, y: pos.y, z: pos.z },
				);
			}
			wasImpulseDown = isImpulseDown;

			const isViewDown = input.isKeyDown('KeyV');
			if (isViewDown && !wasViewDown) {
				thirdPersonCamera.cycleViewPreset();
			}
			wasViewDown = isViewDown;

			const isSuspGizmoDown = input.isKeyDown('Digit1');
			const isTireGizmoDown = input.isKeyDown('Digit2');

			debugDrawRenderer.setChannelEnabled('suspension', isSuspGizmoDown);
			debugDrawRenderer.setChannelEnabled('tire', isTireGizmoDown);

			const vehicleInput = {
				throttle: input.isKeyDown('KeyW') ? 1 : 0,
				brake: input.isKeyDown('KeyS') ? 1 : 0,
				handbrake: input.isKeyDown('Space') ? 1 : 0,
				steer: input.isKeyDown('KeyA') ? -1 : input.isKeyDown('KeyD') ? 1 : 0,
			} as VehicleInput;

			// Fixed-timestep physics loop
			accumulator += dt;
			while (accumulator >= FIXED_DT) {
				debugDraw.clear();
				vehicle.update(FIXED_DT, vehicleInput);
				physicsWorld.step();
				accumulator -= FIXED_DT;
			}

			// Sync vehicle visuals
			vehicleVisuals.sync(
				vehicle.getPosition(),
				vehicle.getRotation(),
				vehicle.config.wheels,
				vehicle.wheelStates,
			);
			debugDrawRenderer.sync(debugDraw);

			// 3rd-person mouse orbit (works via pointer lock OR left-click drag)
			const mouse = input.getMouse();
			if (input.isPointerLocked() || mouse.left) {
				thirdPersonCamera.addLookDelta(mouse.deltaX, mouse.deltaY);
			}
			thirdPersonCamera.update(dt, vehicleVisuals.root.position);

			input.update();
		},
		() => {
			app.render();
		},
	);

	game.start();
}

function showError(container: HTMLElement, error: unknown): void {
	const message = error instanceof Error ? error.message : String(error);
	const element = document.createElement('div');
	element.style.cssText = [
		'position:absolute',
		'left:20px',
		'bottom:20px',
		'max-width:560px',
		'padding:12px 16px',
		'border:1px solid #b84d4d',
		'border-radius:8px',
		'background:#321d22',
		'color:#ffd9d9',
		'font:13px/1.5 system-ui,sans-serif',
	].join(';');
	element.textContent = `Could not create the scene: ${message}`;
	container.appendChild(element);
}

void main();
