import { chromium } from 'playwright';
const b = await chromium.launch({ channel:'chrome', args:['--use-gl=angle','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport:{width:1280,height:800} });
const fails = [];
p.on('response', r => { if (r.status() >= 400) fails.push(`${r.status()} ${r.url().slice(0,150)}`); });
p.on('requestfailed', r => fails.push(`FAILED ${r.url().slice(0,150)} :: ${r.failure()?.errorText}`));
p.on('pageerror', e => fails.push(`PAGEERROR ${e.message.slice(0,300)}`));
await p.goto('http://localhost:3002/', { waitUntil:'load', timeout:60000 });
await p.waitForTimeout(6000);
await p.click('.overture').catch(()=>{});
await p.waitForTimeout(5000);
// 用 R3F 官方暴露点找场景
const info = await p.evaluate(() => {
  const out = {};
  const c = document.querySelector('#root canvas');
  // three r160+ 下 __r3f 在 container 上
  const keys = c ? Object.keys(c).filter(k=>k.startsWith('__')) : [];
  out.canvasKeys = keys;
  const store = c?.__r3f?.store ?? c?.__r3f?.root;
  if (store) {
    const st = typeof store.getState === 'function' ? store.getState() : store;
    out.hasState = true;
    out.children = st.scene?.children?.length;
    out.cam = st.camera?.position?.toArray?.().map(n=>+n.toFixed(2));
    let m=0,pt=0,vis=0;
    st.scene?.traverse(o=>{ if(o.isMesh){m++; if(o.visible)vis++;} if(o.isPoints)pt++; });
    out.meshes=m; out.points=pt; out.visibleMeshes=vis;
  }
  return out;
});
console.log(JSON.stringify(info,null,2));
console.log('--- network/errors ---');
console.log(fails.length ? fails.join('\n') : '无');
await b.close();
