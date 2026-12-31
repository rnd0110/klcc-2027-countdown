import * as THREE from 'three';

export interface FacadeUniforms {
  uHits: { value: THREE.Vector4[] };
  uPower: { value: number };
  /** Clip height during rebuild; large when whole. */
  uBuildY: { value: number };
  /** Windows are on below this height. */
  uLitY: { value: number };
  /** Windows have failed above this height. */
  uFailY: { value: number };
}

export const createFacadeUniforms = (): FacadeUniforms => ({
  uHits: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, -99, 0, 0)) },
  uPower: { value: 1 },
  uBuildY: { value: 999 },
  uLitY: { value: 999 },
  uFailY: { value: 999 },
});

/** Discards everything above the rebuild line and lights a gold edge just under it. */
export function patchClip(mat: THREE.Material, u: FacadeUniforms, extra?: (s: Parameters<THREE.Material['onBeforeCompile']>[0]) => void, key = 'clip-v1'): void {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vClipY;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvClipY=(modelMatrix*vec4(transformed,1.)).y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vClipY;uniform float uBuildY;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(vClipY>uBuildY)discard;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif(uBuildY<95.)totalEmissiveRadiance+=vec3(3.,2.1,.8)*step(uBuildY-.5,vClipY);');
    extra?.(s);
  };
  mat.customProgramCacheKey = () => key;
}

export function createFacadeMaterial(u: FacadeUniforms): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xb4c0d2, metalness: 0.94, roughness: 0.27 });
  patchClip(mat, u, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj,vTan;')
      // vTan runs around the tower, in view space, so the flutes can bend the reflections
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj=position;vTan=(modelViewMatrix*vec4(-position.z,0.,position.x,0.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vObj,vTan;uniform float uPower,uLitY,uFailY;uniform vec4 uHits[5];
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ float fy=vObj.y/.85; float fade=1.-smoothstep(.25,.7,fwidth(fy));
  // each sunshade louver has a lit upper lip and a shadowed underside
  float lip=(1.-step(.13,fract(fy)))-step(.87,fract(fy));
  float col=atan(vObj.z,vObj.x)*40.; float cf=1.-smoothstep(1.2,2.8,fwidth(col));
  normal=normalize(normal+(viewMatrix*vec4(0.,1.,0.,0.)).xyz*lip*.75*fade+normalize(vTan+vec3(1e-5))*sin(col)*.2*cf); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ const float FLOOR=0.85; float fy=vObj.y/FLOOR; float fw=fwidth(fy);
  float f=fract(fy); float band=smoothstep(.30-fw,.30+fw,f)*(1.-smoothstep(.74-fw,.74+fw,f));
  band=mix(band,.44,smoothstep(.35,.9,fw));
  float ang=atan(vObj.z,vObj.x); float cell=floor(ang*14.);
  float lit=step(.55,h21(vec2(cell,floor(fy))));
  // individual panes: mullions, each office its own brightness and colour temperature
  float px=ang*42.; float pw=fwidth(px); float pane=mix(smoothstep(.04,.2,fract(px))*(1.-smoothstep(.8,.96,fract(px))),.76,smoothstep(.4,1.,min(pw,fwidth(ang*ang))));
  float office=h21(vec2(floor(px/2.),floor(fy)+17.));
  float bright=.35+.95*h21(vec2(floor(px/2.)+3.,floor(fy)));
  float cool=step(.62,office);
  float dmg=0.,crack=0.;
  for(int i=0;i<5;i++){ vec4 q=uHits[i]; if(q.w<=0.)continue;
    vec2 p=vec2(atan(sin(ang-q.x),cos(ang-q.x))*4.,vObj.y-q.y); float d=length(p);
    float n=abs(vn(p*.55+q.x*7.)-.5)+.22*abs(vn(p*1.9+3.)-.5);
    crack=max(crack,(1.-smoothstep(.0,.075,n))*(1.-smoothstep(3.,10.*q.w,d))*q.w);
    dmg=max(dmg,q.w*(1.-smoothstep(1.5,8.,d))); }
  float on=(1.-step(uLitY,vClipY))*(1.-step(uFailY,floor(fy)*FLOOR));
  // recessed dark glass with warm-gold (#FFD48A) and cool-white (#D8EAFF) offices
  vec3 glass=mix(vec3(1.,.66,.254),vec3(.687,.823,1.),cool);
  totalEmissiveRadiance+=glass*band*pane*mix(.012,bright,lit)*.85*uPower*(1.-.9*dmg)*on;
  diffuseColor.rgb*=mix(1.1,.12,band);
  // silver-white (#E6F0FF) floodlighting on the stainless sunshade ribbons
  vec3 silver=vec3(.72,.84,1.);
  float facing=abs(dot(normal,normalize(vViewPosition)));
  float flute=.72+.28*abs(cos(ang*8.));
  float shade=flute*(.3+.7*facing*facing);
  float ribbon=1.-band;
  // the brightest line is the outer lip of each sunshade
  float edge=mix((1.-smoothstep(.10-fw,.10+fw,f))*(1.-smoothstep(.3,.8,fw)),.1,smoothstep(.3,.8,fw));
  totalEmissiveRadiance+=silver*(.27*ribbon+.42*edge)*shade*uPower*(1.-.6*dmg)*on;
  // uplighters on the podium and every setback ledge
  float wash=.8*exp(-max(vObj.y-2.4,0.)/9.)*step(2.4,vObj.y);
  wash+=step(51.,vObj.y)*exp(-(vObj.y-51.)/4.)+step(61.5,vObj.y)*exp(-(vObj.y-61.5)/3.)+step(69.,vObj.y)*exp(-(vObj.y-69.)/2.)+step(72.4,vObj.y)*exp(-(vObj.y-72.4)/2.);
  totalEmissiveRadiance+=silver*wash*shade*.2*(1.-.6*band)*uPower*on;
  diffuseColor.rgb*=1.+.3*edge;
  float fres=pow(1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.),3.);
  totalEmissiveRadiance+=vec3(.34,.46,.68)*fres*.24*(1.-.5*band)*(.35+.65*uPower);
  totalEmissiveRadiance+=vec3(5.,1.35,.20)*crack; diffuseColor.rgb*=1.-.75*dmg; }`);
  }, 'facade-v4');
  return mat;
}

/**
 * Floodlit stainless steel: ledges, fluted ribs, crown and mast. The light follows the tower's power,
 * and surfaces turned away from the viewer fall off so the facets stay readable.
 */
export function createSteelMaterial(u: FacadeUniforms, glow: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xd6dfec, metalness: 0.92, roughness: 0.24 });
  patchClip(mat, u, (s) => {
    s.uniforms.uGlow = { value: glow };
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uPower,uGlow;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float facing=abs(dot(normal,normalize(vViewPosition)));
  totalEmissiveRadiance+=vec3(.72,.84,1.)*uGlow*(.22+.78*facing*facing)*(.05+.95*uPower); }`);
  }, 'steel-v1');
  return mat;
}
