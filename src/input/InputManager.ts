export class InputManager {
	private keys = new Set<string>();
	private pointerLocked = false;

	private mouse = {
		x: 0,
		y: 0,
		deltaX: 0,
		deltaY: 0,
		buttons: new Set<number>(),
		wheel: 0,
	};

	constructor(private element: HTMLElement = document.body) {
		window.addEventListener('keydown', this.onKeyDown);
		window.addEventListener('keyup', this.onKeyUp);

		this.element.addEventListener('mousemove', this.onMouseMove);
		this.element.addEventListener('mousedown', this.onMouseDown);
		window.addEventListener('mouseup', this.onMouseUp);
		this.element.addEventListener('wheel', this.onWheel);
		window.addEventListener('blur', this.clear);
		document.addEventListener('pointerlockchange', this.onPointerLockChange);
	}

	// Keyboard
	private onKeyDown = (e: KeyboardEvent) => {
		this.keys.add(e.code);
	};

	private onKeyUp = (e: KeyboardEvent) => {
		this.keys.delete(e.code);
	};

	isKeyDown(key: string): boolean {
		return this.keys.has(key);
	}

	// Pointer lock (modern-game free mouse look)
	requestPointerLock(): void {
		if (!this.pointerLocked) {
			this.element.requestPointerLock?.();
		}
	}

	isPointerLocked(): boolean {
		return this.pointerLocked;
	}

	private onPointerLockChange = () => {
		this.pointerLocked = document.pointerLockElement === this.element;
		this.mouse.deltaX = 0;
		this.mouse.deltaY = 0;
	};

	// Mouse movement
	private onMouseMove = (e: MouseEvent) => {
		const rect = this.element.getBoundingClientRect();

		this.mouse.x = e.clientX - rect.left;
		this.mouse.y = e.clientY - rect.top;

		this.mouse.deltaX += e.movementX;
		this.mouse.deltaY += e.movementY;
	};

	// Mouse buttons: 0 = left, 1 = middle, 2 = right
	private onMouseDown = (e: MouseEvent) => {
		this.mouse.buttons.add(e.button);
	};

	private onMouseUp = (e: MouseEvent) => {
		this.mouse.buttons.delete(e.button);
	};

	isMouseDown(button = 0): boolean {
		return this.mouse.buttons.has(button);
	}

	// Scroll
	private onWheel = (e: WheelEvent) => {
		this.mouse.wheel += e.deltaY;
	};

	// Reset per-frame mouse values
	update() {
		this.mouse.deltaX = 0;
		this.mouse.deltaY = 0;
		this.mouse.wheel = 0;
	}

	getMouse() {
		return {
			x: this.mouse.x,
			y: this.mouse.y,
			deltaX: this.mouse.deltaX,
			deltaY: this.mouse.deltaY,
			wheel: this.mouse.wheel,
			left: this.isMouseDown(0),
			middle: this.isMouseDown(1),
			right: this.isMouseDown(2),
		};
	}

	private clear = () => {
		this.keys.clear();
		this.mouse.buttons.clear();
	};

	dispose() {
		window.removeEventListener('keydown', this.onKeyDown);
		window.removeEventListener('keyup', this.onKeyUp);

		this.element.removeEventListener('mousemove', this.onMouseMove);
		this.element.removeEventListener('mousedown', this.onMouseDown);
		window.removeEventListener('mouseup', this.onMouseUp);
		this.element.removeEventListener('wheel', this.onWheel);
		window.removeEventListener('blur', this.clear);
		document.removeEventListener('pointerlockchange', this.onPointerLockChange);
	}
}
