const root=process.cwd();
const {build}=await import(root+'/node_modules/esbuild/lib/main.js');
const {outputFiles}=await build({stdin:{contents:`
import {cityLayoutFor,isOnLayoutRoad} from './src/game/map-layouts';
import {sampleDeliveryDestination} from './src/game/delivery-routing';
import {weeklyRoutes} from './src/game/retention';
import {MAP_IDS} from './src/game/types';
import {scaleMoney} from './src/game/economy';
const fmt=(x)=>Number(x.toFixed(2));
const stat=(xs)=>{const a=[...xs].sort((a,b)=>a-b);return [fmt(a[0]),fmt((a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2),fmt(a.at(-1))]};
function report(kind,map,sets,min,max) {
 const all=sets.flat();
 const risk=r=>r.distance/r.timeLimit;
 const worst=all.reduce((a,b)=>risk(a)>risk(b)?a:b);
 const longest=all.reduce((a,b)=>a.distance>b.distance?a:b);
 console.log(kind,map,'n',all.length,'short set',sets.filter(a=>a.length<3).length,'off Road',all.filter(a=>!isOnLayoutRoad(cityLayoutFor(map),a.dest.x,a.dest.z)).length);
 console.log('  distance',stat(all.map(a=>a.distance)),'time',stat(all.map(a=>a.timeLimit)),'dist / timer',stat(all.map(risk)),'outside',all.filter(a=>a.distance<min||a.distance>max).length, 'worst/longest',JSON.stringify(worst),JSON.stringify(longest));
}
for(const map of MAP_IDS) {
 const free=Array.from({length:10000},(_,i)=>{
  let state=i+19860812;
  const rng=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const used=new Set();
  return Array.from({length:3},()=> {
   const route=sampleDeliveryDestination(cityLayoutFor(map),rng,used,90,300);
   if(!route)return [];
   const fragility=.8+rng(), reward=scaleMoney(180+route.distance*1.1+fragility*120+rng()*80);
   const timeLimit=Math.round(route.distance/15+26+rng()*12);
   rng();
   return [{...route,timeLimit,reward,seed:i+19860812}];
  }).flat();
 });
 const weekly=Array.from({length:104},(_,i)=>weeklyRoutes(new Date(Date.UTC(2025,0,6+7*i)),map));
 report('free',map,free,90,300);
 report('weekly',map,weekly,60,Infinity);
 console.log('  this week',weeklyRoutes(new Date('2026-12-09'),map).map(p=>[fmt(p.distance),p.timeLimit]));
}
`,resolveDir:root,loader:'ts'},bundle:true,write:false,platform:'node',format:'esm'});
await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
