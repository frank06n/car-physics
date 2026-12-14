import './style.css';
import { SceneManager } from './core/SceneManager';
import { HeightmapTerrain } from './terrain/HeightmapTerrain';
import { DebugCube } from './objects/DebugCube';

async function main(): Promise<void> {
  const viewport = document.querySelector<HTMLElement>('#viewport');
  if (!viewport) {
    throw new Error('Missing #viewport element.');
  }

  const app = new SceneManager(viewport);

  try {
    const terrain = await HeightmapTerrain.fromUrl('/terrain/heightmap.txt', {
      cellSize: 2,
      heightScale: 2.8,
      heightOffset: 0,
    });
    app.scene.add(terrain.mesh);

    const cube = new DebugCube(2.5);
    cube.placeOnGround(0, 0, terrain.getHeightAt(0, 0));
    app.scene.add(cube.mesh);
  } catch (error) {
    console.error('Scene setup failed:', error);
    showError(viewport, error);
  }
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
