/* Standalone WebGL2 renderer. World coordinates use km; model coordinates use m.
 * Cloud density is original procedural artwork, independent of model water budgets.
 */
(function () {
  'use strict';
  const V = {
    sub:(a,b)=>a.map((v,i)=>v-b[i]), dot:(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),
    cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
    unit:a=>{const n=Math.hypot(...a);return a.map(v=>v/n);}
  };
  const meshVS=`#version 300 es
  precision highp float;
  layout(location=0) in vec3 position; layout(location=1) in vec3 normal;
  layout(location=2) in vec3 color; layout(location=3) in float emphasis;
  uniform mat4 vp; out vec3 n; out vec3 c; out vec3 world; out float focusMask;
  void main(){world=position;n=normal;c=color;focusMask=emphasis;gl_Position=vp*vec4(position,1.);}`;
  const meshFS=`#version 300 es
  precision highp float;
  in vec3 n; in vec3 c; in vec3 world; in float focusMask; uniform vec3 eye; out vec4 frag;
  void main(){vec3 N=normalize(n),L=normalize(vec3(-.6,1.,.5)),E=normalize(eye-world);
  if(dot(N,E)<0.)N=-N;
  float diffuse=max(0.,dot(N,L));float spec=pow(max(0.,dot(N,normalize(L+E))),32.);
  frag=vec4(c*(.60+.40*diffuse)+vec3(.25)*spec,focusMask);}`;
  const quadVS=`#version 300 es
  precision highp float; out vec2 uv;
  void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0,1);}`;
  const volumeFS=`#version 300 es
  precision highp float; precision highp sampler3D;
  in vec2 uv; out vec4 frag;
  uniform sampler3D volume; uniform sampler2D sceneColor; uniform sampler2D sceneDepth;
  uniform vec3 eye; uniform vec3 forward; uniform vec3 right; uniform vec3 up;
  uniform float particleFocus; uniform float aspect; uniform float tanHalf; uniform float opacity; uniform float cutaway;
  const vec3 lo=vec3(-6.,.8,-3.5), hi=vec3(7.,12.7,3.5);
  float density(vec3 p){
    if(any(lessThan(p,lo))||any(greaterThan(p,hi)))return 0.;
    float d=texture(volume,(p-lo)/(hi-lo)).r;
    // A camera-facing half-volume is thinned to reveal the particle pathways.
    float front=dot(p-vec3(0,6.,0),normalize(vec3(eye.x,0,eye.z)));
    float window=1.-smoothstep(1.5,2.4,length(p.xz));
    return d*mix(1.,1.-.96*window*smoothstep(-.4,.6,front),cutaway);
  }
  void main(){
    vec3 ray=normalize(forward+(uv.x*2.-1.)*right*aspect*tanHalf+(uv.y*2.-1.)*up*tanHalf);
    vec3 bg=mix(vec3(.35,.52,.65),vec3(.055,.14,.24),clamp(ray.y*.75+.45,0.,1.));
    bg+=vec3(.08,.055,.02)*pow(max(0.,dot(ray,normalize(vec3(-.6,.8,.5)))),16.);
    float depth=texture(sceneDepth,uv).r;
    float linearDepth=2.*.1*80./(80.+.1-(2.*depth-1.)*(80.-.1));
    float stop=depth<.99999?linearDepth/max(.01,dot(ray,forward)):80.;
    vec4 surface=texture(sceneColor,uv);
    if(depth<.99999)bg=surface.rgb;
    vec3 inv=1./ray;vec3 a=(lo-eye)*inv,b=(hi-eye)*inv;
    vec3 mn=min(a,b),mx=max(a,b);float enter=max(max(mn.x,mn.y),mn.z),leave=min(min(mx.x,mx.y),mx.z);
    float start=max(0.,enter),end=min(leave,stop);
    vec3 sum=vec3(0);float trans=1.;
    if(end>start&&opacity>0.){
      float stepSize=(end-start)/88.;
      float jitter=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
      vec3 light=normalize(vec3(-.6,1.,.5));
      for(int i=0;i<88;i++){
        vec3 p=eye+ray*(start+(float(i)+jitter)*stepSize);float d=density(p);
        if(d>.008){
          float shadow=density(p+light*.35)*.35+density(p+light*.9)*.55+density(p+light*1.7)*.8;
          float sun=exp(-shadow*2.9);
          vec3 lit=mix(vec3(.27,.37,.48),vec3(1.,.98,.91),sun);
          lit+=.09*clamp((p.y-1.)/11.,0.,1.);
          float alpha=1.-exp(-d*opacity*stepSize*3.3);
          sum+=trans*alpha*lit;trans*=1.-alpha;
          if(trans<.012)break;
        }
      }
    }
    // Teaching visibility: retain geometry depth, but reduce cloud attenuation on
    // particle pixels only. Ground and airflow keep their normal cloud occlusion.
    if(particleFocus>.5&&surface.a>.5&&depth<.99999){
      float visible=max(trans,.82);sum*=(1.-visible)/max(.001,1.-trans);trans=visible;
    }
    frag=vec4(sum+trans*bg,1.);
  }`;

  function noise(x,y,z) {
    const hash=(a,b,c)=>{const v=Math.sin(a*127.1+b*311.7+c*74.7)*43758.5453;return v-Math.floor(v);};
    const X=Math.floor(x),Y=Math.floor(y),Z=Math.floor(z);
    const smooth=t=>t*t*(3-2*t);const a=smooth(x-X),b=smooth(y-Y),c=smooth(z-Z);
    const mix=(p,q,t)=>p+(q-p)*t;
    return mix(mix(mix(hash(X,Y,Z),hash(X+1,Y,Z),a),mix(hash(X,Y+1,Z),hash(X+1,Y+1,Z),a),b),mix(mix(hash(X,Y,Z+1),hash(X+1,Y,Z+1),a),mix(hash(X,Y+1,Z+1),hash(X+1,Y+1,Z+1),a),b),c);
  }
  function densityData() {
    const nx=96,ny=128,nz=64,data=new Uint8Array(nx*ny*nz);
    const lobes=[];
    // Union of irregular cloud turrets, broad base, spreading anvil and overshoot.
    for(let k=0;k<8;k++){
      const y=2+k*1.16,rx=1.65+.4*Math.sin(k*.8);
      lobes.push([.22*Math.sin(k),y,0,rx,1.65,1.6]);
      for(const side of [-1,1])lobes.push([side*(rx-.2),y+.3*side,.35*Math.cos(k),.95,1.1,1.1]);
    }
    for(let x=-3.2;x<5.7;x+=1.05)lobes.push([x,10.5+.23*Math.sin(x),.15,1.5,.82,2.2]);
    lobes.push([-.4,11.5,0,1.6,1.,1.5]);
    for(let x=-2;x<2.8;x+=1.1)lobes.push([x,1.6,0,1.5,.65,1.8]);
    for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      const px=-6+13*x/(nx-1),py=.8+11.9*y/(ny-1),pz=-3.5+7*z/(nz-1);
      let shape=-Infinity;
      for(const l of lobes){const q=((px-l[0])/l[3])**2+((py-l[1])/l[4])**2+((pz-l[2])/l[5])**2;shape=Math.max(shape,1-q);}
      if(shape>-.35){
        const n=noise(px*1.8,py*1.8,pz*1.8)*.55+noise(px*4,py*4,pz*4)*.28+noise(px*9,py*9,pz*9)*.17;
        const d=Math.max(0,Math.min(1,(shape+(n-.57)*1.05)*2.1));
        data[x+nx*(y+ny*z)]=Math.round(d*255);
      }
    }
    return {data,nx,ny,nz};
  }
  // CPU triangle assembly batches all particle geometry into a single draw.
  class Geometry {
    constructor(){this.data=[];this.emphasis=0;}
    tri(a,b,c,color){const n=V.unit(V.cross(V.sub(b,a),V.sub(c,a)));for(const p of [a,b,c])this.data.push(...p,...n,...color,this.emphasis);}
    sphere(p,r,color,rough=0,flatten=1){
      const point=(i,j)=>{
        const t=i*Math.PI/6,f=j*2*Math.PI/10;
        const bump=1+rough*Math.sin(j*7+i*13);
        return [p[0]+r*bump*Math.sin(t)*Math.cos(f),p[1]+r*bump*Math.cos(t)*flatten,p[2]+r*bump*Math.sin(t)*Math.sin(f)];
      };
      for(let i=0;i<6;i++)for(let j=0;j<10;j++){
        if(i>0)this.tri(point(i,j),point(i+1,j),point(i,j+1),color);
        if(i<5)this.tri(point(i,j+1),point(i+1,j),point(i+1,j+1),color);
      }
    }
    rod(a,b,r,color){
      const dir=V.unit(V.sub(b,a)),u=V.unit(V.cross(dir,Math.abs(dir[1])<.9?[0,1,0]:[1,0,0])),v=V.cross(dir,u);
      const p=(o,i)=>o.map((x,k)=>x+r*(u[k]*Math.cos(i*Math.PI/2)+v[k]*Math.sin(i*Math.PI/2)));
      for(let i=0;i<4;i++){this.tri(p(a,i),p(b,i),p(a,i+1),color);this.tri(p(a,i+1),p(b,i),p(b,i+1),color);}
    }
    crystal(p,r,color,snow=false){
      // Hexagonal prism for primary ice; branched three-dimensional aggregates for snow.
      const edge=(i,h)=>[p[0]+r*Math.cos(i*Math.PI/3),p[1]+h,p[2]+r*Math.sin(i*Math.PI/3)];
      if(!snow){for(let i=0;i<6;i++){
        this.tri([p[0],p[1]+r*.3,p[2]],edge(i,r*.3),edge(i+1,r*.3),color);
        this.tri(edge(i,r*.3),edge(i,-r*.3),edge(i+1,r*.3),color);
        this.tri(edge(i+1,r*.3),edge(i,-r*.3),edge(i+1,-r*.3),color);
        this.tri([p[0],p[1]-r*.3,p[2]],edge(i+1,-r*.3),edge(i,-r*.3),color);
      }}else{
        for(let i=0;i<6;i++){
          const a=i*Math.PI/3,end=[p[0]+r*Math.cos(a),p[1]+r*.22*Math.sin(i*2),p[2]+r*Math.sin(a)];
          this.rod(p,end,r*.065,color);
          for(const s of [-1,1]){const mid=p.map((x,k)=>x+(end[k]-x)*.58);this.rod(mid,[mid[0]+r*.3*Math.cos(a+s*.8),mid[1]+s*r*.14,mid[2]+r*.3*Math.sin(a+s*.8)],r*.045,color);}
        }
        this.rod([p[0],p[1]-r*.5,p[2]],[p[0],p[1]+r*.5,p[2]],r*.06,color);
      }
    }
  }
  class CloudRenderer {
    constructor(canvas,labelLayer) {
      this.canvas=canvas;this.labels=labelLayer;this.gl=canvas.getContext('webgl2',{antialias:true,alpha:false});
      if(!this.gl)throw Error('WebGL 2 is unavailable. Enable hardware acceleration or use a WebGL 2 capable browser.');
      this.mesh=this.program(meshVS,meshFS);this.volume=this.program(quadVS,volumeFS);
      const g=this.gl;this.vao=g.createVertexArray();this.buffer=g.createBuffer();g.bindVertexArray(this.vao);g.bindBuffer(g.ARRAY_BUFFER,this.buffer);
      for(let i=0;i<3;i++){g.enableVertexAttribArray(i);g.vertexAttribPointer(i,3,g.FLOAT,false,40,i*12);}
      g.enableVertexAttribArray(3);g.vertexAttribPointer(3,1,g.FLOAT,false,40,36);
      this.quad=g.createVertexArray();this.fbo=g.createFramebuffer();this.color=this.texture2d();this.depth=this.texture2d();
      const d=densityData();this.density=g.createTexture();g.bindTexture(g.TEXTURE_3D,this.density);
      g.pixelStorei(g.UNPACK_ALIGNMENT,1);g.texImage3D(g.TEXTURE_3D,0,g.R8,d.nx,d.ny,d.nz,0,g.RED,g.UNSIGNED_BYTE,d.data);
      g.texParameteri(g.TEXTURE_3D,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_3D,g.TEXTURE_MAG_FILTER,g.LINEAR);
      for(const k of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T,g.TEXTURE_WRAP_R])g.texParameteri(g.TEXTURE_3D,k,g.CLAMP_TO_EDGE);
      this.lastTime=0;this.frameCount=0;this.failed=false;
      canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.failed=true;document.querySelector('#renderer-status').textContent='Graphics context lost — reload to resume';});
    }
    program(v,f){
      const g=this.gl,p=g.createProgram();
      for(const [type,source] of [[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,f]]){const s=g.createShader(type);g.shaderSource(s,source);g.compileShader(s);if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(s));g.attachShader(p,s);g.deleteShader(s);}
      g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p));return p;
    }
    texture2d(){const g=this.gl,t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);for(const k of [g.TEXTURE_MIN_FILTER,g.TEXTURE_MAG_FILTER])g.texParameteri(g.TEXTURE_2D,k,g.NEAREST);for(const k of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D,k,g.CLAMP_TO_EDGE);return t;}
    resize(){
      const g=this.gl,w=this.canvas.clientWidth,h=this.canvas.clientHeight;
      // Bound volume cost independently of Retina DPR; geometry and volume share depth.
      const ratio=Math.min(devicePixelRatio,1.3,Math.sqrt(850000/(w*h)));
      const W=Math.round(w*ratio),H=Math.round(h*ratio);if(this.canvas.width===W&&this.canvas.height===H)return;
      this.canvas.width=W;this.canvas.height=H;
      g.bindTexture(g.TEXTURE_2D,this.color);g.texImage2D(g.TEXTURE_2D,0,g.RGBA8,W,H,0,g.RGBA,g.UNSIGNED_BYTE,null);
      g.bindTexture(g.TEXTURE_2D,this.depth);g.texImage2D(g.TEXTURE_2D,0,g.DEPTH_COMPONENT24,W,H,0,g.DEPTH_COMPONENT,g.UNSIGNED_INT,null);
      g.bindFramebuffer(g.FRAMEBUFFER,this.fbo);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,this.color,0);g.framebufferTexture2D(g.FRAMEBUFFER,g.DEPTH_ATTACHMENT,g.TEXTURE_2D,this.depth,0);
      if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw Error('WebGL framebuffer incomplete');
    }
    camera(yaw,pitch,zoom,followTarget){
      const aspect=this.canvas.width/this.canvas.height,target=followTarget||[.45,5.8,0],tanHalf=Math.tan(Math.PI/8);
      const radius=(followTarget?7:aspect<.75?24:20)/zoom;
      const eye=[target[0]+radius*Math.sin(yaw)*Math.cos(pitch),target[1]+radius*Math.sin(pitch),radius*Math.cos(yaw)*Math.cos(pitch)];
      const forward=V.unit(V.sub(target,eye)),right=V.unit(V.cross(forward,[0,1,0])),up=V.cross(right,forward);
      // View-projection, column major. Near .1 km, far 80 km.
      const view=[right[0],up[0],-forward[0],0,right[1],up[1],-forward[1],0,right[2],up[2],-forward[2],0,-V.dot(right,eye),-V.dot(up,eye),V.dot(forward,eye),1];
      const f=1/tanHalf,n=.1,z=80,proj=[f/aspect,0,0,0,0,f,0,0,0,0,(z+n)/(n-z),-1,0,0,2*z*n/(n-z),0],vp=new Float32Array(16);
      for(let col=0;col<4;col++)for(let row=0;row<4;row++)for(let k=0;k<4;k++)vp[col*4+row]+=proj[k*4+row]*view[col*4+k];
      this.cam={eye,forward,right,up,aspect,tanHalf,vp,target};
    }
    project(p){const m=this.cam.vp,x=p[0],y=p[1],z=p[2],w=m[3]*x+m[7]*y+m[11]*z+m[15];return [(m[0]*x+m[4]*y+m[8]*z+m[12])/w*.5+.5,.5-(m[1]*x+m[5]*y+m[9]*z+m[13])/w*.5,w];}
    glyphRadius(p,scale=2.4){return (p.phase===4?.032:Math.min(.14,.040+p.r*.00016))*([1,3,5].includes(p.phase)?scale:Math.sqrt(scale));}
    pick(clientX,clientY,model,scale=2.4){
      if(!this.cam)return null;
      const rect=this.canvas.getBoundingClientRect(),x=clientX-rect.left,y=clientY-rect.top,candidates=[];
      for(const p of model.particles){
        const pos=[p.x/1000,p.y/1000,p.z/1000],a=this.project(pos);if(a[2]<=0||a[0]<0||a[0]>1||a[1]<0||a[1]>1)continue;
        const r=this.glyphRadius(p,scale)*(p.phase===5?1.35:1),edge=this.project(pos.map((v,k)=>v+this.cam.right[k]*r));
        const radius=Math.max(3,Math.abs(edge[0]-a[0])*rect.width),distance=Math.hypot(a[0]*rect.width-x,a[1]*rect.height-y);
        if(distance<=Math.max(9,radius))candidates.push({p,depth:a[2],hit:distance<=radius,distance});
      }
      candidates.sort((a,b)=>Number(b.hit)-Number(a.hit)||(a.hit?a.depth-b.depth:a.distance-b.distance));
      return candidates[0]?.p||null;
    }
    render(model,c,options) {
      if(this.failed)return;this.resize();this.camera(options.yaw,options.pitch,options.zoom,options.followTarget);
      const g=this.gl,geo=new Geometry(),cam=this.cam;
      const line=(a,b,color,r=.014)=>{if(Math.hypot(...V.sub(a,b))>.0001)geo.rod(a,b,r,color);};
      // Ground slab and sparse distance grid.
      geo.tri([-7,0,-5],[7,0,-5],[-7,0,5],[.20,.30,.27]);geo.tri([7,0,-5],[7,0,5],[-7,0,5],[.20,.30,.27]);
      for(let x=-6;x<=6;x+=2){line([x,.01,-4],[x,.01,4],[.29,.39,.35],.008);line([-6,.01,x*.65],[6,.01,x*.65],[.29,.39,.35],.008);}
      const levels=[[1,'Cloud base · 1 km',[.55,.73,.85]], [1+c.temperature/6,'0 °C',[1,.77,.40]],[1+(c.temperature+38)/6,'−38 °C',[.95,.58,.95]]];
      for(const [y,,color] of levels)if(y>0&&y<12){for(let x=-3;x<3.5;x+=.4)line([x,y,0],[x+.23,y,0],color,.012);}
      function arrow(a,b,color){line(a,b,color,.028);const dir=V.unit(V.sub(a,b)),side=V.unit(V.cross(dir,[0,0,1]));for(const sign of [-1,1])line(b,b.map((v,k)=>v+dir[k]*.22+side[k]*sign*.14),color,.025);}
      // Animated tracers use the actual imposed airflow, not the particle settling velocity.
      for(let y=.8;y<10.5;y+=1.4){
        const offset=(model.time*.009*c.updraft)%1.4;arrow([0,y+offset,0],[0,y+offset+.65,0],[.30,.93,.72]);
        const v=model.velocity({x:2100,y:y*1000,z:0},c);
        if(v.y<0){const d=(model.time*.012*c.downdraft)%1.4;arrow([2.1,y-d+.6,0],[2.1,y-d,0],[.26,.67,1]);}
      }
      arrow([.1,10.4,0],[1.2,10.8,0],[.39,.85,.8]);arrow([1.3,10.8,0],[2.5,10.5,0],[.39,.85,.8]);
      geo.emphasis=1;
      const particleScale=options.particleScale??2.4;
      const palette=[[.45,.85,1],[.13,.48,1],[1,.91,.60],[1,.49,.24],[1,.70,.02],[.95,.98,1]];
      for(const p of model.particles){
        const pos=[p.x/1000,p.y/1000,p.z/1000],color=p.phase<2&&model.temperature(p.y,c)<0?[.77,.43,1]:palette[p.phase];
        // Readable illustrative glyph sizes; never interpreted as spatial radii.
        const precipitation=[1,3,5].includes(p.phase);
        const r=this.glyphRadius(p,particleScale);
        if(p.phase===2||p.phase===5)geo.crystal(pos,r*(p.phase===5?1.35:1),color,p.phase===5);
        else geo.sphere(pos,r,color,p.phase===3?.23:p.phase===4?.13:0,p.phase===1?.85:1);
        if(p.inp&&p.phase===4)geo.sphere([pos[0],pos[1]+r*.9,pos[2]],r*.25,[1,1,.7]);
        if(options.trails){const trail=p.trail;const stride=precipitation?4:12;for(let i=stride;i<trail.length;i+=stride)line(trail[i-stride].map(v=>v/1000),trail[i].map(v=>v/1000),color.map(v=>v*.85),precipitation?.018:.006);}
        if([1,3,5].includes(p.phase)){const net=model.velocity(p,c).y-model.terminalSpeed(p);if(net<0){
          const a=[pos[0],pos[1]+r+.6,pos[2]],b=[pos[0],pos[1]+r+.13,pos[2]];
          line(a,b,color,.022);for(const sign of [-1,1])line(b,[b[0]+sign*.09,b[1]+.14,b[2]],color,.022);
        }}
      }
      if(options.selected){
        const p=options.selected,center=[p.x/1000,p.y/1000,p.z/1000],r=this.glyphRadius(p,particleScale)*1.7+.08;
        for(let i=0;i<32;i++){
          const ring=t=>center.map((v,k)=>v+r*(cam.right[k]*Math.cos(t)+cam.up[k]*Math.sin(t)));
          line(ring(i*Math.PI/16),ring((i+1)*Math.PI/16),[.4,1.,.6],.025);
        }
        const path=options.trajectory||[];
        for(let i=1;i<path.length;i++)line(path[i-1].map(v=>v/1000),path[i].map(v=>v/1000),[.4,1.,.6],.022);
      }
      // Persistent markers belong to the selected lineage, rather than the global event feed.
      const timelineColors={collision:[1,.86,.30],freezing:[.4,.9,1],melting:[1,.58,.25]};
      for(const e of (options.timelineEvents||[])){
        const center=e.position.map(v=>v/1000),r=.13;
        for(let i=0;i<16;i++){
          const ring=t=>center.map((v,k)=>v+r*(cam.right[k]*Math.cos(t)+cam.up[k]*Math.sin(t)));
          line(ring(i*Math.PI/8),ring((i+1)*Math.PI/8),timelineColors[e.kind],.018);
        }
      }
      if(options.historyCursor){
        const center=options.historyCursor.position.map(v=>v/1000),r=.24;
        for(let i=0;i<24;i++){
          const ring=t=>center.map((v,k)=>v+r*(cam.right[k]*Math.cos(t)+cam.up[k]*Math.sin(t)));
          line(ring(i*Math.PI/12),ring((i+1)*Math.PI/12),[1,1,1],.03);
        }
      }
      const interactionEvents=model.events.filter(e=>/riming|aggregation|coalescence|Melting/i.test(e.text)).slice(-3);
      for(const e of interactionEvents){
        const center=[e.x/1000,e.y/1000,e.z/1000];
        const r=.26+.22*(1-Math.max(0,(e.until-model.time)/24));
        for(let i=0;i<24;i++){
          const ring=t=>center.map((v,k)=>v+r*(cam.right[k]*Math.cos(t)+cam.up[k]*Math.sin(t)));
          line(ring(i*Math.PI/12),ring((i+1)*Math.PI/12),[1,.86,.20],.023);
        }
      }
      g.bindFramebuffer(g.FRAMEBUFFER,this.fbo);g.viewport(0,0,this.canvas.width,this.canvas.height);g.enable(g.DEPTH_TEST);g.disable(g.BLEND);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
      g.useProgram(this.mesh);g.uniformMatrix4fv(g.getUniformLocation(this.mesh,'vp'),false,cam.vp);g.uniform3fv(g.getUniformLocation(this.mesh,'eye'),cam.eye);
      g.bindVertexArray(this.vao);g.bindBuffer(g.ARRAY_BUFFER,this.buffer);g.bufferData(g.ARRAY_BUFFER,new Float32Array(geo.data),g.DYNAMIC_DRAW);g.drawArrays(g.TRIANGLES,0,geo.data.length/10);
      g.bindFramebuffer(g.FRAMEBUFFER,null);g.disable(g.DEPTH_TEST);g.useProgram(this.volume);g.bindVertexArray(this.quad);
      for(const [name,val] of Object.entries({eye:cam.eye,forward:cam.forward,right:cam.right,up:cam.up}))g.uniform3fv(g.getUniformLocation(this.volume,name),val);
      for(const [name,val] of Object.entries({aspect:cam.aspect,tanHalf:cam.tanHalf,opacity:options.opacity,cutaway:options.cutaway?1:0,particleFocus:options.particleFocus?1:0}))g.uniform1f(g.getUniformLocation(this.volume,name),val);
      for(const [i,name,tex,target] of [[0,'volume',this.density,g.TEXTURE_3D],[1,'sceneColor',this.color,g.TEXTURE_2D],[2,'sceneDepth',this.depth,g.TEXTURE_2D]]){g.activeTexture(g.TEXTURE0+i);g.bindTexture(target,tex);g.uniform1i(g.getUniformLocation(this.volume,name),i);}
      g.drawArrays(g.TRIANGLES,0,3);this.frameCount++;
      const tags=[...levels.filter(([y])=>y>0&&y<12).map(([y,text])=>({p:[3.5,y,0],text:text+(text==='Cloud base · 1 km'?'':' · '+y.toFixed(1)+' km')})),{p:[-2,11.5,0],text:'ANVIL / ICE'},{p:[-.7,7.1,0],text:'↑ '+c.updraft+' m/s core'},{p:[2.5,6.5,0],text:'↓ '+c.downdraft+' m/s downdraft'}];
      tags.push(...(options.timelineEvents||[]).slice(-2).map(e=>({p:e.position.map(v=>v/1000),text:e.kind+' · '+e.time.toFixed(1)+' s',event:true})));
      if(options.historyCursor)tags.push({p:options.historyCursor.position.map(v=>v/1000),text:'History · '+options.historyCursor.time.toFixed(1)+' s',event:true});
      tags.push(...interactionEvents.slice(-2).map(e=>({p:[e.x/1000,e.y/1000,e.z/1000],text:e.text,event:true})));
      this.labels.replaceChildren(...tags.map(tag=>{const el=document.createElement('span'),a=this.project(tag.p);el.className='world-label'+(tag.event?' interaction-label':'');el.textContent=tag.text;el.style.left=Math.max(3,Math.min(77,a[0]*100))+'%';el.style.top=Math.max(8,Math.min(91,a[1]*100))+'%';return el;}));
    }
  }
  window.CloudRenderer=CloudRenderer;
})();
