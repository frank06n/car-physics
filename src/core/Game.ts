import * as THREE from 'three';

export class Game {
	private timer = new THREE.Timer();
	private running = false;
	private animationId = 0;

	public deltaTime = 0;
	public elapsedTime = 0;
	public fps = 0;

	private fpsFrames = 0;
	private fpsTimer = 0;

	constructor(
		private updateCallback: (dt: number) => void,
		private renderCallback: () => void,
	) {}

	start() {
		if (this.running) return;

		this.running = true;
		this.timer.reset();

		this.loop();
	}

	stop() {
		this.running = false;
		cancelAnimationFrame(this.animationId);
	}

	private loop = () => {
		if (!this.running) return;

		this.timer.update();

		// Delta time in seconds
		this.deltaTime = Math.min(this.timer.getDelta(), 0.05);

		this.elapsedTime += this.deltaTime;

		// Update
		this.updateCallback(this.deltaTime);

		// Render
		this.renderCallback();

		// FPS calculation
		this.fpsFrames++;
		this.fpsTimer += this.deltaTime;

		if (this.fpsTimer >= 1) {
			this.fps = this.fpsFrames / this.fpsTimer;
			this.fpsFrames = 0;
			this.fpsTimer = 0;
		}

		this.animationId = requestAnimationFrame(this.loop);
	};
}
