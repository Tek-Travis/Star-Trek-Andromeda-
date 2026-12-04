# Replaces the asteroid code in galaxy.js with realistic, flicker-free rocks.
# Backup: galaxy.js.rocks.bak. Changes nothing unless every target is found exactly once.
$p = 'D:\APP-DEV\STAR TREK GAME ANDROMEDA PROJECT\andromeda-threejs\Andromeda Project V4\src\galaxy.js'
$enc = New-Object System.Text.UTF8Encoding($false)
$t = [System.IO.File]::ReadAllText($p)

$blockA = @'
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
'@

$blockB = @'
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
'@

$importOld = "import * as THREE from 'three';"
$importNew = "import * as THREE from 'three';`nimport { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';"
$reA = [regex]::new('const quad=new THREE\.PlaneGeometry\(1,1\),rockGeometry=new THREE\.IcosahedronGeometry\(1,0\);.*?rockGeometry\.computeVertexNormals\(\);', 'Singleline')
$reB = [regex]::new('function buildRocks\(name\)\{.*?instanceMatrix\.needsUpdate=true;\}\}', 'Singleline')
$callOld = 'updateRocks(dt);'
$callNew = 'updateRocks(dt,camera);'

$nImport = ([regex]::Matches($t, [regex]::Escape($importOld))).Count
$nA = $reA.Matches($t).Count
$nB = $reB.Matches($t).Count
$nCall = ([regex]::Matches($t, [regex]::Escape($callOld))).Count
Write-Host "Matches - import: $nImport, rock setup: $nA, rock build/update: $nB, update call: $nCall (each must be 1)"

if ($nImport -eq 1 -and $nA -eq 1 -and $nB -eq 1 -and $nCall -eq 1) {
  Copy-Item $p "$p.rocks.bak" -Force
  $t = $t.Replace($importOld, $importNew)
  $t = $t.Replace($callOld, $callNew)
  $t = $reA.Replace($t, [System.Text.RegularExpressions.MatchEvaluator]{ param($m) $blockA })
  $t = $reB.Replace($t, [System.Text.RegularExpressions.MatchEvaluator]{ param($m) $blockB })
  [System.IO.File]::WriteAllText($p, $t, $enc)
  Write-Host "galaxy.js patched. Backup: galaxy.js.rocks.bak"
} else {
  Write-Host "No changes made."
}
