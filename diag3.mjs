import { chromium } from 'playwright';
const b = await chromium.launch({ channel:'chrome', args:['--use-gl=angle','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport:{width:1280,height:800} });
p.on('pageerror', e => console.log('PAGEERROR:', e.message.slice(0,300)));
await p.goto('http://localhost:3100/', { waitUntil:'load', timeout:60000 });
await p.waitForTimeout(6000);
await p.click('.overture').catch(()=>{});
await p.waitForTimeout(5000);
// 直接读 WebGL 后缓冲的像素，绕开 2D drawImage（preserveDrawingBuffer 为 false 时它会拿到空帧）
const stats = await p.evaluate(() => {
  const c = document.querySelector('#root canvas');
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  if (!gl) return { err: 'no gl ctx' };
  const w = 200, h = 130;
  const px = new Uint8Array(w*h*4);
  gl.readPixels(0,0,w,h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let lit=0, sum=0, max=0;
  for (let i=0;i<px.length;i+=4){ const l=(px[i]+px[i+1]+px[i+2])/3; sum+=l; if(l>max)max=l; if(l>12)lit++; }
  return { litRatio:+(lit/(w*h)).toFixed(4), avg:+(sum/(w*h)).toFixed(2), max,
           glLost: gl.isContextLost(), drawingBufferW: gl.drawingBufferWidth };
});
console.log('readPixels:', JSON.stringify(stats));
await p.screenshot({ path:'diag-shot.png' });
console.log('screenshot saved');
await b.close();
