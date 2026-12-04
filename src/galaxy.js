import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// The complete editor is retained below, but hidden and disabled for gameplay.
const ENABLE_GALAXY_EDITOR = false;
const SAVE_KEY = 'andromeda.galaxy.editor.v5';
const APPROVED_SCENE = Object.freeze({
  "shipScale": 0.25,
  "destinationBrightness": 1,
  "destinationTwinkle": 1,
  "destinationTwinkleSpeed": 3,
  "destinationSize": 1,
  "coreLight": 20,
  "ambientFill": 5
});

export function createGalaxy(scene,radius){
  if(!Number.isFinite(radius)||radius<=0)throw new Error('Invalid galaxy radius.');
  const TAU=Math.PI*2;
  // Final approved settings. Hidden-editor mode always starts from these values.
  const initial={
  "version": 5,
  "seed": 194726,
  "linkOuterLayers": true,
  "top": {
    "visible": true,
    "height": 0.005,
    "cameraDepth": 0,
    "thickness": 0.008,
    "rotationEnabled": true,
    "rotationSpeed": 0.05,
    "rotationDirection": "clockwise",
    "branches": 2,
    "winding": 4,
    "scatter": 1,
    "diskFill": 0,
    "insideColor": "#f7f1ec",
    "outsideColor": "#0055ff",
    "gas": {
      "count": 250,
      "opacity": 0.020300000000000002,
      "size": 0.4
    },
    "nebula": {
      "count": 100,
      "opacity": 0.057999999999999996,
      "size": 0.245404,
      "color": "#002aff"
    },
    "dust": {
      "count": 100,
      "opacity": 0.05,
      "size": 0.25,
      "color": "#2e2714"
    },
    "stars": {
      "count": 2500,
      "brightness": 1,
      "size": 3.1,
      "thickness": 0.012
    },
    "asteroids": {
      "count": 1000,
      "size": 3,
      "arms": 2,
      "winding": 5.5,
      "width": 0.2,
      "innerRadius": 0.22,
      "outerRadius": 0.9,
      "thickness": 0.1,
      "tumbleSpeed": 0.5
    }
  },
  "bottom": {
    "visible": true,
    "height": 0.005,
    "cameraDepth": 0,
    "thickness": 0.008,
    "rotationEnabled": true,
    "rotationSpeed": 0.05,
    "rotationDirection": "counterclockwise",
    "branches": 2,
    "winding": 4,
    "scatter": 1,
    "diskFill": 0,
    "insideColor": "#f7f1ec",
    "outsideColor": "#0055ff",
    "gas": {
      "count": 250,
      "opacity": 0.035,
      "size": 0.4
    },
    "nebula": {
      "count": 100,
      "opacity": 0.1,
      "size": 0.245404,
      "color": "#002aff"
    },
    "dust": {
      "count": 100,
      "opacity": 0.05,
      "size": 0.25,
      "color": "#2e2714"
    },
    "stars": {
      "count": 2500,
      "brightness": 1,
      "size": 3.1,
      "thickness": 0.012
    },
    "asteroids": {
      "count": 1000,
      "size": 3,
      "arms": 2,
      "winding": 5.5,
      "width": 0.2,
      "innerRadius": 0.22,
      "outerRadius": 0.9,
      "thickness": 0.1,
      "tumbleSpeed": 0.5
    }
  },
  "middle": {
    "contacts": {
      "visible": true,
      "brightness": 1,
      "twinkleDepth": 1,
      "twinkleSpeed": 3,
      "size": 1
    }
  },
  "core": {
    "visible": true,
    "glow": 1,
    "spread": 4,
    "color": "#fbc383",
    "illumination": 20,
    "fill": 5,
    "lightColor": "#ffd5a0",
    "fillColor": "#000000",
    "blackHoleVisible": false,
    "blackHoleSize": 5,
    "ringBrightness": 0.85
  },
  "chart": {
    "visible": true,
    "opacity": 0.1,
    "boundaryVisible": true
  },
  "sceneControls": {
    "shipScale": 0.25,
    "destinationBrightness": 1,
    "destinationTwinkle": 1,
    "destinationTwinkleSpeed": 3,
    "destinationSize": 1,
    "coreLight": 20,
    "ambientFill": 5
  }
};
  const clone=value=>JSON.parse(JSON.stringify(value));
  let settings=clone(initial),disposed=false,timer=null,lastTime=null,currentTime=0;
  const root=new THREE.Group();root.name='Galaxy v5';scene.add(root);
  const layers={top:new THREE.Group(),middle:new THREE.Group(),bottom:new THREE.Group()};
  const decorative={top:new THREE.Group(),bottom:new THREE.Group()};
  for(const[name,group]of Object.entries(layers)){group.name=`${name} galaxy layer`;root.add(group);if(decorative[name])group.add(decorative[name]);}
  const towardCamera=new THREE.Vector3(0,0,1),rootQuaternion=new THREE.Quaternion(),dummy=new THREE.Object3D();
  const fields=new Map(),specs=new Map(),batches=[];
  function get(object,path){return path.split('.').reduce((o,k)=>o?.[k],object);}
  function put(object,path,value){const p=path.split('.'),key=p.pop();p.reduce((o,k)=>o[k],object)[key]=value;}
  function rng(seed){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);
    t^=t+Math.imul(t^t>>>7,61|t);return((t^t>>>14)>>>0)/4294967296;};}
  const smooth=(a,b,x)=>{const t=THREE.MathUtils.clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  function texture(kind){const c=document.createElement('canvas');c.width=c.height=128;
    const ctx=c.getContext('2d'),im=ctx.createImageData(128,128),random=rng(7141),phase=Array.from({length:8},()=>random()*TAU);
    for(let y=0;y<128;y++)for(let x=0;x<128;x++){
      const px=(x+.5-64)/64,py=(y+.5-64)/64,r=Math.hypot(px,py),edge=Math.max(0,1-r*r);let a=Math.exp(-r*r*4.5)*edge*edge;
      if(kind==='cloud'){let n=0,sum=0;for(let k=0;k<4;k++){const f=3*2**k,w=.5**k;
        n+=(.5+.5*Math.sin(px*f+phase[k])*Math.cos(py*f*.83+phase[k+4]))*w;sum+=w;}
        a=Math.exp(-r*r*1.8)*edge*edge*(.12+(n/sum)**2*1.6);}
      if(kind==='ring')a=Math.exp(-Math.pow((r-.65)/.12,2))*edge;
      if(kind==='hole')a=r<.8?1:Math.max(0,(1-r)/.2);
      const i=(y*128+x)*4;im.data[i]=im.data[i+1]=im.data[i+2]=255;im.data[i+3]=Math.round(THREE.MathUtils.clamp(a,0,1)*255);
    }ctx.putImageData(im,0,0);return new THREE.CanvasTexture(c);}
  const fogTexture=texture('glow'),cloudTexture=texture('cloud'),ringTexture=texture('ring'),holeTexture=texture('hole');
  const quad=new THREE.PlaneGeometry(1,1);
  // Realistic rocks: eight shared shapes built from a fine icosphere, shaped with
  // layered noise, flattened or elongated, with craters and baked surface shading.
  const ROCK_VARIANTS=8;
  function hash3(x,y,z,s){let h=Math.imul(x|0,374761393)^Math.imul(y|0,668265263)^Math.imul(z|0,1274126177)^Math.imul(s|0,1103515245);h=Math.imul(h^(h>>>13),1274126177);h^=h>>>16;return(h>>>0)/4294967296;}
  function vnoise(x,y,z,s){const xi=Math.floor(x),yi=Math.floor(y),zi=Math.floor(z),xf=x-xi,yf=y-yi,zf=z-zi,u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf),w=zf*zf*(3-2*zf);
    const l=(a,b,t)=>a+(b-a)*t;
    return l(l(l(hash3(xi,yi,zi,s),hash3(xi+1,yi,zi,s),u),l(hash3(xi,yi+1,zi,s),hash3(xi+1,yi+1,zi,s),u),v),
             l(l(hash3(xi,yi,zi+1,s),hash3(xi+1,yi,zi+1,s),u),l(hash3(xi,yi+1,zi+1,s),hash3(xi+1,yi+1,zi+1,s),u),v),w);}
  function fbm(x,y,z,s,octaves){let a=.5,f=1,sum=0,norm=0;for(let k=0;k<octaves;k++){sum+=a*vnoise(x*f,y*f,z*f,s+k*17);norm+=a;a*=.5;f*=2.03;}return sum/norm;}
  function makeRockGeometry(seed){
    const random=rng(seed);
    let g=new THREE.IcosahedronGeometry(1,7);
    g.deleteAttribute('normal');g.deleteAttribute('uv');
    g=mergeVertices(g,1e-4);
    const pos=g.attributes.position,n=pos.count;
    const off=[random()*100,random()*100,random()*100];
    const stretch=[.8+random()*.35,.6+random()*.35,.75+random()*.3];
    const craters=[],craterCount=2+Math.floor(random()*4);
    for(let k=0;k<craterCount;k++){const u=random()*2-1,a=random()*TAU,s=Math.sqrt(1-u*u);
      craters.push({x:Math.cos(a)*s,y:u,z:Math.sin(a)*s,rad:.28+random()*.3,depth:.07+random()*.12});}
    const colors=new Float32Array(n*3),v=new THREE.Vector3();let maxLength=0;
    for(let i=0;i<n;i++){
      v.fromBufferAttribute(pos,i).normalize();
      const low=fbm(v.x*1.4+off[0],v.y*1.4+off[1],v.z*1.4+off[2],seed,3);
      const mid=fbm(v.x*3.6+off[1],v.y*3.6+off[2],v.z*3.6+off[0],seed+1,3);
      const fine=fbm(v.x*9+off[2],v.y*9+off[0],v.z*9+off[1],seed+2,2);
      let r=1+(low-.5)*.7+(mid-.5)*.28+(fine-.5)*.08,pit=0;
      for(const c of craters){const d=Math.acos(Math.min(1,Math.max(-1,v.x*c.x+v.y*c.y+v.z*c.z)))/c.rad;
        if(d<1.3){const bowl=d<1?1-d*d:0,rim=Math.exp(-Math.pow((d-1.05)/.14,2))*.35;r+=-c.depth*bowl+c.depth*rim;pit=Math.max(pit,bowl);}}
      const px=v.x*r*stretch[0],py=v.y*r*stretch[1],pz=v.z*r*stretch[2];
      pos.setXYZ(i,px,py,pz);maxLength=Math.max(maxLength,Math.hypot(px,py,pz));
      const shade=THREE.MathUtils.clamp(.6+.4*(mid*.6+fine*.4)-pit*.18,.2,1);
      colors[i*3]=shade;colors[i*3+1]=shade*.96;colors[i*3+2]=shade*.92;
    }
    const fit=maxLength>0?1/maxLength:1;
    for(let i=0;i<n;i++)pos.setXYZ(i,pos.getX(i)*fit,pos.getY(i)*fit,pos.getZ(i)*fit);
    g.setAttribute('color',new THREE.BufferAttribute(colors,3));
    g.computeVertexNormals();g.computeBoundingSphere();
    return g;}
  const rockVariants=Array.from({length:ROCK_VARIANTS},(_,i)=>makeRockGeometry(4141+i*97));
  const rockGeometry=rockVariants[0];
  const ROCK_GLSL_HEAD=`attribute vec3 aScale;attribute vec3 aSpin;attribute vec3 aRate;
    uniform float uTime;uniform float uPix;uniform float uMinPx;
    mat3 rockRot(vec3 a){vec3 c=cos(a),s=sin(a);
      mat3 rx=mat3(1.,0.,0.,0.,c.x,s.x,0.,-s.x,c.x);
      mat3 ry=mat3(c.y,0.,-s.y,0.,1.,0.,s.y,0.,c.y);
      mat3 rz=mat3(c.z,s.z,0.,-s.z,c.z,0.,0.,0.,1.);
      return rz*ry*rx;}`;
  const ROCK_GLSL_PRE=`vec3 rockAng=aSpin+aRate*uTime;
    mat3 rockM=rockRot(rockAng);
    vec4 rockC=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
    float rockMax=max(aScale.x,max(aScale.y,aScale.z));
    float rockBoost=max(1.,length(rockC.xyz)*uPix*uMinPx*.5/max(rockMax,1e-6));`;
  const vertexShader=`varying vec2 vUv;varying vec3 vColor;
    void main(){vUv=uv;vColor=instanceColor;
      vec4 center=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
      float sx=length(instanceMatrix[0].xyz),sy=length(instanceMatrix[1].xyz),a=atan(instanceMatrix[0].z,instanceMatrix[0].x);
      vec2 p=vec2(position.x*sx,position.y*sy);center.xy+=mat2(cos(a),-sin(a),sin(a),cos(a))*p;gl_Position=projectionMatrix*center;}`;
  const fragmentShader=`uniform sampler2D uMap;uniform float uOpacity;varying vec2 vUv;varying vec3 vColor;
    void main(){float alpha=texture2D(uMap,vUv).a*uOpacity;if(alpha<.00005)discard;gl_FragColor=vec4(vColor,alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  function clearDecorations(){batches.length=0;for(const group of Object.values(decorative)){
    group.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.geometry&&o.geometry!==quad&&o.geometry!==rockGeometry)o.geometry.dispose();if(o.material)o.material.dispose();});group.clear();}}
  function sample(c,random,i,bias=0){const t=Math.sqrt(random())*.97;
    const a=random()<Math.min(1,c.diskFill+bias)?random()*TAU:(i%c.branches)/c.branches*TAU+t*c.winding+(random()+random()-1)*c.scatter;
    return{t,x:Math.cos(a)*radius*t,z:Math.sin(a)*radius*t};}
  function buildClouds(name,kind){const c=settings[name],s=c[kind];if(!s.count)return;
    const random=rng(settings.seed+(name==='top'?1009:0)+{gas:11,nebula:37,dust:71}[kind]),dust=kind==='dust';
    const material=new THREE.ShaderMaterial({uniforms:{uMap:{value:cloudTexture},uOpacity:{value:s.opacity}},vertexShader,fragmentShader,
      transparent:true,depthWrite:false,depthTest:true,blending:name==='bottom'&&!dust?THREE.AdditiveBlending:THREE.NormalBlending,toneMapped:false});
    const mesh=new THREE.InstancedMesh(quad,material,s.count);mesh.frustumCulled=false;mesh.renderOrder=(name==='bottom'?-12:-4)+(dust?1:0);
    const inside=new THREE.Color(c.insideColor),outside=new THREE.Color(c.outsideColor),tint=new THREE.Color(c.nebula.color),color=new THREE.Color();
    for(let i=0;i<s.count;i++){const p=sample(c,random,i,kind==='gas'?.16:0),length=radius*s.size*(.5+random()),width=length*(dust?.15+random()*.3:.4+random()*.6);
      dummy.position.set(p.x,(random()-.5)*radius*c.thickness,p.z);dummy.rotation.set(0,random()*TAU,0);dummy.scale.set(length,width,1);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
      if(dust)color.set(c.dust.color);else{color.copy(inside).lerp(outside,p.t);if(kind==='nebula')color.lerp(tint,.65);color.multiplyScalar(.75+random()*.5);}mesh.setColorAt(i,color);
    }decorative[name].add(mesh);}
  function buildStars(name){const c=settings[name],s=c.stars;if(!s.count)return;
    const random=rng(settings.seed+(name==='top'?1110:101)),p=new Float32Array(s.count*3),colors=new Float32Array(s.count*3);
    const inside=new THREE.Color(c.insideColor),outside=new THREE.Color(c.outsideColor),white=new THREE.Color(0xffffff),color=new THREE.Color();
    for(let i=0;i<s.count;i++){const v=sample(c,random,i);p.set([v.x,(random()-.5)*radius*s.thickness,v.z],i*3);
      color.copy(inside).lerp(outside,v.t).lerp(white,.3).multiplyScalar((.6+random()*.4)*s.brightness);colors.set([color.r,color.g,color.b],i*3);}
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(p,3));geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    const points=new THREE.Points(geometry,new THREE.PointsMaterial({map:fogTexture,size:s.size,sizeAttenuation:false,vertexColors:true,
      transparent:true,opacity:1,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));
    points.renderOrder=name==='bottom'?-11.5:-3.5;decorative[name].add(points);}
  function buildRocks(name){const c=settings[name].asteroids;if(!c.count)return;
    const random=rng(settings.seed+(name==='bottom'?211:1231)),color=new THREE.Color();
    const lists=Array.from({length:ROCK_VARIANTS},()=>[]);
    for(let i=0;i<c.count;i++){const t=random(),r=radius*(c.innerRadius+(c.outerRadius-c.innerRadius)*t),arm=i%c.arms;
      const a=arm/c.arms*TAU+t*c.winding+(random()+random()-1)*c.width*2;
      const rr=r+Math.sin(t*55+arm*2)*radius*c.width*.12+(random()-.5)*radius*c.width,size=radius*(.00002+random()**3*.00012)*c.size;
      lists[Math.floor(random()*ROCK_VARIANTS)].push({x:Math.cos(a)*rr,y:(random()-.5)*radius*c.thickness,z:Math.sin(a)*rr,
        scale:[size*(1+random()*.6),size*(.55+random()*.45),size*(.8+random()*.4)],
        spin:[random()*TAU,random()*TAU,random()*TAU],
        rate:[random()*.8+.2,random()*.8+.2,random()*.8+.2].map(v=>v*(random()<.5?-1:1)),
        tone:(i%4?0x796c69:0xa39890),shade:.7+random()*.4});}
    const uniforms={uTime:{value:0},uPix:{value:.001},uMinPx:{value:3}};
    const material=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.92,metalness:.05,vertexColors:true,flatShading:false,depthWrite:false});
    material.onBeforeCompile=shader=>{Object.assign(shader.uniforms,uniforms);
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>','#include <common>\n'+ROCK_GLSL_HEAD)
        .replace('#include <beginnormal_vertex>',ROCK_GLSL_PRE+'\n#include <beginnormal_vertex>\nobjectNormal=normalize(rockM*(objectNormal/aScale));')
        .replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed=rockM*(transformed*aScale*rockBoost);');};
    material.customProgramCacheKey=()=>'galaxy-rock-v2';
    for(let v=0;v<ROCK_VARIANTS;v++){const list=lists[v];if(!list.length)continue;
      const geometry=rockVariants[v].clone(),n=list.length,scales=new Float32Array(n*3),spins=new Float32Array(n*3),rates=new Float32Array(n*3);
      const mesh=new THREE.InstancedMesh(geometry,material,n);
      for(let i=0;i<n;i++){const rock=list[i];
        scales.set(rock.scale,i*3);spins.set(rock.spin,i*3);rates.set(rock.rate,i*3);
        dummy.position.set(rock.x,rock.y,rock.z);dummy.rotation.set(0,0,0);dummy.scale.set(1,1,1);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
        color.setHex(rock.tone).multiplyScalar(rock.shade);mesh.setColorAt(i,color);}
      geometry.setAttribute('aScale',new THREE.InstancedBufferAttribute(scales,3));
      geometry.setAttribute('aSpin',new THREE.InstancedBufferAttribute(spins,3));
      geometry.setAttribute('aRate',new THREE.InstancedBufferAttribute(rates,3));
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);mesh.frustumCulled=false;mesh.name=name+' asteroid belt';
      decorative[name].add(mesh);}
    batches.push({name,uniforms,time:0});}
  function updateRocks(dt,camera){
    const px=camera&&camera.isPerspectiveCamera?2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2))/Math.max(1,window.innerHeight):.001;
    for(const b of batches){b.time+=dt*settings[b.name].asteroids.tumbleSpeed;b.uniforms.uTime.value=b.time;b.uniforms.uPix.value=px;}}
  const destinations=[],destinationColors=[];
  for(let i=0;i<25;i++){const a=i*2.399963229728653,r=radius*(.24+Math.sqrt((i+.5)/25)*.68),x=Math.cos(a)*r,y=Math.sin(a)*r;
    const star=new THREE.Sprite(new THREE.SpriteMaterial({map:fogTexture,color:[0xffedc7,0xd3e4ff,0xffc4a3][i%3],transparent:true,
      depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));star.position.set(x,8,y);star.scale.setScalar(radius*.012);star.renderOrder=-5;layers.middle.add(star);
    destinations.push({id:`AND-${String(i+1).padStart(3,'0')}`,x,y,exploration:'unvisited',star,phase:i*2.71});destinationColors.push(star.material.color.clone());}
  const coreGroup=new THREE.Group();layers.middle.add(coreGroup);const halos=[];
  for(const[size,color,opacity]of[[1.5,0x986994,.14],[1,0xd98599,.22],[.65,0xf6a385,.3],[.35,0xffc381,.44],[.16,0xffdf9f,.65],[.06,0xffedc7,.75]]){
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:fogTexture,color,transparent:true,opacity,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));
    sprite.renderOrder=-9;coreGroup.add(sprite);halos.push({sprite,size,opacity,originalColor:new THREE.Color(color)});}
  const accretion=new THREE.Sprite(new THREE.SpriteMaterial({map:ringTexture,color:0xffbd77,transparent:true,opacity:.85,
    depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));accretion.renderOrder=-5;
  const shadow=new THREE.Sprite(new THREE.SpriteMaterial({map:holeTexture,color:0x020106,transparent:true,depthWrite:false,toneMapped:false}));shadow.renderOrder=-4.5;coreGroup.add(accretion,shadow);
  const exclusionRadius=radius*.13,cell=radius/10,gridPoints=[];
  for(let i=0;i<=20;i++){const p=-radius+i*cell;gridPoints.push(-radius,-10,p,radius,-10,p,p,-10,-radius,p,-10,radius);}
  const gridGeometry=new THREE.BufferGeometry();gridGeometry.setAttribute('position',new THREE.Float32BufferAttribute(gridPoints,3));
  const gridMaterial=new THREE.LineBasicMaterial({color:0x8e9abb,transparent:true,opacity:0,depthWrite:false}),grid=new THREE.LineSegments(gridGeometry,gridMaterial);layers.middle.add(grid);
  const ring=[];for(let i=0;i<=160;i++){const a=i/160*TAU;ring.push(new THREE.Vector3(Math.cos(a)*exclusionRadius,5,Math.sin(a)*exclusionRadius));}
  const boundary=new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring),new THREE.LineBasicMaterial({color:0xc5a294,transparent:true,opacity:0,depthWrite:false}));layers.middle.add(boundary);
  let destinationBaseSize=radius*.012;
  function positionLayers(){layers.middle.position.set(0,0,0);layers.middle.rotation.set(0,0,0);
    for(const name of['top','bottom']){const c=settings[name],sign=name==='top'?1:-1;layers[name].visible=c.visible;
      layers[name].position.set(0,sign*radius*c.height,0).addScaledVector(towardCamera,sign*radius*c.cameraDepth);}}
  const coreTint=new THREE.Color(),defaultCoreTint=new THREE.Color('#ffcf98');
  function layout(){positionLayers();const c=settings.core;coreGroup.visible=c.visible;coreTint.set(c.color);
    for(const h of halos){h.sprite.material.opacity=Math.min(1,h.opacity*c.glow);h.sprite.scale.set(radius*h.size*1.2*c.spread,radius*h.size*.78*c.spread,1);
      h.sprite.material.color.copy(h.originalColor);if(c.color!=='#ffcf98')h.sprite.material.color.lerp(coreTint,.65);}
    shadow.visible=accretion.visible=c.blackHoleVisible;shadow.scale.setScalar(radius*.011*c.blackHoleSize);
    accretion.scale.set(radius*.03*c.blackHoleSize,radius*.016*c.blackHoleSize,1);accretion.material.opacity=Math.min(1,c.ringBrightness);
    accretion.material.color.set('#ffbd77').multiplyScalar(Math.max(1,c.ringBrightness));}
  // scene.js reapplies its own light/star values after galaxy.update(). A scene
  // pre-render hook applies editor values LAST, without modifying scene.js.
  const previousBeforeRender=scene.onBeforeRender;
  let coreLight=null,ambientLight=null,ownedCore=false,ownedAmbient=false;
  scene.traverse(o=>{if(o.isPointLight&&o.position.lengthSq()<.000001&&!coreLight)coreLight=o;
    if(o.isAmbientLight&&!ambientLight)ambientLight=o;});
  if(!coreLight){coreLight=new THREE.PointLight(0xffd5a0,radius*.45*APPROVED_SCENE.coreLight,0,1);scene.add(coreLight);ownedCore=true;}
  if(!ambientLight){ambientLight=new THREE.AmbientLight(0xc4b8cc,APPROVED_SCENE.ambientFill);scene.add(ambientLight);ownedAmbient=true;}
  const oldLight={intensity:coreLight.intensity,color:coreLight.color.clone()},oldAmbient={intensity:ambientLight.intensity,color:ambientLight.color.clone()};
  function applyFinalControls(){
    coreLight.intensity=radius*.45*settings.core.illumination;coreLight.color.set(settings.core.lightColor);coreLight.castShadow=false;
    ambientLight.intensity=settings.core.fill;ambientLight.color.set(settings.core.fillColor);
    const c=settings.middle.contacts;
    destinations.forEach((d,i)=>{d.star.visible=c.visible;const phase=currentTime*c.twinkleSpeed+d.phase;
      const modulation=1-c.twinkleDepth*.5+c.twinkleDepth*.5*Math.sin(phase);
      d.star.material.opacity=1;d.star.material.color.copy(destinationColors[i]).multiplyScalar(c.brightness*modulation);d.star.scale.setScalar(destinationBaseSize*c.size);});
  }
  function beforeRender(...args){if(typeof previousBeforeRender==='function')previousBeforeRender.apply(this,args);if(!disposed)applyFinalControls();}
  scene.onBeforeRender=beforeRender;
  function rebuild(){if(disposed)return;clearDecorations();for(const name of['bottom','top']){for(const kind of['gas','nebula','dust'])buildClouds(name,kind);buildStars(name);buildRocks(name);}
    updateRocks(0);layout();applyFinalControls();}

  // Full editor implementation retained. Sliders use 1..100 and number fields
  // show actual values. Disabled controls cannot change finalized settings.
  const countPaths=new Set();
  function define(path,label,min,max,step=0.001,rebuild=true){specs.set(path,{label,min,max,step,rebuild});if(path.endsWith('.count'))countPaths.add(path);}
  for(const n of['top','bottom']){
    for(const[k,l,min,max,step,rebuild]of[
      ['height','Height above/below flight plane / radius',0,.15,.001,false],['cameraDepth','Camera depth / radius',0,1,.001,false],
      ['thickness','Cloud vertical thickness / radius',0,.3,.001,true],['rotationSpeed','Rotation speed — degrees/second',0,10,.0001,false],
      ['branches','Gas ribbon branches',1,12,1,true],['winding','Gas ribbon winding',0,20,.01,true],['scatter','Ribbon scatter',0,3,.001,true],['diskFill','Full-disk fill fraction',0,1,.001,true]
    ])define(`${n}.${k}`,l,min,max,step,rebuild);
    for(const kind of['gas','nebula','dust']){define(`${n}.${kind}.count`,`${kind} cloud count`,0,6000,1);
      define(`${n}.${kind}.opacity`,kind==='dust'?'Dust darkness':'Cloud opacity',0,1,.001);define(`${n}.${kind}.size`,'Cloud size / radius',.005,.6,.001);}
    define(`${n}.stars.count`,'Steady background star count',0,100000,1);define(`${n}.stars.brightness`,'Steady star brightness',0,4,.001);
    define(`${n}.stars.size`,'Star point size',.5,8,.01);define(`${n}.stars.thickness`,'Star vertical thickness / radius',0,.3,.001);
    for(const[k,l,min,max,step,rebuild]of[
      ['count','Rock count',0,15000,1,true],['size','Rock size multiplier',.1,10,.01,true],['arms','Spiral arm count',1,12,1,true],
      ['winding','Spiral winding',0,20,.01,true],['width','Arm width / radius',.001,.2,.001,true],['innerRadius','Inner radius fraction',.01,.99,.001,true],
      ['outerRadius','Outer radius fraction',.01,.99,.001,true],['thickness','Rock vertical thickness / radius',0,.3,.001,true],['tumbleSpeed','Tumble speed — rad/sec scale',0,2,.001,false]
    ])define(`${n}.asteroids.${k}`,l,min,max,step,rebuild);
  }
  define('middle.contacts.brightness','Destination brightness',0,4,.001,false);define('middle.contacts.twinkleDepth','Twinkle depth',0,1,.001,false);
  define('middle.contacts.twinkleSpeed','Twinkle speed — radians/second',0,10,.001,false);define('middle.contacts.size','Destination glow size',.1,5,.001,false);
  for(const[k,l,min,max,step]of[['glow','Core glow intensity',0,3,.001],['spread','Core glow spread',.1,4,.001],
    ['illumination','Outward core illumination',0,20,.001],['fill','Directionless ambient fill',0,5,.001],
    ['blackHoleSize','Central black-hole visual size',.1,5,.001],['ringBrightness','Central ring brightness',0,3,.001]])define(`core.${k}`,l,min,max,step,false);
  define('chart.opacity','Chart opacity',0,1,.001,false);
  const boolPaths=['linkOuterLayers','top.visible','bottom.visible','top.rotationEnabled','bottom.rotationEnabled','middle.contacts.visible','core.visible','core.blackHoleVisible','chart.visible','chart.boundaryVisible'];
  const colorPaths=['top.insideColor','top.outsideColor','top.nebula.color','top.dust.color','bottom.insideColor','bottom.outsideColor','bottom.nebula.color','bottom.dust.color','core.color','core.lightColor','core.fillColor'];
  function validate(source){const result=clone(initial);
    for(const[path,s]of specs){const v=get(source,path);if(typeof v==='number'&&Number.isFinite(v)){let n=THREE.MathUtils.clamp(v,s.min,s.max);if(s.step===1)n=Math.round(n);put(result,path,n);}}
    for(const path of boolPaths){const v=get(source,path);if(typeof v==='boolean')put(result,path,v);}
    for(const path of colorPaths){const v=get(source,path);if(typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v))put(result,path,v);}
    for(const n of['top','bottom']){if(['clockwise','counterclockwise'].includes(source?.[n]?.rotationDirection))result[n].rotationDirection=source[n].rotationDirection;
      const c=result[n].asteroids;if(c.innerRadius>c.outerRadius)[c.innerRadius,c.outerRadius]=[c.outerRadius,c.innerRadius];}
    if(Number.isInteger(source?.seed))result.seed=source.seed;return result;}
  let saveMessage='Final approved galaxy settings loaded from this file.';
  // Never let an older browser save override the finalized hidden-editor build.
  // Existing browser saves are left untouched for possible later editing.
  if(ENABLE_GALAXY_EDITOR){
    try{const text=localStorage.getItem(SAVE_KEY);if(text){settings=validate(JSON.parse(text).galaxy);saveMessage='Restored this browser’s saved V5 settings.';}}
    catch{saveMessage='Browser saving unavailable. Copy the complete JSON before refreshing.';}
  }
  // Convert older recovery exports when explicitly imported. Do not silently
  // replace new per-layer values with global legacy settings.
  function migrate(data){const src=data.galaxy||data;if(src.version===5)return validate(src);
    if(!src.top||!src.bottom)throw new Error('Full galaxy settings are required, not sceneControls alone.');
    const result=clone(initial);
    if(typeof src.linkOuterLayers==='boolean')result.linkOuterLayers=src.linkOuterLayers;
    for(const n of['top','bottom']){const old=src[n],c=result[n];
      for(const k of['visible','thickness','insideColor','outsideColor'])if(old[k]!==undefined)c[k]=old[k];
      c.height=old.spacing??c.height;c.cameraDepth=old.cameraDepth??c.cameraDepth;c.rotationSpeed=(old.speed??10)/900;
      for(const[k,oldKey]of[['branches','branches'],['winding','spin'],['scatter','spread'],['diskFill','diskFill']])if(src[oldKey]!==undefined)c[k]=src[oldKey];
      c.insideColor=src.insideColor??c.insideColor;c.outsideColor=src.outsideColor??c.outsideColor;
      for(const kind of['gas','nebula','dust'])for(const[suffix,key]of[['Count','count'],['Opacity','opacity'],['Size','size']])if(old[kind+suffix]!==undefined)c[kind][key]=old[kind+suffix];
      c.nebula.color=old.nebulaColor??c.nebula.color;c.dust.color=old.dustColor??c.dust.color;if(old.asteroids)c.asteroids={...c.asteroids,...old.asteroids};
      c.stars.count=Math.floor((src.starCount??5000)/2)+(n==='top'?(src.starCount??5000)%2:0);c.stars.brightness=src.starOpacity??1;c.stars.size=src.starSize??3.1;
    }
    result.core.glow=src.glow??result.core.glow;result.core.spread=src.glowSize??result.core.spread;
    const sc=data.sceneControls||src.sceneControls;
    if(sc){result.core.illumination=sc.coreLight??APPROVED_SCENE.coreLight;result.core.fill=sc.ambientFill??APPROVED_SCENE.ambientFill;
      for(const[k,s]of[['brightness','destinationBrightness'],['twinkleDepth','destinationTwinkle'],['twinkleSpeed','destinationTwinkleSpeed'],['size','destinationSize']])result.middle.contacts[k]=sc[s]??result.middle.contacts[k];}
    return validate(result);}

  document.getElementById('galaxy-tuning-panel')?.remove();
  const panel=document.createElement('section');panel.id='galaxy-tuning-panel';panel.hidden=!ENABLE_GALAXY_EDITOR;panel.inert=!ENABLE_GALAXY_EDITOR;
  panel.setAttribute('aria-label','Galaxy appearance studio');
  panel.setAttribute('aria-hidden',String(!ENABLE_GALAXY_EDITOR));
  panel.style.cssText='position:fixed;right:14px;top:14px;width:min(440px,calc(100vw - 28px));max-height:92vh;overflow:auto;z-index:10000;background:rgba(6,12,25,.98);color:#dceaf4;border:1px solid #345c73;border-radius:12px;box-shadow:0 12px 50px #0009;font:12px/1.5 system-ui,sans-serif;box-sizing:border-box;';
  if(!ENABLE_GALAXY_EDITOR)panel.style.display='none';
  const style=document.createElement('style');style.textContent=`
    #galaxy-tuning-panel *{box-sizing:border-box}
    #galaxy-tuning-panel .gx-head{padding:14px;background:#102233;position:sticky;top:0;z-index:2}
    #galaxy-tuning-panel .gx-title{font-size:15px;letter-spacing:1px;color:#a6e6f4}
    #galaxy-tuning-panel .gx-note{color:#9fb7c9;font-size:11px;margin:6px 0}
    #galaxy-tuning-panel .gx-body{padding:0 12px 14px}
    #galaxy-tuning-panel details{border:1px solid #294355;border-radius:7px;margin:10px 0;background:#0b1725}
    #galaxy-tuning-panel summary{cursor:pointer;padding:9px;color:#a8dfea}
    #galaxy-tuning-panel .gx-content{padding:0 9px 10px}
    #galaxy-tuning-panel .gx-field{padding:7px 0;border-bottom:1px solid #1e3040}
    #galaxy-tuning-panel .gx-row{display:flex;justify-content:space-between;align-items:center;gap:8px}
    #galaxy-tuning-panel input[type=number]{width:105px;background:#040c16;color:#e0effa;border:1px solid #3a5367;border-radius:4px;padding:4px}
    #galaxy-tuning-panel input[type=range]{width:100%;accent-color:#67c7df;margin:5px 0 0}
    #galaxy-tuning-panel select,#galaxy-tuning-panel button{background:#173449;color:#d9effb;border:1px solid #3b6176;border-radius:4px;padding:6px;cursor:pointer}
    #galaxy-tuning-panel textarea{width:100%;height:190px;background:#030b14;color:#bbd5e7;border:1px solid #334c60;font:11px/1.4 monospace;padding:7px}
    #galaxy-tuning-panel .gx-state{color:#b0d9bc;padding:5px 0;font-size:11px}
  `;panel.appendChild(style);
  const header=document.createElement('div');header.className='gx-head';panel.appendChild(header);
  const title=document.createElement('div');title.className='gx-title';title.textContent='GALAXY APPEARANCE STUDIO';header.appendChild(title);
  const note=document.createElement('div');note.className='gx-note';note.textContent='Every slider: 1–100. Number boxes: actual units and exact values. Slider 1 can mean zero/off. Ship scale stays 0.25; navigation stars never move.';header.appendChild(note);
  const copyStatus=document.createElement('div');copyStatus.className='gx-state';
  const saveStatus=document.createElement('div');saveStatus.className='gx-state';saveStatus.textContent=saveMessage;
  const body=document.createElement('div');body.className='gx-body';panel.appendChild(body);
  const readout=document.createElement('textarea');readout.readOnly=true;readout.dataset.galaxySettings='true';readout.setAttribute('aria-label','Complete galaxy settings');
  function exportData(){return{...clone(settings),sceneControls:{...APPROVED_SCENE,
    destinationBrightness:settings.middle.contacts.brightness,destinationTwinkle:settings.middle.contacts.twinkleDepth,
    destinationTwinkleSpeed:settings.middle.contacts.twinkleSpeed,destinationSize:settings.middle.contacts.size,
    coreLight:settings.core.illumination,ambientFill:settings.core.fill}};}
  function refresh(){for(const[path,f]of fields){const v=get(settings,path);
    if(f.number){f.number.value=String(v);f.slider.value=String(1+(v-f.spec.min)/(f.spec.max-f.spec.min)*99);}
    else if(f.input.type==='checkbox')f.input.checked=v;else f.input.value=v;}readout.value=JSON.stringify(exportData(),null,2);}
  function save(){if(!ENABLE_GALAXY_EDITOR)return;try{localStorage.setItem(SAVE_KEY,JSON.stringify({galaxy:settings}));saveStatus.textContent='Saved locally in this browser.';}
    catch{saveStatus.textContent='Local saving failed. Copy settings before refreshing.';}}
  async function copyAll(){if(!ENABLE_GALAXY_EDITOR)return;const text=JSON.stringify(exportData(),null,2);readout.value=text;try{await navigator.clipboard.writeText(text);copyStatus.textContent='Complete galaxy + scene settings copied.';}
    catch{readout.focus();readout.select();copyStatus.textContent='Complete settings selected. Press Ctrl+C or Command+C.';}}
  const copyButton=document.createElement('button');copyButton.type='button';copyButton.textContent='Copy ALL settings';copyButton.onclick=copyAll;header.append(copyButton);
  const collapse=document.createElement('button');collapse.type='button';collapse.textContent='Collapse';collapse.style.marginLeft='7px';header.appendChild(collapse);
  collapse.onclick=()=>{if(!ENABLE_GALAXY_EDITOR)return;body.hidden=!body.hidden;collapse.textContent=body.hidden?'Expand':'Collapse';};header.append(copyStatus,saveStatus);
  // Matching appearance values can link; layer rotation is always independent.
  function linkedCounterpart(path){
    if(!settings.linkOuterLayers)return null;
    const [layer,...parts]=path.split('.');
    if(layer!=='top'&&layer!=='bottom')return null;
    if(['rotationEnabled','rotationSpeed','rotationDirection'].includes(parts[0]))return null;
    const counterpart=`${layer==='top'?'bottom':'top'}.${parts.join('.')}`;
    return specs.has(counterpart)||boolPaths.includes(counterpart)||colorPaths.includes(counterpart)?counterpart:null;
  }
  function change(path,value){if(!ENABLE_GALAXY_EDITOR)return;
    const s=specs.get(path);if(s){if(!Number.isFinite(value))return;value=THREE.MathUtils.clamp(value,s.min,s.max);if(s.step===1)value=Math.round(value);}
    put(settings,path,value);
    const counterpart=linkedCounterpart(path);
    if(counterpart)put(settings,counterpart,value);
    const editedLayers=new Set([path.split('.')[0],counterpart?.split('.')[0]]);
    for(const n of editedLayers){if(n!=='top'&&n!=='bottom')continue;
      const c=settings[n].asteroids;
      if(c.innerRadius>c.outerRadius){if(path.endsWith('innerRadius'))c.outerRadius=c.innerRadius;else c.innerRadius=c.outerRadius;}}
    refresh();save();layout();applyFinalControls();
    if((s&&s.rebuild)||/\.(insideColor|outsideColor)$/.test(path)||/\.(nebula|dust)\.color$/.test(path)){
      clearTimeout(timer);timer=setTimeout(rebuild,160);}}
  function section(parent,label,open=false){const d=document.createElement('details');d.open=open;const summary=document.createElement('summary');summary.textContent=label;
    const content=document.createElement('div');content.className='gx-content';d.append(summary,content);parent.appendChild(d);return content;}
  function text(parent,message){const p=document.createElement('p');p.className='gx-note';p.textContent=message;parent.appendChild(p);}
  function numeric(parent,path){const s=specs.get(path),wrapper=document.createElement('div');wrapper.className='gx-field';
    const row=document.createElement('div');row.className='gx-row';const label=document.createElement('label');label.textContent=s.label;
    const number=document.createElement('input');Object.assign(number,{type:'number',min:String(s.min),max:String(s.max),step:'any'});
    number.id=`gx-${path.replaceAll('.','-')}`;label.htmlFor=number.id;
    const slider=document.createElement('input');Object.assign(slider,{type:'range',min:'1',max:'100',step:'1'});slider.setAttribute('aria-label',`${s.label}: normalized 1 to 100`);
    slider.oninput=()=>{let v=s.min+(Number(slider.value)-1)/99*(s.max-s.min);v=s.step===1?Math.round(v):Number(v.toFixed(6));change(path,v);};
    number.onchange=()=>{if(number.value.trim()===''||!Number.isFinite(Number(number.value))){refresh();return;}change(path,Number(number.value));};
    row.append(label,number);wrapper.append(row,slider);parent.appendChild(wrapper);fields.set(path,{number,slider,spec:s});}
  function toggle(parent,path,label){const row=document.createElement('label');row.className='gx-row';row.style.padding='6px 0';
    const input=document.createElement('input');input.type='checkbox';input.onchange=()=>change(path,input.checked);row.append(document.createTextNode(label),input);parent.appendChild(row);fields.set(path,{input});}
  function color(parent,path,label){const row=document.createElement('label');row.className='gx-row';row.style.padding='6px 0';const input=document.createElement('input');input.type='color';
    input.oninput=()=>change(path,input.value);row.append(document.createTextNode(label),input);parent.appendChild(row);fields.set(path,{input});}
  function direction(parent,name){const row=document.createElement('label');row.className='gx-row';const input=document.createElement('select');
    for(const[value,label]of[['clockwise','Clockwise'],['counterclockwise','Counterclockwise']]){const o=document.createElement('option');o.value=value;o.textContent=label;input.appendChild(o);}
    const path=`${name}.rotationDirection`;input.onchange=()=>change(path,input.value);row.append(document.createTextNode('Rotation direction'),input);parent.appendChild(row);fields.set(path,{input});}
  function outerPanel(name,label){const g=section(body,label,true);toggle(g,`${name}.visible`,'Show this layer');
    const spatial=section(g,'Depth, thickness and rotation',true);text(spatial,'Direction is measured looking down from above the galaxy (+Y). Speed is degrees/second; zero stops rotation. Camera depth changes overlap, not size, with the current orthographic camera.');
    for(const k of['height','cameraDepth','thickness'])numeric(spatial,`${name}.${k}`);
    toggle(spatial,`${name}.rotationEnabled`,'Enable layer rotation');direction(spatial,name);numeric(spatial,`${name}.rotationSpeed`);
    const structure=section(g,'Ribbons and palette');for(const k of['branches','winding','scatter','diskFill'])numeric(structure,`${name}.${k}`);
    color(structure,`${name}.insideColor`,'Inner color');color(structure,`${name}.outsideColor`,'Outer color');
    for(const[k,label]of[['gas','Diffuse gas'],['nebula','Nebula clouds'],['dust','Dark dust lanes']]){
      const p=section(g,label);for(const key of['count','opacity','size'])numeric(p,`${name}.${k}.${key}`);if(k!=='gas')color(p,`${name}.${k}.color`,'Tint');}
    const stars=section(g,'Steady background stars');for(const k of['count','brightness','size','thickness'])numeric(stars,`${name}.stars.${k}`);
    const rocks=section(g,'Asteroid spiral arms and tumbling');text(rocks,'Decorative rocky streams, exaggerated for the game map; no mining, collisions or random hazard events.');
    for(const k of['count','size','arms','winding','width','innerRadius','outerRadius','thickness','tumbleSpeed'])numeric(rocks,`${name}.asteroids.${k}`);
  }
  const linkPanel=section(body,'LINK TOP / BOTTOM GRAPHICS',true);
  toggle(linkPanel,'linkOuterLayers','Link top and bottom settings');
  text(linkPanel,'Links matching graphics edits in either direction, including depth, colors, stars, gas, nebulae, dust and asteroids. Layer rotation speed, direction and on/off always remain independent. Turning linking on does not overwrite existing values; only subsequent edits are mirrored. The middle layer never rotates.');
  outerPanel('top','TOP LAYER — foreground graphics');
  const middlePanel=section(body,'MIDDLE — fixed navigation plane',true);
  text(middlePanel,'Ship flight remains at Y=0. Exactly 25 system contacts retain their IDs and coordinates. No decorative clouds, asteroid belts or background stars rotate in this layer.');
  toggle(middlePanel,'middle.contacts.visible','Show the 25 contacts');for(const k of['brightness','twinkleDepth','twinkleSpeed','size'])numeric(middlePanel,`middle.contacts.${k}`);
  outerPanel('bottom','BOTTOM LAYER — background graphics');
  const corePanel=section(body,'CORE — glow and outward lighting',true);text(corePanel,'Outward illumination uses a point source at the core, not an overhead directional light. It lights the ship and rocks; gas/star shaders keep their own glow. Ambient fill is directionless.');
  toggle(corePanel,'core.visible','Show core visuals');for(const k of['glow','spread'])numeric(corePanel,`core.${k}`);color(corePanel,'core.color','Core glow tint');
  for(const k of['illumination','fill'])numeric(corePanel,`core.${k}`);color(corePanel,'core.lightColor','Core light color');color(corePanel,'core.fillColor','Ambient fill color');
  toggle(corePanel,'core.blackHoleVisible','Show central black-hole visual');numeric(corePanel,'core.blackHoleSize');numeric(corePanel,'core.ringBrightness');
  const chartPanel=section(body,'MIDDLE — chart overlays');toggle(chartPanel,'chart.visible','Show chart');numeric(chartPanel,'chart.opacity');toggle(chartPanel,'chart.boundaryVisible','Show visual central boundary');
  const dataPanel=section(body,'SAVE / COPY / IMPORT',true);text(dataPanel,'Autosaves use this browser and site. Copy JSON for a portable backup. Import accepts this V5 format or an older full galaxy export.');dataPanel.appendChild(readout);
  const copy2=document.createElement('button');copy2.type='button';copy2.textContent='Copy ALL settings';copy2.onclick=copyAll;dataPanel.appendChild(copy2);
  const importBox=document.createElement('textarea');importBox.placeholder='Paste a full galaxy export to import';importBox.setAttribute('aria-label','Import settings');importBox.style.height='90px';dataPanel.appendChild(importBox);
  const importButton=document.createElement('button');importButton.type='button';importButton.textContent='Import full settings';importButton.onclick=()=>{if(!ENABLE_GALAXY_EDITOR)return;
    try{settings=migrate(JSON.parse(importBox.value));clearTimeout(timer);refresh();save();rebuild();copyStatus.textContent='Settings imported.';}catch(e){copyStatus.textContent=`Import failed: ${e.message}`;}};dataPanel.appendChild(importButton);
  const reset=document.createElement('button');reset.type='button';reset.textContent='Reset final defaults';reset.onclick=()=>{if(!ENABLE_GALAXY_EDITOR||!window.confirm('Replace saved adjustments with the final approved defaults?'))return;
    clearTimeout(timer);settings=clone(initial);refresh();save();rebuild();};dataPanel.appendChild(reset);
  panel.addEventListener('wheel',e=>e.stopPropagation(),{passive:true});panel.addEventListener('keydown',e=>e.stopPropagation());panel.addEventListener('pointerdown',()=>window.dispatchEvent(new Event('blur')));
  if(!ENABLE_GALAXY_EDITOR)for(const e of panel.querySelectorAll('input,select,textarea,button'))e.disabled=true;
  document.body.appendChild(panel);refresh();rebuild();
  function update(time,camera,ship){if(disposed)return;currentTime=Number.isFinite(time)?time:0;
    const dt=lastTime===null?0:Math.max(0,Math.min(.1,currentTime-lastTime));lastTime=currentTime;
    camera.updateWorldMatrix(true,false);root.updateWorldMatrix(true,false);camera.getWorldDirection(towardCamera).negate();root.getWorldQuaternion(rootQuaternion);
    towardCamera.applyQuaternion(rootQuaternion.invert()).normalize();positionLayers();
    for(const n of['top','bottom']){const c=settings[n];if(c.rotationEnabled)layers[n].rotation.y+=dt*THREE.MathUtils.degToRad(c.rotationSpeed)*(c.rotationDirection==='clockwise'?-1:1);}
    updateRocks(dt,camera);
    const pixels=camera.isOrthographicCamera?window.innerHeight/Math.max(.001,camera.top-camera.bottom)*camera.zoom
      :window.innerHeight/Math.max(.001,2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*camera.position.length());
    destinationBaseSize=THREE.MathUtils.clamp(9/Math.max(.000001,pixels),Math.min(9,radius*.018),radius*.018);
    // Set a base size here; scene.js may multiply it, then pre-render restores
    // the absolute editor size. This avoids compounding across frames.
    for(const d of destinations)d.star.scale.setScalar(destinationBaseSize);
    grid.visible=settings.chart.visible;gridMaterial.opacity=settings.chart.opacity*smooth(18,65,cell*pixels*.56);
    const distance=Math.hypot(ship?.x??radius*3,ship?.y??radius*3);boundary.visible=settings.chart.boundaryVisible;
    boundary.material.opacity=.24*(1-smooth(exclusionRadius*1.15,exclusionRadius*2.2,distance));
  }
  function dispose(){if(disposed)return;disposed=true;clearTimeout(timer);panel.remove();if(scene.onBeforeRender===beforeRender)scene.onBeforeRender=previousBeforeRender;
    if(ownedCore)scene.remove(coreLight);else{coreLight.intensity=oldLight.intensity;coreLight.color.copy(oldLight.color);}
    if(ownedAmbient)scene.remove(ambientLight);else{ambientLight.intensity=oldAmbient.intensity;ambientLight.color.copy(oldAmbient.color);}
    clearDecorations();const gs=new Set([quad,rockGeometry]),ms=new Set();root.traverse(o=>{if(o.geometry)gs.add(o.geometry);if(o.material)ms.add(o.material);});
    for(const g of gs)g.dispose();for(const m of ms)m.dispose();for(const t of[fogTexture,cloudTexture,ringTexture,holeTexture])t.dispose();scene.remove(root);}
  return{update,dispose,fogTexture,destinations,exclusionRadius};
}
