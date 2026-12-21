/* Standalone three.js renderer (vendor/three.min.js, r159). World coordinates use km; model coordinates use m.
 * Cloud density is original procedural artwork, independent of model water budgets.
 * Glyph shapes are built once; each frame only rewrites per-instance transforms and colours.
 * Particle shapes and materials follow ../cloud_particle_lab_v2/engine.js: refracting water, glossy ice, matte grains.
 */
(function () {
  'use strict';
  const V = {
    sub:(a,b)=>a.map((v,i)=>v-b[i]), dot:(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),
    cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
    unit:a=>{const n=Math.hypot(...a);return a.map(v=>v/n);},
    add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]], mul:(a,s)=>[a[0]*s,a[1]*s,a[2]*s]
  };
  /* Particle meshes from v2: triangle lists, written out as [position, normal] per vertex. */
  const flat=tris=>{const o=[];for(const [a,b,c] of tris){const n=V.unit(V.cross(V.sub(b,a),V.sub(c,a)));o.push(...a,...n,...b,...n,...c,...n);}return o;};
  function ico(sub){
    const t=(1+Math.sqrt(5))/2;
    const v=[[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(V.unit);
    let f=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]].map(i=>i.map(k=>v[k]));
    while(sub--)f=f.flatMap(([a,b,c])=>{const m=(p,q)=>V.unit(V.add(p,q)),x=m(a,b),y=m(b,c),z=m(c,a);return [[a,x,z],[b,y,x],[c,z,y],[x,y,z]];});
    return f;
  }
  const smooth=f=>f.flatMap(t=>t.flatMap(p=>[...p,...p]));
  const bump=(p,k,s)=>1+k*(Math.sin(p[0]*3.1+s)*Math.cos(p[1]*4.3+s*2)+.6*Math.sin(p[2]*6.7+p[0]*5+s)+.35*Math.cos(p[1]*11+p[2]*9+s));
  const lumpy=(sub,k,s)=>flat(ico(sub).map(t=>t.map(p=>V.mul(p,bump(p,k,s)))));
  function prism(pts,h){   // convex outline in xz, half height h
    const o=[],n=pts.length;
    for(let i=0;i<n;i++){
      const a=pts[i],b=pts[(i+1)%n],A=[a[0],h,a[1]],B=[b[0],h,b[1]],C=[a[0],-h,a[1]],D=[b[0],-h,b[1]];
      o.push([A,B,D],[A,D,C]);
      if(i>0&&i<n-1)o.push([[pts[0][0],h,pts[0][1]],B,A],[[pts[0][0],-h,pts[0][1]],C,D]);
    }
    return o;
  }
  const ring=n=>Array.from({length:n},(_,i)=>[Math.cos(-i/n*2*Math.PI),Math.sin(-i/n*2*Math.PI)]);
  function dendrite(){   // six-armed crystal with side branches, unit arm length, half thickness 1
    const o=prism(ring(6).map(p=>V.mul(p,.2)),1);
    const bar=(x,y,ang,len,w,h)=>{const c=Math.cos(ang),s=Math.sin(ang),m=(u,v)=>[x+u*c-v*s,y+u*s+v*c];o.push(...prism([m(0,w),m(len-w,w),m(len,0),m(len-w,-w),m(0,-w)],h));};
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3,c=Math.cos(a),s=Math.sin(a);
      bar(0,0,a,1,.045,1);
      for(const [d,l] of [[.3,.2],[.46,.31],[.62,.25],[.78,.14]])for(const g of [-1,1])bar(c*d,s*d,a+g*Math.PI/3,l,.032,.8);
    }
    return o;
  }
  // Snow: three thin dendrites locked together at different angles, overall extent about 1.
  function aggregate(){
    const turn=(p,k,a)=>{k=V.unit(k);const c=Math.cos(a),s=Math.sin(a),d=V.dot(k,p);return V.add(V.add(V.mul(p,c),V.mul(V.cross(k,p),s)),V.mul(k,d*(1-c)));};
    const crystal=dendrite().map(t=>t.map(p=>[p[0],p[1]*.03,p[2]]));
    const parts=[[[0,0,0],[1,0,0],0,1],[[.28,.12,-.1],[1,0,.3],1.1,.8],[[-.22,-.1,.18],[0,.2,1],-.9,.75]];
    return flat(parts.flatMap(([off,axis,angle,size])=>crystal.map(t=>t.map(p=>V.add(off,V.mul(turn(p,axis,angle),size))))));
  }
  /* Particle materials from v2. They write display colour (alpha 1) into the solid-pass target, which three.js
   * leaves linear and without tone mapping, so ACES tone mapping and sRGB encoding are applied in the shader. */
  // Daylight sky from v2's cloud overview, as display colours: zenith, horizon, below the horizon, sun.
  const SKY={top:[.173,.424,.671],mid:[.839,.902,.937],low:[.498,.573,.612],sun:[1,.949,.839]};
  const glslVec=c=>'vec3('+c.map(v=>v.toFixed(3)).join(',')+')';
  // One sky for the visible background, the particle reflection map and the water refraction.
  const SKY_GLSL=`uniform vec3 uSunDir; const vec3 sunColor=${glslVec(SKY.sun)};
  vec3 skyEnv(vec3 d){vec3 c=mix(${glslVec(SKY.mid)},d.y>0.?${glslVec(SKY.top)}:${glslVec(SKY.low)},(1.-exp(-abs(d.y)*(d.y>0.?2.:4.)))*(d.y>0.?1.156:1.019));
    float s=max(dot(d,uSunDir),0.);return c+sunColor*(.35*pow(s,6.)+.9*pow(s,180.));}`;
  // three.js ACES filmic tone mapping (exposure 1.05, as in v2), then sRGB encoding.
  const DISPLAY_GLSL=`
  vec3 acesFit(vec3 v){vec3 a=v*(v+.0245786)-.000090537;vec3 b=v*(.983729*v+.4329510)+.238081;return a/b;}
  vec3 toDisplay(vec3 c){
    const mat3 i=mat3(vec3(.59719,.07600,.02840),vec3(.35458,.90834,.13383),vec3(.04823,.01566,.83777));
    const mat3 o=mat3(vec3(1.60475,-.10208,-.00327),vec3(-.53108,1.10813,-.07276),vec3(-.07367,-.00605,1.07602));
    c=clamp(o*acesFit(i*(c*1.05/.6)),0.,1.);
    return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}`;
  // Water: the surroundings seen through the drop (inverted, like a lens), Fresnel reflection and a sun glint.
  const REFRACT=`{ vec3 nW=inverseTransformDirection(normal,viewMatrix),vW=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
    float nv=clamp(dot(nW,vW),0.,1.),fr=.02+.98*pow(1.-nv,5.),sp=pow(max(dot(reflect(-uSunDir,nW),vW),0.),70.);
    vec3 d=refract(-vW,nW,1./1.33);vec3 q=normalize(nW-2.*dot(nW,d)*d);vec3 e=refract(d,-q,1.33);
    if(dot(e,e)<.01)e=reflect(d,-q);
    vec3 col=pow(diffuseColor.rgb,vec3(1./2.2));
    outgoingLight=max(skyEnv(e)*col*mix(.62,1.12,nv)+skyEnv(reflect(-vW,nW))*fr+sp*.9*sunColor+col*.07,0.); }
`;
  function particleMaterial(kind,sunDir,ground=false){
    const m=kind==='water'?new THREE.MeshPhysicalMaterial({roughness:.04,ior:1.33})
      :kind==='ice'?new THREE.MeshPhysicalMaterial({roughness:.22,metalness:0,clearcoat:.6,clearcoatRoughness:.2,sheen:.4,sheenColor:new THREE.Color(.8,.9,1),envMapIntensity:1.1})
      :new THREE.MeshStandardMaterial({roughness:.72,metalness:0});
    m.side=THREE.DoubleSide;
    m.onBeforeCompile=sh=>{
      sh.uniforms.uSunDir=sunDir;
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+SKY_GLSL+DISPLAY_GLSL)
        .replace('#include <opaque_fragment>',(kind==='water'?REFRACT:'')+'#include <opaque_fragment>')
        .replace('#include <tonemapping_fragment>',kind==='water'?'':'gl_FragColor.rgb=toDisplay(gl_FragColor.rgb);');
      if(ground){
        sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vGroundWorld;')
          .replace('#include <project_vertex>','#include <project_vertex>\nvGroundWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
        sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vGroundWorld;')
          .replace('gl_FragColor.rgb=toDisplay(gl_FragColor.rgb);',`gl_FragColor.rgb=toDisplay(gl_FragColor.rgb);
          vec3 toGround=vGroundWorld-cameraPosition;   // distant ground fades into the sky at the horizon
          gl_FragColor.rgb=mix(gl_FragColor.rgb,skyEnv(normalize(toGround)),smoothstep(30.,75.,length(toGround)));gl_FragColor.a=0.;`);
      }
    };
    m.customProgramCacheKey=()=>'cloud-lab-'+kind+(ground?'-ground':'');
    return m;
  }
  // Fixed random orientation per particle ID, so lumps and crystals do not all face the same way.
  function orientation(id,q,yawOnly){
    let s=(Math.imul(id+1,2654435761)>>>0)||1;const rnd=()=>(s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296;
    const a=rnd()*2*Math.PI,b=rnd()*2*Math.PI,u=rnd();
    return yawOnly?q.set(0,Math.sin(a/2),0,Math.cos(a/2)):q.set(Math.sqrt(1-u)*Math.sin(a),Math.sqrt(1-u)*Math.cos(a),Math.sqrt(u)*Math.sin(b),Math.sqrt(u)*Math.cos(b));
  }
  // three.js supplies modelMatrix, viewMatrix, projectionMatrix, cameraPosition, instanceMatrix and instanceColor.
  const meshVS=`
  out vec3 vColor; out vec3 vWorld;
  void main(){
    mat4 m=modelMatrix;
    #ifdef USE_INSTANCING
    m=m*instanceMatrix;
    #endif
    vec4 w=m*vec4(position,1.);vWorld=w.xyz;vColor=vec3(1.);
    #ifdef USE_INSTANCING_COLOR
    vColor=instanceColor;
    #endif
    gl_Position=projectionMatrix*viewMatrix*w;
  }`;
  // Flat (per-facet) normals from screen derivatives keep the original faceted glyph shading.
  const meshFS=`
  uniform float emphasis; in vec3 vColor; in vec3 vWorld; out vec4 fragColor;
  void main(){vec3 N=normalize(cross(dFdx(vWorld),dFdy(vWorld))),L=normalize(vec3(-.6,1.,.5)),E=normalize(cameraPosition-vWorld);
  if(dot(N,E)<0.)N=-N;
  float diffuse=max(0.,dot(N,L));float spec=pow(max(0.,dot(N,normalize(L+E))),32.);
  fragColor=vec4(vColor*(.60+.40*diffuse)+vec3(.25)*spec,emphasis);}`;
  const quadVS=`out vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
  const volumeFS=`
  precision highp sampler3D;
  in vec2 vUv; out vec4 fragColor;
  uniform sampler3D volume; uniform sampler2D sceneColor; uniform sampler2D sceneDepth; // solid pass at 2x2 resolution
  ${SKY_GLSL}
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
    vec2 uv=vUv;
    vec3 ray=normalize(forward+(uv.x*2.-1.)*right*aspect*tanHalf+(uv.y*2.-1.)*up*tanHalf);
    vec3 bg=skyEnv(ray);
    // Anti-aliasing: average the covered samples of the 2x2 solid pass and stop the march at the nearest one.
    ivec2 base=ivec2(gl_FragCoord.xy)*2;vec4 surface=vec4(0);float depth=1.,covered=0.;
    for(int k=0;k<4;k++){ivec2 q=base+ivec2(k&1,k>>1);float z=texelFetch(sceneDepth,q,0).r;
      if(z<.99999){surface+=texelFetch(sceneColor,q,0);covered+=1.;depth=min(depth,z);}}
    if(covered>0.)surface/=covered;
    float linearDepth=2.*.1*80./(80.+.1-(2.*depth-1.)*(80.-.1));
    float stop=covered>0.?linearDepth/max(.01,dot(ray,forward)):80.;
    bg=mix(bg,surface.rgb,covered*.25);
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
    if(particleFocus>.5&&surface.a>.5&&covered>0.){
      float visible=max(trans,.82);sum*=(1.-visible)/max(.001,1.-trans);trans=visible;
    }
    fragColor=vec4(sum+trans*bg,1.);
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
  // Rod and ground shapes for the flat-shaded scene geometry (trails, arrows, rings, levels).
  class Shape {
    constructor(){this.p=[];}
    tri(a,b,c){this.p.push(...a,...b,...c);}
    // Local x/z are the rod cross-section axes, local y runs from end a (0) to end b (1).
    unitRod(){
      const p=(y,i)=>[Math.cos(i*Math.PI/2),y,Math.sin(i*Math.PI/2)];
      for(let i=0;i<4;i++){this.tri(p(0,i),p(1,i),p(0,i+1));this.tri(p(0,i+1),p(1,i),p(1,i+1));}
      return this;
    }
    geometry(){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));return g;}
  }
  // One instanced draw per glyph type; capacity doubles when a frame needs more.
  class Instances {
    // linear: colours are given as display (sRGB) values and stored linear, for three.js lit materials.
    constructor(scene,geometry,material,capacity,linear=false){this.scene=scene;this.geometry=geometry;this.material=material;this.linear=linear;this.n=0;this.alloc(capacity);}
    alloc(capacity){
      if(this.mesh){this.scene.remove(this.mesh);this.mesh.dispose();}
      const m=new THREE.InstancedMesh(this.geometry,this.material,capacity);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled=false;m.count=0;this.scene.add(m);
      this.mesh=m;this.capacity=capacity;this.m=m.instanceMatrix.array;this.c=m.instanceColor.array;
    }
    begin(){this.n=0;}
    next(r,g,b){
      if(this.n===this.capacity){const m=this.m,c=this.c,n=this.n;this.alloc(this.capacity*2);this.m.set(m);this.c.set(c);}
      if(this.linear){r**=2.2;g**=2.2;b**=2.2;}
      const i=this.n++;this.c[i*3]=r;this.c[i*3+1]=g;this.c[i*3+2]=b;return i*16;
    }
    // Axis-aligned scale and translation.
    scaled(x,y,z,sx,sy,sz,color){
      const o=this.next(color[0],color[1],color[2]),m=this.m;
      m[o]=sx;m[o+1]=0;m[o+2]=0;m[o+3]=0;m[o+4]=0;m[o+5]=sy;m[o+6]=0;m[o+7]=0;
      m[o+8]=0;m[o+9]=0;m[o+10]=sz;m[o+11]=0;m[o+12]=x;m[o+13]=y;m[o+14]=z;m[o+15]=1;
    }
    // Scale, then rotate by quaternion q, then translate.
    oriented(x,y,z,sx,sy,sz,q,color){
      const o=this.next(color[0],color[1],color[2]),t=Instances.tmp||(Instances.tmp={m:new THREE.Matrix4(),p:new THREE.Vector3(),s:new THREE.Vector3()});
      t.m.compose(t.p.set(x,y,z),q,t.s.set(sx,sy,sz)).toArray(this.m,o);
    }
    // Square-section rod from a to b, matching the former CPU rod's orientation basis.
    rod(ax,ay,az,bx,by,bz,r,cr,cg,cb){
      let dx=bx-ax,dy=by-ay,dz=bz-az;const len=Math.hypot(dx,dy,dz);if(!(len>.0001))return;
      dx/=len;dy/=len;dz/=len;
      // u = unit(dir × ref), v = dir × u
      let ux,uy,uz;if(Math.abs(dy)<.9){ux=-dz;uy=0;uz=dx;}else{ux=0;uy=dz;uz=-dy;}
      const un=Math.hypot(ux,uy,uz);ux/=un;uy/=un;uz/=un;
      const vx=dy*uz-dz*uy,vy=dz*ux-dx*uz,vz=dx*uy-dy*ux;
      const o=this.next(cr,cg,cb),m=this.m;
      m[o]=ux*r;m[o+1]=uy*r;m[o+2]=uz*r;m[o+3]=0;m[o+4]=dx*len;m[o+5]=dy*len;m[o+6]=dz*len;m[o+7]=0;
      m[o+8]=vx*r;m[o+9]=vy*r;m[o+10]=vz*r;m[o+11]=0;m[o+12]=ax;m[o+13]=ay;m[o+14]=az;m[o+15]=1;
    }
    end(){
      const m=this.mesh;m.count=this.n;if(!this.n)return;
      // Upload only the instances written this frame.
      m.instanceMatrix.addUpdateRange(0,this.n*16);m.instanceMatrix.needsUpdate=true;
      m.instanceColor.addUpdateRange(0,this.n*3);m.instanceColor.needsUpdate=true;
    }
  }
  class CloudRenderer {
    constructor(canvas,labelLayer) {
      if(typeof THREE==='undefined')throw Error('three.js did not load. Keep vendor/three.min.js beside index.html.');
      this.canvas=canvas;this.labels=labelLayer;
      let three;
      try{three=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false});}catch(error){three=null;}
      if(!three||!three.capabilities.isWebGL2)throw Error('WebGL 2 is unavailable. Enable hardware acceleration or use a WebGL 2 capable browser.');
      three.setPixelRatio(1);three.autoClear=true;
      this.three=three;this.gl=three.getContext();
      // Pass 1: solid geometry into colour (alpha = particle emphasis) and depth textures.
      this.target=new THREE.WebGLRenderTarget(1,1,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthTexture:new THREE.DepthTexture(1,1)});
      const material=emphasis=>new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:meshVS,fragmentShader:meshFS,uniforms:{emphasis:{value:emphasis}},side:THREE.DoubleSide});
      this.backMaterial=material(0);this.frontMaterial=material(1);
      const scene=this.scene=new THREE.Scene();
      this.camera3=new THREE.PerspectiveCamera(45,1,.1,80);
      const rod=new Shape().unitRod().geometry();
      // Sun from the same direction that lights the cloud volume, soft sky light, and reflections of the surroundings.
      const sunDir=this.sunDir={value:new THREE.Vector3(-.6,1,.5).normalize()},srgb=(r,g,b)=>new THREE.Color().setRGB(r,g,b,THREE.SRGBColorSpace);
      scene.add(new THREE.HemisphereLight(srgb(...SKY.top).lerp(new THREE.Color(1,1,1),.35),srgb(...SKY.low),.9));   // as v2
      const sun=new THREE.DirectionalLight(srgb(...SKY.sun),2.2);sun.position.copy(sunDir.value);scene.add(sun);
      const envScene=new THREE.Scene();
      envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10,32,16),new THREE.ShaderMaterial({uniforms:{uSunDir:sunDir},side:THREE.BackSide,depthWrite:false,
        vertexShader:'varying vec3 vD; void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:SKY_GLSL+'varying vec3 vD; void main(){gl_FragColor=vec4(pow(skyEnv(normalize(vD)),vec3(2.2)),1.);}'})));
      const pmrem=new THREE.PMREMGenerator(three);scene.environment=pmrem.fromScene(envScene,0,.1,100).texture;pmrem.dispose();
      const geometry=data=>{
        const d=new Float32Array(data),n=d.length/6,pos=new Float32Array(n*3),nor=new Float32Array(n*3);
        for(let i=0;i<n;i++)for(let a=0;a<3;a++){pos[i*3+a]=d[i*6+a];nor[i*3+a]=d[i*6+3+a];}
        const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('normal',new THREE.BufferAttribute(nor,3));return g;
      };
      const water=particleMaterial('water',sunDir),ice=particleMaterial('ice',sunDir),matte=particleMaterial('matte',sunDir);
      // Ground as in v2: matte green (#6f8a5c), lit like the particles, wide enough to fade out before the far plane.
      const groundMaterial=particleMaterial('matte',sunDir,true);groundMaterial.color=srgb(.435,.541,.361);
      const ground=new THREE.Mesh(new THREE.CircleGeometry(120,128).rotateX(-Math.PI/2),groundMaterial);ground.frustumCulled=false;scene.add(ground);
      this.backRods=new Instances(scene,rod,this.backMaterial,512);
      this.frontRods=new Instances(scene,rod,this.frontMaterial,8192);
      this.drops=new Instances(scene,geometry(smooth(ico(3))),water,1024,true);
      this.inclusions=new Instances(scene,geometry(smooth(ico(1))),matte,128,true);
      this.graupel=new Instances(scene,geometry(lumpy(3,.07,2)),ice,256,true);
      this.aerosols=new Instances(scene,geometry(lumpy(2,.2,4)),matte,512,true);
      this.plates=new Instances(scene,geometry(flat(prism(ring(6),.3))),ice,256,true);
      this.snow=new Instances(scene,geometry(aggregate()),ice,256,true);
      this.layers=[this.backRods,this.frontRods,this.drops,this.inclusions,this.graupel,this.aerosols,this.plates,this.snow];
      this.q=new THREE.Quaternion();
      // Pass 2: full-screen ray march through the density volume, stopping at solid depth.
      const d=densityData(),density=new THREE.Data3DTexture(d.data,d.nx,d.ny,d.nz);
      density.format=THREE.RedFormat;density.type=THREE.UnsignedByteType;density.minFilter=density.magFilter=THREE.LinearFilter;density.unpackAlignment=1;density.needsUpdate=true;
      this.uniforms={volume:{value:density},sceneColor:{value:this.target.texture},sceneDepth:{value:this.target.depthTexture},
        eye:{value:new THREE.Vector3()},forward:{value:new THREE.Vector3()},right:{value:new THREE.Vector3()},up:{value:new THREE.Vector3()},
        aspect:{value:1},tanHalf:{value:1},uSunDir:this.sunDir,opacity:{value:.65},cutaway:{value:1},particleFocus:{value:1}};
      this.volumeMaterial=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:quadVS,fragmentShader:volumeFS,uniforms:this.uniforms,depthTest:false,depthWrite:false});
      this.quadScene=new THREE.Scene();this.quadCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
      const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),this.volumeMaterial);quad.frustumCulled=false;this.quadScene.add(quad);
      three.setRenderTarget(this.target);three.compile(scene,this.camera3);three.setRenderTarget(null);three.compile(this.quadScene,this.quadCamera);
      for(const program of [this.mesh,this.volume])if(!program||!this.gl.getProgramParameter(program,this.gl.LINK_STATUS))throw Error('WebGL shader program failed to link: '+(program?this.gl.getProgramInfoLog(program):'not compiled'));
      this.frameCount=0;this.failed=false;
      canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.failed=true;document.querySelector('#renderer-status').textContent='Graphics context lost — reload to resume';});
    }
    // Underlying linked WebGL programs, for diagnostics and tests.
    programOf(material){return this.three.properties.get(material).currentProgram?.program||null;}
    get mesh(){return this.programOf(this.frontMaterial);}
    get volume(){return this.programOf(this.volumeMaterial);}
    resize(){
      const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
      // Bound volume cost independently of Retina DPR; geometry and volume share depth.
      const ratio=Math.min(devicePixelRatio,1.3,Math.sqrt(850000/(w*h)));
      const W=Math.round(w*ratio),H=Math.round(h*ratio);if(this.canvas.width===W&&this.canvas.height===H)return;
      this.three.setSize(W,H,false);this.target.setSize(2*W,2*H);
    }
    camera(yaw,pitch,zoom,followTarget){
      const aspect=this.canvas.width/this.canvas.height,target=followTarget||[.45,5.8,0],tanHalf=Math.tan(Math.PI/8);
      const radius=(followTarget?7:aspect<.75?24:20)/zoom;
      const eye=[target[0]+radius*Math.sin(yaw)*Math.cos(pitch),target[1]+radius*Math.sin(pitch),radius*Math.cos(yaw)*Math.cos(pitch)];
      const forward=V.unit(V.sub(target,eye)),right=V.unit(V.cross(forward,[0,1,0])),up=V.cross(right,forward);
      // View-projection, column major. Near .1 km, far 80 km. Used for picking and labels.
      const view=[right[0],up[0],-forward[0],0,right[1],up[1],-forward[1],0,right[2],up[2],-forward[2],0,-V.dot(right,eye),-V.dot(up,eye),V.dot(forward,eye),1];
      const f=1/tanHalf,n=.1,z=80,proj=[f/aspect,0,0,0,0,f,0,0,0,0,(z+n)/(n-z),-1,0,0,2*z*n/(n-z),0],vp=new Float32Array(16);
      for(let col=0;col<4;col++)for(let row=0;row<4;row++)for(let k=0;k<4;k++)vp[col*4+row]+=proj[k*4+row]*view[col*4+k];
      this.cam={eye,forward,right,up,aspect,tanHalf,vp,target};
      // Same view in three.js: 45° vertical field of view (tanHalf = tan 22.5°).
      const cam3=this.camera3;cam3.aspect=aspect;cam3.updateProjectionMatrix();cam3.position.set(...eye);cam3.lookAt(...target);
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
      const cam=this.cam,back=this.backRods,front=this.frontRods;
      for(const layer of this.layers)layer.begin();
      // Ground, temperature levels and prescribed airflow keep ordinary cloud occlusion (emphasis 0).
      let rods=back;
      const line=(a,b,color,r=.014)=>rods.rod(a[0],a[1],a[2],b[0],b[1],b[2],r,color[0],color[1],color[2]);
      for(let x=-6;x<=6;x+=2){line([x,.01,-4],[x,.01,4],[.29,.39,.35],.008);line([-6,.01,x*.65],[6,.01,x*.65],[.29,.39,.35],.008);}
      const levels=[[1,'Cloud base · 1 km',[.22,.52,1]], [1+c.temperature/6,'0 °C',[1,.60,.10]],[1+(c.temperature+38)/6,'−38 °C',[.86,.26,.92]]];
      // Each level is a bold dashed rectangle around the cloud, readable from any side. It is drawn with the
      // particles, so "Reveal particles through cloud" also shows it inside the cloud.
      rods=front;
      const corners=[[-3.5,-3],[4.5,-3],[4.5,3],[-3.5,3]];
      for(const [y,,color] of levels)if(y>0&&y<12)corners.forEach(([x0,z0],i)=>{
        const [x1,z1]=corners[(i+1)%4],len=Math.hypot(x1-x0,z1-z0);
        for(let t=0;t<len;t+=.55){const a=t/len,b=Math.min(t+.35,len)/len;line([x0+(x1-x0)*a,y,z0+(z1-z0)*a],[x0+(x1-x0)*b,y,z0+(z1-z0)*b],color,.032);}
      });
      rods=back;
      function arrow(a,b,color){line(a,b,color,.028);const dir=V.unit(V.sub(a,b)),side=V.unit(V.cross(dir,[0,0,1]));for(const sign of [-1,1])line(b,b.map((v,k)=>v+dir[k]*.22+side[k]*sign*.14),color,.025);}
      // Animated tracers use the actual imposed airflow, not the particle settling velocity.
      for(let y=.8;y<10.5;y+=1.4){
        const offset=(model.time*.009*c.updraft)%1.4;arrow([0,y+offset,0],[0,y+offset+.65,0],[.30,.93,.72]);
        const v=model.velocity({x:2100,y:y*1000,z:0},c);
        if(v.y<0){const d=(model.time*.012*c.downdraft)%1.4;arrow([2.1,y-d+.6,0],[2.1,y-d,0],[.26,.67,1]);}
      }
      arrow([.1,10.4,0],[1.2,10.8,0],[.39,.85,.8]);arrow([1.3,10.8,0],[2.5,10.5,0],[.39,.85,.8]);
      // Particles, trails, fall arrows and markers can be revealed through the cloud (emphasis 1).
      rods=front;
      const particleScale=options.particleScale??2.4;
      const palette=[[.45,.85,1],[.13,.48,1],[1,.91,.60],[1,.49,.24],[1,.70,.02],[.95,.98,1]];
      for(const p of model.particles){
        const x=p.x/1000,y=p.y/1000,z=p.z/1000,color=p.phase<2&&model.temperature(p.y,c)<0?[.77,.43,1]:palette[p.phase];
        // Readable illustrative glyph sizes; never interpreted as spatial radii.
        const precipitation=p.phase===1||p.phase===3||p.phase===5;
        const r=this.glyphRadius(p,particleScale);
        // Plates stay horizontal (turned about the vertical only); lumps and aggregates take any orientation.
        if(p.phase===2)this.plates.oriented(x,y,z,r,r,r,orientation(p.id,this.q,true),color);
        else if(p.phase===5)this.snow.oriented(x,y,z,r*1.35,r*1.35,r*1.35,orientation(p.id,this.q),color);
        else if(p.phase===3)this.graupel.oriented(x,y,z,r,r,r,orientation(p.id,this.q),color);
        else if(p.phase===4)this.aerosols.oriented(x,y,z,r,r,r,orientation(p.id,this.q),color);
        else this.drops.scaled(x,y,z,r,p.phase===1?r*.85:r,r,color);
        if(p.inp&&p.phase===4)this.inclusions.scaled(x,y+r*.9,z,r*.25,r*.25,r*.25,[1,1,.7]);
        if(options.trails){
          const trail=p.trail,stride=precipitation?4:12,w=precipitation?.018:.006,cr=color[0]*.85,cg=color[1]*.85,cb=color[2]*.85;
          for(let i=stride;i<trail.length;i+=stride){const a=trail[i-stride],b=trail[i];front.rod(a[0]/1000,a[1]/1000,a[2]/1000,b[0]/1000,b[1]/1000,b[2]/1000,w,cr,cg,cb);}
        }
        if(precipitation){const net=model.velocity(p,c).y-model.terminalSpeed(p);if(net<0){
          const a=[x,y+r+.6,z],b=[x,y+r+.13,z];
          line(a,b,color,.022);for(const sign of [-1,1])line(b,[b[0]+sign*.09,b[1]+.14,b[2]],color,.022);
        }}
      }
      const ringAt=(center,r,segments,color,width)=>{
        const ring=t=>center.map((v,k)=>v+r*(cam.right[k]*Math.cos(t)+cam.up[k]*Math.sin(t)));
        for(let i=0;i<segments;i++)line(ring(i*2*Math.PI/segments),ring((i+1)*2*Math.PI/segments),color,width);
      };
      if(options.selected){
        const p=options.selected,center=[p.x/1000,p.y/1000,p.z/1000];
        ringAt(center,this.glyphRadius(p,particleScale)*1.7+.08,32,[.4,1.,.6],.025);
        const path=options.trajectory||[];
        for(let i=1;i<path.length;i++)line(path[i-1].map(v=>v/1000),path[i].map(v=>v/1000),[.4,1.,.6],.022);
      }
      // Persistent markers belong to the selected lineage, rather than the global event feed.
      const timelineColors={collision:[1,.86,.30],freezing:[.4,.9,1],melting:[1,.58,.25]};
      for(const e of (options.timelineEvents||[]))ringAt(e.position.map(v=>v/1000),.13,16,timelineColors[e.kind],.018);
      if(options.historyCursor)ringAt(options.historyCursor.position.map(v=>v/1000),.24,24,[1,1,1],.03);
      const interactionEvents=model.events.filter(e=>/riming|aggregation|coalescence|Melting/i.test(e.text)).slice(-3);
      for(const e of interactionEvents)ringAt([e.x/1000,e.y/1000,e.z/1000],.26+.22*(1-Math.max(0,(e.until-model.time)/24)),24,[1,.86,.20],.023);
      for(const layer of this.layers)layer.end();
      const three=this.three,u=this.uniforms;
      three.setClearColor(0x000000,0);three.setRenderTarget(this.target);three.render(this.scene,this.camera3);
      u.eye.value.set(...cam.eye);u.forward.value.set(...cam.forward);u.right.value.set(...cam.right);u.up.value.set(...cam.up);
      u.aspect.value=cam.aspect;u.tanHalf.value=cam.tanHalf;u.opacity.value=options.opacity;u.cutaway.value=options.cutaway?1:0;u.particleFocus.value=options.particleFocus?1:0;
      three.setRenderTarget(null);three.render(this.quadScene,this.quadCamera);this.frameCount++;
      const tags=[...levels.filter(([y])=>y>0&&y<12).map(([y,text,color])=>({p:[4.5,y,0],color,text:text+(text==='Cloud base · 1 km'?'':' · '+y.toFixed(1)+' km')})),{p:[-2,11.5,0],text:'ANVIL / ICE'},{p:[-.7,7.1,0],text:'↑ '+c.updraft+' m/s core'},{p:[2.5,6.5,0],text:'↓ '+c.downdraft+' m/s downdraft'}];
      tags.push(...(options.timelineEvents||[]).slice(-2).map(e=>({p:e.position.map(v=>v/1000),text:e.kind+' · '+e.time.toFixed(1)+' s',event:true})));
      if(options.historyCursor)tags.push({p:options.historyCursor.position.map(v=>v/1000),text:'History · '+options.historyCursor.time.toFixed(1)+' s',event:true});
      tags.push(...interactionEvents.slice(-2).map(e=>({p:[e.x/1000,e.y/1000,e.z/1000],text:e.text,event:true})));
      this.labels.replaceChildren(...tags.map(tag=>{const el=document.createElement('span'),a=this.project(tag.p);el.className='world-label'+(tag.event?' interaction-label':'');el.textContent=tag.text;if(tag.color)el.style.borderLeft='4px solid rgb('+tag.color.map(v=>Math.round(v*255))+')';el.style.left=Math.max(3,Math.min(77,a[0]*100))+'%';el.style.top=Math.max(8,Math.min(91,a[1]*100))+'%';return el;}));
    }
  }
  window.CloudRenderer=CloudRenderer;
})();
