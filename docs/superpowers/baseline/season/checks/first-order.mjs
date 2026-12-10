import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const { chromium } = await import(pathToFileURL(join(process.cwd(), "node_modules/playwright/index.mjs")).href);
const outputDir = mkdtempSync(join(tmpdir(), "dd86-run-"));
console.log("Results directory:", outputDir);
import { writeFileSync } from "node:fs";
const b=await chromium.launch();
try {
const p=await b.newPage({viewport:{width:980,height:590},reducedMotion:"reduce"});
p.setDefaultTimeout(75000);
const click=k=>p.locator('[data-a="'+k+'"]').click({force:true});
await p.goto("http://127.0.0.1:4186/",{waitUntil:"domcontentloaded"});
await p.waitForFunction(()=>window.__gameDebug);
await p.evaluate(async()=>{
const {Game}=await import("/src/game/game.ts");const update=Game.prototype.fixedStep;
Game.prototype.fixedStep=function(dt){window.auditGame=this;Game.prototype.fixedStep=update;return update.call(this,dt)};
});
await p.waitForFunction(()=>window.auditGame);
await click("event-dismiss");await click("play");
await p.screenshot({path:join(outputDir, "modes.png")});
await click("career");await p.screenshot({path:join(outputDir, "career.png")});await click("launch");
if(await p.locator('[data-a="tut-ok"]').isVisible())await click("tut-ok");
await p.waitForFunction(()=>window.auditGame.elapsed>0);
await p.evaluate(()=>window.auditGame.stop());
await p.screenshot({path:join(outputDir, "road.png")});
const res=await p.evaluate(async()=>{
const g=window.auditGame,{EVENTS}=await import("/src/game/career.ts");
const variants=[];
for(const [turnAt,targetSpeed,nitro] of [[12,15,false],[15,17,true],[10,20,true],[9,17,false],[18,26,true],[17,23,false],[16,21,true],[6,14,false]]){
g.car.repair();g.startCareer(EVENTS[0]);g.countdownLeft=0;g.tutorialEl.close();
const before=g.profile.money;let turned=false;let meters=0;let wrong=0;g.input.keys.clear();
for(let i=0;i<55*60+2&&g.order;i++){
const {car}=g, {x,z}=car.pos, v=car.vel.length();if(z<=-116+turnAt)turned=true;
const goal=turned?{x:58,z:-116}:{x:0,z:-116};
const a=Math.atan2(goal.x-x,goal.z-z)-car.heading;
const delta=Math.atan2(Math.sin(a),Math.cos(a));const keys=g.input.keys;keys.clear();
if(Math.abs(delta)>0.021) keys.add(delta<0?"KeyD":"KeyA");
if(v<targetSpeed||Math.abs(delta)<.25){keys.add("KeyW"); if(nitro&&Math.abs(delta)<.18)keys.add("ShiftLeft");}
else if(Math.abs(delta)>.42&&v>targetSpeed)keys.add("KeyS");
g.fixedStep(1/60);
meters+=Math.hypot(car.pos.x-x,car.pos.z-z);
if(!g.world.isOnRoad(car.pos.x,car.pos.z))wrong++;
}
variants.push({turnAt,targetSpeed,nitro,ok:g.lastResult.ok,time:+(55-g.timeLeft).toFixed(3),distanceWorldUnits:Math.round(meters),cargo:+g.car.cargo.toFixed(1),offRoadFrames:wrong,balanceDelta:g.profile.money-before,stars:g.lastResult.metric.stars,lines:g.lastResult.lines});
}
return variants;});
console.log(JSON.stringify(res,null,1));writeFileSync(join(outputDir, "driving.json"),JSON.stringify(res,null,2));
await p.screenshot({path:join(outputDir, "result.png")});
const e=await p.evaluate(async()=>{
const g=window.auditGame,{EVENTS}=await import("/src/game/career.ts");
g.car.repair(); g.startCareer(EVENTS[0]);g.countdownLeft=0;g.tutorialEl.close();
const before=g.profile.money;
g.car.damageCar(40);const health=g.car.hp;const cost=g.repairCost;
const beforeHPAtStart=g.car.hp;
g.startCareer(EVENTS[0]);const hpOnRestart=g.car.hp;
g.completeOrder(false,"Контрольная остановка");g.persistProfile();return {before,health,cost,hpOnRestart,beforeHPAtStart,after:g.profile.money,cartotal:g.profile.totalEarn,savedKeys:Object.keys(JSON.parse(localStorage.getItem("delivery-drift-86-save-v2")))};
});await p.reload({waitUntil:"domcontentloaded"});await p.waitForFunction(()=>window.__gameDebug);
e.hpAfterReload=await p.evaluate(()=>window.__gameDebug.hp());console.log("repair",e);writeFileSync(join(outputDir, "repair.json"),JSON.stringify(e,null,2));
}finally{await b.close()}
