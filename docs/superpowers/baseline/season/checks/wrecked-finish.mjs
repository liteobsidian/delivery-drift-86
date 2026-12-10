import { strict as assert } from 'node:assert';
const root=process.cwd();
const {chromium}=await import(root+'/node_modules/playwright/index.mjs');
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:800,height:450}});
page.on('pageerror',console.error);
const saveKey='delivery-drift-86-save-v2';
const ids=['tokyo','yokohama','spb','kazan','sochi'];
const modes=['delivery','drift-trial','time-attack'];
const prefix=ids.flatMap(id=>modes.map(mode=>id+'-'+mode));
const ctrl=data=>page.locator('[data-a="'+data+'"]');
const dump=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),saveKey);
const cp=()=>page.evaluate(()=>window.__gameDebug.modeState().checkpoint);
try {
 await page.addInitScript(({key,events})=>{
  const n=Number(new URL(location.href).searchParams.get('stages'));
  localStorage.setItem(key,JSON.stringify({economyVersion:1,career:Object.fromEntries(events.slice(0,n).map(k=>[k,1]))}));
 },{key:saveKey,events:prefix});
 for(const stage of [2]) {
  await page.goto('http://127.0.0.1:4186/?stages='+stage);
  await ctrl('play').waitFor();
  if(await ctrl('event-dismiss').count()) await ctrl('event-dismiss').click();
  await ctrl('play').click(); await ctrl('career').click(); await ctrl('launch').click();
  const tut=page.locator('dialog[open] [data-a="tut-ok"]');
  if(await tut.count()) await tut.click();
  await page.waitForFunction(()=>window.__gameDebug.screen()==='playing'&&window.__gameDebug.modeState().elapsed>0, {timeout:20000});
  if(stage===13) {
   await page.evaluate(()=>{window.__gameDebug.seedDriftChainForTest(200, 0);window.__gameDebug.setElapsedForTest(59.98);});
   await page.getByText('ЭТАП ПРОЙДЕН',{exact:true}).waitFor();
   console.log(stage+1,await page.locator('.result-lines').innerText(),(await dump()).career['sochi-drift-trial']);
   continue;
  }
  const course=await page.evaluate(()=>window.__gameDebug.modeState().course);
  const transport=async(p)=>page.evaluate(({x,z,h,s})=>window.__gameDebug.teleport(x,z,h,s),p);
  await transport(course.checkpoints[1]);
  await page.waitForTimeout(250);
  assert.equal(await cp(),0);
  const first=course.checkpoints[0];
  const candidates=[[-7,-3],[-7,4],[7,4],[7,-3],[-5,6],[5,6],[-8,2],[-8,0],[-7,0],[-5,-6],[-2,-8],[-1,-8]];
  let accepted=null;
  for(const [x,z] of candidates){
   const p={x:first.x+x,z:first.z+z,h:Math.PI,s:0};
   const headingRoad=await page.evaluate(({x,z})=>window.__gameDebug.roadProbe(x,z).onRoad,p);
   if(headingRoad) continue;
   await transport(p);
   await page.waitForTimeout(250);
   if(await cp()===1){const pos=await page.evaluate(()=>window.__gameProbe());accepted={p,pos,isOnRoad:await page.evaluate(({x,z})=>window.__gameDebug.roadProbe(x,z).onRoad,pos),distance:Math.hypot(pos.x-first.x,pos.z-first.z)};break;}
  }
  if(!accepted) await transport({...first,h:Math.PI,s:0});
  await page.waitForFunction(()=>window.__gameDebug.modeState().checkpoint===1);
  for(const [index,g] of course.checkpoints.entries()) if(index) {
   if(index===4){
     await page.evaluate(()=>{window.__gameDebug.setElapsedForTest(35);window.__gameDebug.damageTest();window.__gameDebug.damageTest();});
     await page.waitForFunction(()=>window.__gameDebug.wrecked()&&window.__gameDebug.wreckTimer()>0);
     console.log('before finish',await page.evaluate(()=>[window.__gameDebug.hp(),window.__gameDebug.wrecked(),window.__gameDebug.wreckTimer()]));
   }
   await transport({...g,h:Math.PI,s:0}); await page.waitForFunction(expected=>window.__gameDebug.modeState().checkpoint===expected,index+1);
  }
  await page.getByText('ЭТАП ПРОЙДЕН',{exact:true}).waitFor();
  console.log('after finish',await page.evaluate(()=>[window.__gameDebug.hp(),window.__gameDebug.wrecked(),window.__gameDebug.wreckTimer()]));
  console.log(stage+1,'outOfOrderRejected',true,'offRoadAccepted',JSON.stringify(accepted),'record', (await dump()).records[course.mapId+':'+course.recordKey+':ae86']);
 }
}finally{await browser.close();}
