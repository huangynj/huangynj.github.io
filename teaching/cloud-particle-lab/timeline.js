/* Selected-particle observations only. Historical inspection never changes the model. */
(function(){
 'use strict';
 const NS='http://www.w3.org/2000/svg';
 const colors={collision:'#ffe08a',freezing:'#7be8ff',melting:'#ffab74'};
 const phaseColors=['#72d8ff','#458bff','#fff2bd','#fc9d69','#ffbf00','#f4f8ff'];
 const names=['Droplet','Rain','Ice','Graupel','Aerosol','Snow'];
 function svg(tag,attrs={},text){const e=document.createElementNS(NS,tag);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;return e;}
 class ParticleTimeline{
  constructor(root){
   this.root=root;this.chart=root.querySelector('svg');this.scrub=root.querySelector('input');this.cursor=null;this.cursorSample=null;this.tracker=null;this.axis=null;
   this.scrub.oninput=()=>{this.cursorSample=this.tracker?.samples[+this.scrub.value]||null;this.cursor=this.cursorSample?.time??null;this.render(this.tracker);};
   root.querySelector('#timeline-live').onclick=()=>{this.cursor=null;this.cursorSample=null;if(this.tracker)this.render(this.tracker);};
   this.chart.addEventListener('click',e=>{
    if(!this.tracker?.samples.length||!this.axis)return;
    const rect=this.chart.getBoundingClientRect(),x=(e.clientX-rect.left)*this.axis.width/rect.width;
    this.cursorSample=null;this.cursor=this.axis.start+Math.max(0,Math.min(1,(x-this.axis.x0)/(this.axis.x1-this.axis.x0)))*(this.axis.end-this.axis.start);
    this.render(this.tracker);
   });
  }
  reset(){this.signature=null;this.eventButtonsKey=null;this.cursor=null;this.cursorSample=null;this.chart.replaceChildren();this.scrub.disabled=true;this.scrub.max=0;this.scrub.value=0;this.root.querySelector('#timeline-events').replaceChildren();this.root.querySelector('#timeline-readout').textContent='';this.root.querySelector('#timeline-summary').textContent='Select a particle to record its size, altitude, temperature, and phase.';this.tracker=null;}
  get currentSample(){
   const data=this.tracker?.samples;if(this.cursor===null||!data?.length)return null;
   if(this.cursorSample&&data.includes(this.cursorSample))return this.cursorSample;
   return data.reduce((best,s)=>Math.abs(s.time-this.cursor)<=Math.abs(best.time-this.cursor)?s:best,data[0]);
  }
  chooseEvent(e,tracker){this.cursor=e.time;this.cursorSample=tracker.samples.findLast(s=>s.time===e.time&&s.radius===e.radius&&s.phase===e.phase)||null;this.render(tracker);}
  render(tracker){
   this.tracker=tracker;const data=tracker.samples;
   if(!tracker.selected||!data.length){this.reset();return;}
   const width=Math.max(320,Math.min(1100,this.root.clientWidth-32)),x0=80,x1=width-18,start=data[0].time,end=Math.max(start+1,data.at(-1).time);
   const signature=[tracker.selected.id,data.length,start,end,this.cursor,this.cursorSample?data.indexOf(this.cursorSample):-1,width,tracker.timelineEvents.length].join('|');
   if(this.signature===signature)return;this.signature=signature;
   this.axis={width,x0,x1,start,end};const x=t=>x0+(t-start)/(end-start)*(x1-x0);
   this.chart.setAttribute('viewBox',`0 0 ${width} 395`);this.chart.style.height='395px';
   this.scrub.disabled=false;this.scrub.max=data.length-1;
   const current=this.currentSample||data.at(-1),index=data.indexOf(current);this.scrub.value=index;
   const content=[];
   for(let i=0;i<=4;i++){
    const t=start+(end-start)*i/4,px=x(t);content.push(svg('line',{x1:px,y1:18,x2:px,y2:345,stroke:'#345064','stroke-width':1}));
    content.push(svg('text',{x:px,y:367,fill:'#aec6d7','font-size':10,'text-anchor':i===4?'end':i===0?'start':'middle'},t.toFixed(1)));
   }
   content.push(svg('text',{x:x0,y:387,fill:'#aec6d7','font-size':11},'Model time (s)'));
   for(const [key,title,top,color]of [['radius','Radius (µm)',42,'#8ef0b0'],['altitude','Altitude (km)',125,'#8dccff'],['temperature','Air temperature (°C)',220,'#ffbe8c']]){
    let min=Math.min(...data.map(s=>s[key])),max=Math.max(...data.map(s=>s[key]));
    const pad=Math.max((max-min)*.12,key==='radius'?1:key==='altitude'?.01:.2);min-=pad;max+=pad;
    const y=v=>top+58-(v-min)/(max-min)*58;
    content.push(svg('text',{x:x0,y:top-10,fill:color,'font-size':12},title));
    for(const [value,py]of [[max,top],[min,top+58]])content.push(svg('text',{x:x0-7,y:py+4,fill:'#9eb6c8','font-size':10,'text-anchor':'end'},value.toFixed(key==='altitude'?2:1)));
    content.push(svg('line',{x1:x0,y1:top+58,x2:x1,y2:top+58,stroke:'#476171'}));
    content.push(svg('polyline',{points:data.map(s=>`${x(s.time)},${y(s[key])}`).join(' '),fill:'none',stroke:color,'stroke-width':2}));
    content.push(svg('circle',{cx:x(current.time),cy:y(current[key]),r:3.5,fill:color,stroke:'#102231'}));
   }
   content.push(svg('text',{x:x0,y:310,fill:'#c7dce9','font-size':12},'Phase / particle category'));
   for(let i=0;i<data.length;i++){
    const s=data[i],next=data[i+1]?.time??end,supercooled=s.phase<2&&s.temperature<0,w=Math.max(.5,x(next)-x(s.time));
    content.push(svg('rect',{x:x(s.time),y:319,width:w,height:23,fill:supercooled?'#d4a0ff':phaseColors[s.phase]}));

   }
   // Labels for contiguous phase runs remain legible even with frequent observations.
   let run=0;
   for(let i=1;i<=data.length;i++){
    const a=data[run],next=data[i];
    if(!next||next.phase!==a.phase||(next.temperature<0)!==(a.temperature<0)){
     const left=x(a.time),right=x(next?.time??end),label=(a.phase<2&&a.temperature<0?'SC ':'')+names[a.phase];
     if(right-left>label.length*6+10)content.push(svg('text',{x:left+5,y:335,fill:'#102231','font-size':10},label));run=i;
    }
   }
   const events=tracker.timelineEvents.filter(e=>e.time>=start&&e.time<=end);
   for(const e of events){
    const px=x(e.time),color=colors[e.kind];
    content.push(svg('line',{x1:px,y1:18,x2:px,y2:342,stroke:color,'stroke-width':1,'stroke-dasharray':'3 5',opacity:.65}));
    const marker=svg('path',{d:`M${px} 8 l5 5 -5 5 -5 -5Z`,fill:color,tabindex:0,role:'button','aria-label':e.text+' at '+e.time.toFixed(1)+' seconds'});
    marker.append(svg('title',{},e.time.toFixed(1)+' s · '+e.text));
    const choose=()=>{this.chooseEvent(e,tracker);};marker.onclick=ev=>{ev.stopPropagation();choose();};marker.onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();choose();}};content.push(marker);
   }
   content.push(svg('line',{x1:x(current.time),x2:x(current.time),y1:18,y2:345,stroke:'#e2fff0','stroke-width':1.5}));
   this.chart.replaceChildren(...content);
   const phase=(current.phase<2&&current.temperature<0?'Supercooled ':'')+names[current.phase];
   this.root.querySelector('#timeline-readout').textContent=(this.cursor===null?'Live':'History cursor')+' · '+current.time.toFixed(1)+' s · #'+current.id+' · r '+current.radius.toFixed(1)+' µm · '+current.altitude.toFixed(3)+' km · '+current.temperature.toFixed(1)+' °C · '+phase;
   this.root.querySelector('#timeline-summary').textContent='Tracking #'+tracker.selected.id+' · '+data.length+' observations since '+start.toFixed(1)+' s. Colored event markers also appear on the 3D trajectory.';
   const eventsKey=events.slice(-30).map(e=>e.time+e.text+e.radius+e.particleIds.join(',')).join('|');
   if(this.eventButtonsKey!==eventsKey){this.eventButtonsKey=eventsKey;this.root.querySelector('#timeline-events').replaceChildren(...events.slice(-30).map(e=>{const b=document.createElement('button');b.type='button';b.style.borderColor=colors[e.kind];b.textContent=e.time.toFixed(1)+' s · '+e.text;b.onclick=()=>{this.chooseEvent(e,tracker);};return b;}));}
  }
 }
 window.ParticleTimeline=ParticleTimeline;
})();
