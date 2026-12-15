import { F1Engine } from './engine/F1Engine';
import { HudUI } from './ui/hud';

async function bootstrap(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) {
    throw new Error('Root #app container not found.');
  }

  // Dedicated canvas mount layer behind HUD
  const viewport = document.createElement('div');
  viewport.id = 'f1-viewport';
  viewport.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;overflow:hidden;';
  app.appendChild(viewport);

  // Dedicated HUD overlay layer
  const hudRoot = document.createElement('div');
  hudRoot.id = 'f1-hud-root';
  hudRoot.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:10;';
  app.appendChild(hudRoot);

  try {
    const engine = new F1Engine(viewport);
    await engine.init();

    const hud = new HudUI(hudRoot, engine);

    // Expose debug hook for automated inspection/testing
    (window as Window & { __f1Engine?: F1Engine }).__f1Engine = engine;

    window.addEventListener('beforeunload', () => {
      hud.destroy();
      engine.dispose();
    });
  } catch (err) {
    console.error('[F1 Bootstrap Error]', err);
    const msg = err instanceof Error ? err.message : String(err);
    app.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:center;height:100%;padding:24px;background:#0a1120;color:#eef3fb;font-family:monospace;">
        <div style="max-width:560px;border:1px solid rgba(220,0,0,0.6);background:rgba(16,24,42,0.92);padding:24px;border-radius:8px;">
          <div style="color:#fcd700;font-weight:700;letter-spacing:0.08em;margin-bottom:8px;">ORACLE RED BULL // RENDERER INIT ERROR</div>
          <div style="color:#d6deee;font-size:13px;line-height:1.5;">${msg}</div>
        </div>
      </div>
    `;
  }
}

void bootstrap();
