const root=process.cwd();
const {build}=await import(root+'/node_modules/esbuild/lib/main.js');
const {outputFiles}=await build({stdin:{contents:`
import {EVENTS,targets} from './src/game/career';
import {careerTimeAttackCourse,careerDeliveries,careerDeliveryChoices,careerDriftRoutes,TOKYO_DELIVERY} from './src/game/career-routes';
import {cityLayoutFor,isOnLayoutRoad,distanceToRoadPath} from './src/game/map-layouts';
import {guideAlongRoads} from './src/game/delivery-routing';
import {scaleMoney} from './src/game/economy';
const d=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const sum=(list)=>list.slice(1).reduce((s,p,i)=>s+d(list[i],p),0);
const samples=(a,b)=>Array.from({length:Math.ceil(d(a,b)*2)+1},(_,i,arr)=>i);
const rounds=(v)=>Number(v.toFixed(2));
const probe=(layout,{x,z})=>isOnLayoutRoad(layout,x,z);
const lerp=(a,b,t)=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t});
const chord=(layout,a,b)=>{
 const n=Math.ceil(d(a,b)/0.5); let off=0;
 for(let i=0;i<n;i++) if(!probe(layout,lerp(a,b,(i+.5)/n))) off++;
 return rounds(d(a,b)*off/n);
};
for(const e of EVENTS) {
 const layout=cityLayoutFor(e.map);
 if(e.leg===0) {
  const routes=careerDeliveryChoices[e.map] ?? [careerDeliveries[e.map] ?? {...TOKYO_DELIVERY,distance:110,reward:scaleMoney(400),stops:[TOKYO_DELIVERY.dest]}];
  for(const route of routes) console.log(e.number,e.title,route.id,route.stops.length,'m advertised/actual/straight',rounds(route.distance),rounds(sum([route.start,...route.line])),rounds(sum([route.start,...route.stops])),'time',route.timeLimit,'rub',route.reward,'targets',targets(e).join('/'));
 } else if(e.leg===1) {
  const route=careerDriftRoutes[e.map];
  console.log(e.number,e.title,'line m',rounds(sum(route.line)),'approach m',rounds(d(route.start,route.line[0])),'targets',targets(e).join('/'));
 } else {
  const c=careerTimeAttackCourse(e.map);
  const road=layout.trafficRoutes.find(r=>r.id===c.routeId);
  const gates=[c.start,...c.checkpoints];
   const legs=c.checkpoints.map((to,i)=>{
    const guide=guideAlongRoads(layout,to);
    let at=gates[i], m=0, off=0, ctr=0;
    for(;ctr<10000&&d(at,to)>0.1;ctr++){
     const g=guide(at), len=d(at,g);
     if(len<0.00001)break;
     const step=Math.min(len,0.25);
     at=lerp(at,g,step/len);
     m+=step;
     if(!probe(layout,at))off+=step;
    }
    return [rounds(m),rounds(off),rounds(d(at,to))];
   });
   console.log('graph guide trace',legs,'total',rounds(legs.reduce((s,[x])=>s+x,0)));
  let along=0;
  let projection=c.checkpoints.map(g=>({r:Infinity,s:0}));
  for(let i=1;i<road.points.length;i++){
   const a=road.points[i-1],b=road.points[i],len=d(a,b);
   for(const [j,g] of c.checkpoints.entries()){
    const t=Math.max(0,Math.min(1,((b.x-a.x)*(g.x-a.x)+(b.z-a.z)*(g.z-a.z))/(len*len)));
    const r=d(g,lerp(a,b,t));
    if(r<projection[j].r)projection[j]={r,s:along+t*len};
   }
   along+=len;
  }
  console.log('projection',projection.map(({r,s})=>[rounds(r),rounds(s)]));
  const off=gates.slice(1).map((b,i)=>chord(layout,gates[i],b));
  console.log(e.number,e.title,'base length',rounds(c.length),'chord',rounds(sum(gates)),'off per chord',off,'target',targets(e).map(rounds),'medal',[c.bronzeTime,c.silverTime,c.goldTime].map(rounds));
  for (const [i,g] of c.checkpoints.entries()) {
   let asphalt=0,total=0;
   let offNear=[];
   const margin=Math.max(...layout.roads.map(r=>r.width/2-distanceToRoadPath(r,g.x,g.z)));
   for(let x=-8;x<=8;x++) for(let z=-8;z<=8;z++) if(Math.hypot(x,z)<8.5) {
    total++; if(probe(layout,{x:g.x+x,z:g.z+z})) asphalt++;
    else if(Math.hypot(x,z)>6 && Math.hypot(x,z)<8) offNear.push([x,z]);
   }
   console.log('  gate',i+1,c.checkpointNames[i],g,'road margin',rounds(margin),'samples on',asphalt+'/'+total,'example off',offNear[0]);
  }
 }
}
`,resolveDir:root,loader:'ts'},bundle:true,write:false,platform:'node',format:'esm'});
await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
