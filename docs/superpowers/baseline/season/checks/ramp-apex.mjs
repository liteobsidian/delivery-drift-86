import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const { chromium } = await import(pathToFileURL(resolve('node_modules/playwright/index.mjs')).href);
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
try {
 const page=await browser.newPage({viewport:{width:960,height:540},reducedMotion:'reduce'});
 page.setDefaultTimeout(75000);
 await page.goto(process.env.BASELINE_URL || 'http://127.0.0.1:4186/');
 await page.waitForFunction(()=>window.__gameDebug);
 await page.evaluate(async()=>{ const {Game}=await import('/src/game/game.ts'); const fn=Game.prototype.fixedStep; Game.prototype.fixedStep=function(dt){window.baselineGame=this;Game.prototype.fixedStep=fn; return fn.call(this,dt)}; });
 await page.waitForFunction(()=>window.baselineGame);
 for (const id of ['event-dismiss','play','career','launch']) {const b=page.locator(`[data-a="${id}"]`); if(id!=='event-dismiss'||await b.isVisible())await b.click();}
 const tutorial=page.locator('[data-a="tut-ok"]');if(await tutorial.isVisible())await tutorial.click();
 await page.waitForFunction(()=>window.baselineGame.elapsed>0);
 const result=await page.evaluate(()=>{
  const g=window.baselineGame; g.stop(); const r=g.world.ramps.reduce((a,b)=>Math.hypot(a.x-119.5,a.z-15.9748)<Math.hypot(b.x-119.5,b.z-15.9748)?a:b);
  window.__gameDebug.teleport(r.x-5*r.dx,r.z-5*r.dz, Math.atan2(r.dx,r.dz),35);
  let maxY=0; for(let i=0;i<180;i++){g.fixedStep(1/60);g.renderFrame(1/60);maxY=Math.max(maxY,g.car.group.position.y);if(maxY>0.5&&g.car.group.position.y<maxY)break;}
  const {x,y,z}=g.car.group.position;
  g.camera.position.set(x+11,y+3,z+11);g.camera.lookAt(x,y*0.55,z);g.renderer.render(g.scene,g.camera);
  return {x,y,z,maxY,ramp:{x:r.x,z:r.z,dx:r.dx,dz:r.dz}};
 });
 console.log(JSON.stringify(result));if(result.maxY<1)throw Error('Ramp was not reached');
 await page.screenshot({path:process.argv[2] || 'ramp-apex.png'});
}finally{await browser.close()}
