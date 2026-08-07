import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const logs = [];
p.on('console', m => logs.push(`[${m.type()}] ${m.text().slice(0,300)}`));
p.on('pageerror', e => logs.push(`[PAGEERROR] ${e.message.slice(0,400)}`));
await p.goto('http://localhost:3002/', { waitUntil: 'load', timeout: 60000 });
await p.waitForTimeout(7000);
await p.click('.overture').catch(()=>{});
await p.waitForTimeout(4000);
const info = await p.evaluate(() => {
  const c = document.querySelector('#root canvas');
  const out = { canvas: !!c, w: c?.width, h: c?.height, style: c?.getAttribute('style') };
  const st = c?.__r3f?.root?.getState?.();
  if (st) {
    out.sceneChildren = st.scene.children.length;
    out.camPos = st.camera.position.toArray().map(n=>+n.toFixed(2));
    out.frameloop = st.frameloop;
    let meshes=0, points=0, visibleMeshes=0;
    st.scene.traverse(o => {
      if (o.isMesh) { meshes++; if(o.visible) visibleMeshes++; }
      if (o.isPoints) points++;
    });
    out.meshes = meshes; out.points = points; out.visibleMeshes = visibleMeshes;
  } else out.noR3FState = true;
  return out;
});
console.log(JSON.stringify(info, null, 2));
console.log('--- logs ---');
console.log(logs.slice(0,25).join('\n'));
await b.close();
