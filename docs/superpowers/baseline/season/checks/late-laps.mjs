const root=process.cwd();
const {chromium}=await import(root+'/node_modules/playwright/index.mjs');
const browser=await chromium.launch();
const page=await browser.newPage();
await page.route('**/handling-probe',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Lap measurements</title>'}));
await page.goto('http://127.0.0.1:4186/handling-probe');
try{
console.log(JSON.stringify(await page.evaluate(async () => {
    const [{ Car }, { STARTER_CAR, DT, tunedSpec, ROAD_W }, { World }, { careerTimeAttackCourse }, { trafficLanePosition }, { EVENTS, targets }] = await Promise.all([
      import("/src/game/car.ts"), import("/src/game/config.ts"), import("/src/game/world.ts"), import("/src/game/career-routes.ts"), import("/src/game/traffic.ts"), import("/src/game/career.ts"),
    ]);
    const PI = Math.PI;
    const clamp = (x,l,r)=>Math.max(l, Math.min(r,x));
    const ang = (a,b)=>Math.atan2(b.x-a.x,b.z-a.z);
    const delta = (a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
    const d = (a,b)=>Math.hypot(b.x-a.x,b.z-a.z);
    const lerp=(a,b,t)=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t});
    function makeLine(path,radius,ext) {
      const smoothed=[path[0]];
      for(let i=1;i<path.length-1;i++){
        const a=path[i-1],b=path[i],c=path[i+1];
        const from=lerp(b,a,Math.min(d(a,b)/3,radius)/d(a,b));
        const to=lerp(b,c,Math.min(d(b,c)/3,radius)/d(b,c));
        for(let j=0;j<=16;j++){const v=j/16;smoothed.push(lerp(lerp(from,b,v),lerp(b,to,v),v));}
      }
      smoothed.push(path.at(-1),ext);
      const pts=[path[0]];
      for(let i=1;i<smoothed.length;i++){
        const a=smoothed[i-1],b=smoothed[i],n=Math.ceil(d(a,b)/.35);
        for(let j=1;j<=n;j++)pts.push(lerp(a,b,j/n));
      }
      let m=0;
      const des=pts.map((p,i)=>{
        if(i)m+=d(pts[i-1],p);
        const a=pts[Math.max(0,i-5)],c=pts[Math.min(pts.length-1,i+5)];
        const turnAngle=Math.abs(delta(ang(a,p),ang(p,c)));
        return {...p,s:m,k:i<4||i>pts.length-5?0:turnAngle/(Math.max(.5,(d(a,p)+d(p,c))/2))};
      });
      return des;
    }
    function run(world, cfg, level) {
      const map=world.mapId;
      const course=careerTimeAttackCourse(map);
      const route=world.layout.trafficRoutes.find(x=>x.id===course.routeId).points;
      const spawn=trafficLanePosition(course.start,{x:Math.sin(course.heading),z:Math.cos(course.heading)},ROAD_W/4);
      const end=route.at(-1),prev=route.at(-2);
      const extension=lerp(prev,end,1+12/d(prev,end));
      const line=makeLine(route,cfg.rounding,extension);
      const up={engine:level,suspension:level,turbo:level,tires:level};
      const car = new Car(tunedSpec(STARTER_CAR,up));
      car.setUpgrades(up);
      car.resetPose(spawn.x,spawn.z,course.heading);
      const speeds=line.map(p=>Math.min(cfg.cap,Math.sqrt(cfg.lateral/Math.max(.001,p.k))));
      for(let j=line.length-2;j>=0;j--) speeds[j]=Math.min(speeds[j],Math.sqrt(speeds[j+1]**2+2*cfg.decel*(line[j+1].s-line[j].s)));
      let idx=0,gate=0,off=0,impacts=0,dist=0,speedMax=0,trackError=0,puddles=0,jumps=0;
      const splits=[];
      let last={x:car.pos.x,z:car.pos.z}, t=0,lastPosition;
      for(let tick=0;tick<Math.ceil(course.timeLimit/DT);tick++){
        t=(tick+1)*DT;
        let next=idx;
        for(let j=Math.max(0,idx-5);j<Math.min(line.length,idx+36);j++){
          if(d(line[j],car.pos)<d(line[next],car.pos))next=j;
        }
        idx=next;
        trackError=Math.max(trackError,d(car.pos,line[idx]));
        const currentSpeed=car.vel.length();
        const look=cfg.lookBase+currentSpeed*cfg.lookFactor;
        let aimIdx=idx;
        while(aimIdx<line.length-1&&line[aimIdx].s-line[idx].s<look)aimIdx++;
        const aim=line[aimIdx];
        const desired=ang(car.pos,aim);
        const motion=currentSpeed>2?ang({x:0,z:0},{x:car.vel.x,z:car.vel.z}):car.heading;
        const slip=delta(motion,car.heading);
        const steer=clamp(-cfg.steer*(delta(desired,car.heading)-cfg.slip*slip),-1,1);
        const target=Math.max(4,speeds[idx])*cfg.speedFactor;
        const error=target-currentSpeed;
        const throttle=clamp(.15+error*.32,0,1);
        const brake=clamp(-error*.35,0,1);
        const result=car.step(DT,{steer,throttle,brake,reverse:0,handbrake:false,nitro:false},world);
        if(result.offRoad)off++;
        if(result.inPuddle)puddles++;
        if(result.airborne)jumps++;
        if(result.impact>0)impacts++;
        dist+=d(last,car.pos);last={x:car.pos.x,z:car.pos.z};
        speedMax=Math.max(speedMax,currentSpeed);
        const checkpoint=course.checkpoints[gate];
        if(t<course.timeLimit&&d(checkpoint,car.pos)<8.5){splits.push(t);gate++;}
        if(gate===course.checkpoints.length)break;
      }
      const stars=gate===5?targets(EVENTS.find(e=>e.map===map&&e.mode==='time-attack')).filter(limit=>t<=limit).length:0;
      car.dispose();
      return {map,level,gate,stars,limit:course.timeLimit,time:t,slack:course.timeLimit-t,splits,dist,speedMax,off,impacts,trackError,puddles,jumps,last,idx};
    }
    const rows=[];
    for(const map of ['kazan','sochi']){
      const world= new World(map);
      try {
        for(const speedFactor of [.72,.88,1]){
          const cfg={speedFactor,cap:75,rounding:12,decel:12,lateral:8,lookBase:3,lookFactor:.11,steer:3.7,slip:.75};
          rows.push({cfg, stock:run(world,cfg,0), full:run(world,cfg,3)});
        }
      } finally {world.dispose();}
    }
    return rows;
}),null,2));
}finally{await browser.close();}
