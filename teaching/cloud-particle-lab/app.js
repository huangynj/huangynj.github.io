const canvas=document.querySelector('#view'),model=new CloudModel();
window.cloudModel=model;
let renderer;
try { renderer=new CloudRenderer(canvas,document.querySelector('#world-labels'));window.cloudRenderer=renderer;document.querySelector('#renderer-status').textContent='WebGL 2 · volumetric cloud'; }
catch(error){document.querySelector('#renderer-status').textContent=error.message;document.querySelector('#graphics-error').hidden=false;document.querySelector('#graphics-error').textContent=error.message;console.error(error);}
let yaw=.55,pitch=.10,zoom=1,paused=false,last=0,acc=0,drag=null;
const phaseNames=['Cloud droplet','Rain drop','Primary ice','Graupel / rimed ice','Aerosol','Snow aggregate'];
const tracker={
 selected:null,path:[],log:[],samples:[],timelineEvents:[],selectTime:0,seen:new Set(),lastSample:-Infinity,lastStatus:null,
 get following(){return Boolean(this.selected&&this.selected.status==='active'&&document.querySelector('#followParticle').checked);},
 clear(){this.selected=null;this.path=[];this.log=[];this.samples=[];this.timelineEvents=[];this.selectTime=model.time;this.seen.clear();this.lastSample=-Infinity;this.lastStatus=null;if(window.particleTimeline)window.particleTimeline.reset();updateInspector();},
 select(p){if(!p)return;this.clear();this.selectTime=model.time;this.selected=p;this.path=p.trail.map(v=>v.slice());this.lastSample=-Infinity;this.update();updateInspector();document.querySelector('aside').scrollTop=0;},
 addSample(s){
  if(!Number.isFinite(s.radius)||s.time<this.selectTime)return;
  const last=this.samples.at(-1);if(last&&s.time<last.time)return;
  if(last&&s.time===last.time&&s.radius===last.radius&&s.phase===last.phase&&s.id===last.id)return;
  this.samples.push(s);if(this.samples.length>2048)this.samples.shift();
 },
 update(){
  if(!this.selected)return;
  let p=this.selected;
  const absorb=(q,fromTime=this.selectTime)=>{for(const e of q.history||[])if(!this.seen.has(e)){
    this.log.push(e);this.seen.add(e);
    const kind=/coalescence|riming|aggregation/i.test(e.text)?'collision':/freezing|ice nucleation|deposition nucleation/i.test(e.text)?'freezing':/melting/i.test(e.text)?'melting':null;
    if(kind&&e.time>=fromTime&&Number.isFinite(e.x)){
      this.timelineEvents.push({...e,kind,position:[e.x,e.y,e.z]});
      if(Number.isFinite(e.temperature)&&Number.isFinite(e.radius))this.addSample({time:e.time,radius:e.radius,altitude:e.y/1000,temperature:e.temperature,phase:e.phase,id:e.particleIds[0],position:[e.x,e.y,e.z]});
    }
   }};
  absorb(p);
  while(p.status==='merged'&&p.successor){p=p.successor;absorb(p,model.time);}
  const handoff=p!==this.selected;this.selected=p;
  const latest=this.samples.at(-1),temperature=model.temperature(p.y,config());
  if(!latest||handoff||(p.status==='active'&&(model.time-latest.time>=1||p.phase!==latest.phase||(temperature<0)!==(latest.temperature<0)))||this.lastStatus!==p.status)this.addSample({time:model.time,radius:p.r,altitude:p.y/1000,temperature,phase:p.phase,id:p.id,position:[p.x,p.y,p.z]});
  if(handoff||(p.status==='active'&&model.time-this.lastSample>=1)||!this.path.length||this.lastStatus!==p.status){
   this.path.push([p.x,p.y,p.z]);this.lastSample=model.time;if(this.path.length>2048)this.path.shift();
  }
  this.lastStatus=p.status;
  this.timelineEvents=this.timelineEvents.filter(e=>e.time>=this.samples[0].time).slice(-100);
  this.log.sort((a,b)=>a.time-b.time);if(this.log.length>100)this.log.splice(0,this.log.length-100);
 }
};
window.particleTracker=tracker;
function updateInspector(){
 const p=tracker.selected,details=document.querySelector('#particle-details'),history=document.querySelector('#particle-history'),chip=document.querySelector('#selection-chip');
 document.querySelector('#clearParticle').disabled=!p;
 if(!p){document.querySelector('#particle-status').textContent='Click or tap a particle in the cloud to inspect it.';details.replaceChildren();history.replaceChildren();chip.hidden=true;return;}
 const c=config(),t=model.temperature(p.y,c),v=model.velocity(p,c).y-model.terminalSpeed(p);
 const phase=p.phase<2&&t<0?'Supercooled '+phaseNames[p.phase].toLowerCase():phaseNames[p.phase];
 const status=p.status==='ground'?'Reached ground — following stopped':p.status==='outflow'?'Left domain — following stopped':tracker.following?'Following trajectory':'Selected · overview camera';
 document.querySelector('#particle-status').textContent='Particle #'+p.id+' · '+status;
 const values=[['Radius',p.r.toFixed(1)+' µm'],['Diameter',(2*p.r/1000).toFixed(3)+' mm'],['Phase',phase],['Air temperature',t.toFixed(1)+' °C'],['Altitude',(Math.max(0,p.y)/1000).toFixed(3)+' km'],['Vertical motion',(v>=0?'+':'')+v.toFixed(2)+' m/s'],['Model time',model.time.toFixed(1)+' s']];
 details.replaceChildren(...values.flatMap(([label,value])=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;return[dt,dd];}));
 history.replaceChildren(...tracker.log.slice(-12).reverse().map(e=>{const li=document.createElement('li');li.textContent=e.time.toFixed(1)+' s · '+e.text+(e.particleIds?.length>1?' ['+e.particleIds.map(id=>'#'+id).join(', ')+']':'');return li;}));
 chip.hidden=false;chip.textContent='#'+p.id+' · '+phase+' · r '+p.r.toFixed(1)+' µm · '+t.toFixed(1)+' °C'+(p.status==='active'?'':' · '+status);
}
document.querySelector('#clearParticle').onclick=()=>tracker.clear();
document.querySelector('#followParticle').onchange=updateInspector;
const timeline=new ParticleTimeline(document.querySelector('#particle-timeline'));
window.particleTimeline=timeline;
const ids=['updraft','moisture','temperature','speed'],units=[' m/s',' %',' °C','×'];
function config(){return Object.fromEntries([...ids.map(id=>[id,+document.getElementById(id).value]),['collisions',document.querySelector('#collisions').checked],['downdraft',+document.querySelector('#downdraft').value]]);}
function labels(){ids.forEach((id,i)=>document.getElementById(id+'Value').textContent=document.getElementById(id).value+units[i]);}
ids.forEach(id=>document.getElementById(id).oninput=labels);labels();
function pause(){paused=!paused;document.querySelector('#pause').textContent=paused?'Resume':'Pause';}
function resetModel(){tracker.clear();model.reset();if(document.querySelector('#mature').checked)model.seedPrecipitation(config());acc=0;}
document.querySelector('#downdraft').oninput=e=>document.querySelector('#downdraftValue').textContent=e.target.value+' m/s';
document.querySelector('#mature').onchange=resetModel;
document.querySelector('#particleSize').oninput=e=>document.querySelector('#particleSizeValue').textContent=Number(e.target.value).toFixed(1)+'×';
resetModel();
document.querySelector('#pause').onclick=pause;document.querySelector('#reset').onclick=()=>{resetModel();};document.querySelector('#camera').onclick=()=>{yaw=.55;pitch=.10;zoom=1;document.querySelector('#followParticle').checked=false;updateInspector();};
document.querySelector('#preset').onchange=e=>{const v={mixed:[8,.4,15],warm:[5,.6,30],strong:[18,.7,2]}[e.target.value];ids.slice(0,3).forEach((id,i)=>document.getElementById(id).value=v[i]);labels();resetModel();};
canvas.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(!drag)return;if(Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>5)drag.moved=true;if(drag.moved){yaw+=(e.clientX-drag.x)*.006;pitch=Math.max(-.65,Math.min(.65,pitch+(e.clientY-drag.y)*.004));}drag.x=e.clientX;drag.y=e.clientY;};
canvas.onpointerup=e=>{if(drag&&!drag.moved&&renderer){const p=renderer.pick(e.clientX,e.clientY,model,+document.querySelector('#particleSize').value);if(p)tracker.select(p);}drag=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);};
canvas.onpointercancel=()=>drag=null;
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(.6,Math.min(1.8,zoom-e.deltaY*.001));},{passive:false});canvas.onkeydown=e=>{if([' ','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))e.preventDefault();if(e.key===' ')pause();if(e.key==='ArrowLeft')yaw-=.1;if(e.key==='ArrowRight')yaw+=.1;if(e.key==='ArrowUp')pitch=Math.min(.65,pitch+.1);if(e.key==='ArrowDown')pitch=Math.max(-.65,pitch-.1);};
document.querySelector('#seed').onclick=()=>model.demonstrate(document.querySelector('#lesson').value,config());

let lastStats=0;
function render(t){
 tracker.update();
 if(renderer)renderer.render(model,config(),{yaw,pitch,zoom,selected:tracker.selected,trajectory:tracker.path,timelineEvents:tracker.timelineEvents,historyCursor:timeline.currentSample,followTarget:tracker.following?[tracker.selected.x/1000,tracker.selected.y/1000,tracker.selected.z/1000]:null,particleScale:+document.querySelector('#particleSize').value,particleFocus:document.querySelector('#particleFocus').checked,opacity:+document.querySelector('#envelope').value/100,cutaway:document.querySelector('#cutaway').checked,trails:document.querySelector('#trails').checked});
 if(t-lastStats<180)return;lastStats=t;updateInspector();timeline.render(tracker);
 const counts=[0,0,0,0,0,0];model.particles.forEach(p=>counts[p.phase]++);
 document.querySelector('#stats').innerHTML=[[Math.floor(model.time)+' s','Model time'],[counts[0],'Droplets'],[counts[1],'Rain drops'],[counts[2]+counts[3]+counts[5],'Frozen particles'],[counts[4],'Aerosols'],[counts[5],'Snow aggregates'],[counts[3],'Graupel'],[model.collected,'Collection events'],[model.exited,'Ground arrivals']].map(([n,s])=>`<div class="stat"><b>${n}</b><span>${s}</span></div>`).join('');
 document.querySelector('#events').textContent=[...model.events.filter(e=>/riming|aggregation|coalescence|Melting/i.test(e.text)).slice(-2),...model.events.slice(-1)].map(e=>e.text).join(' · ')||'Watch the particles, or seed a process example.';
}
function frame(t){
 const dt=last?Math.min(.1,(t-last)/1000):0;last=t;
 if(!paused){acc+=dt*config().speed;while(acc>=.25){model.step(.25,config());tracker.update();acc-=.25;}}
 try{render(t);}catch(error){document.querySelector('#renderer-status').textContent='Graphics error: '+error.message;console.error(error);return;}
 requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
