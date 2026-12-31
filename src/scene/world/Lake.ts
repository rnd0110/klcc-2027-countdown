import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { QualityTier } from '../../core/types';
import { disposeTree, type FrameContext, type SceneModule } from '../types';

const SHADER = {
  name: 'Lake',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 } },
  vertexShader: `uniform mat4 textureMatrix;varying vec4 vUv;varying vec3 vW;void main(){vUv=textureMatrix*vec4(position,1.);vW=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse;uniform float uTime;varying vec4 vUv;varying vec3 vW;void main(){vec2 uv=vUv.xy/vUv.w;float r=sin(vW.z*1.9+uTime*1.3+sin(vW.x*.35)*2.)+.6*sin(vW.z*4.3-uTime*1.9+vW.x*.8);r+=.35*sin(vW.x*2.3+vW.z*9.1+uTime*2.6)*sin(vW.x*5.7-vW.z*3.3-uTime*1.7);vec2 o=vec2(.0016,.0060)*r;vec3 c=vec3(0.);float ws=0.;for(int i=-3;i<=3;i++){float w=1.-abs(float(i))/4.;c+=texture2D(tDiffuse,uv+o+vec2(0.,float(i)*.0045)).rgb*w;ws+=w;}c/=ws;vec3 V=normalize(cameraPosition-vW);float F=.04+.96*pow(1.-max(V.y,0.),5.);gl_FragColor=vec4(mix(vec3(.0025,.0035,.006),c,clamp(F,.0,.62)),1.);}`,
};

/**
 * Continuous obsidian ground under the lake, KLCC and the whole skyline, fading into the warm
 * horizon haze, so there is never open sky beneath the city.
 */
function ground(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(1600, 850);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vP;void main(){vP=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    fragmentShader: `varying vec3 vP;
      float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      void main(){
        vec3 c=vec3(.0028,.0036,.0062);
        float city=(1.-smoothstep(-45.,-25.,vP.z))*smoothstep(18.,34.,abs(vP.x)+max(0.,-vP.z-60.));
        vec2 cell=vP.xz/vec2(5.,7.),id=floor(cell),f=fract(cell)-.5;
        float dotA=(1.-smoothstep(.06,.16,length(f)))*step(.62,h21(id));
        dotA=mix(dotA,.014,clamp(fwidth(cell.y)*2.-.3,0.,1.));
        c+=mix(vec3(1.,.6,.22),vec3(.7,.8,1.),step(.85,h21(id+7.)))*dotA*.55*city;
        c+=vec3(.010,.006,.002)*city;
        c=mix(c,vec3(.052,.036,.019),smoothstep(-170.,-480.,vP.z));
        gl_FragColor=vec4(c,1.);
      }`,
  }));
  mesh.position.set(0, -0.45, -75);
  return mesh;
}

export class Lake implements SceneModule {
  readonly root = new THREE.Group();
  private reflector: Reflector;
  private fake = new THREE.Group();
  private size = new THREE.Vector2(1440, 900);
  private tier: QualityTier;

  constructor(camera: THREE.PerspectiveCamera, tier: QualityTier) {
    this.tier = tier;
    this.reflector = new Reflector(new THREE.PlaneGeometry(700, 300), {
      textureWidth: 512, textureHeight: 320, clipBias: 0.003, shader: SHADER,
    });
    this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.position.set(0, -0.4, 160);
    this.root.add(ground(), this.reflector);
    // Crowd and stage beams live on layer 1 and stay out of the mirror. The reflection camera is
    // cloned from the main camera on first use, so it must be configured right here.
    camera.layers.enable(1);
    this.reflector.getReflectionCamera(camera).layers.set(0);

    const water = new THREE.Mesh(new THREE.PlaneGeometry(700, 300), new THREE.MeshBasicMaterial({ color: 0x05070d }));
    water.rotation.x = -Math.PI / 2;
    water.position.copy(this.reflector.position);
    this.fake.add(water);
    const glow = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 vUv;void main(){float x=1.-abs(vUv.x*2.-1.);float a=x*x*vUv.y*(.7+.3*sin(vUv.y*90.));gl_FragColor=vec4(vec3(.22,.14,.05)*a,1.);}`,
    });
    for (const x of [-10.4, 10.4]) {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(9, 80), glow);
      q.rotation.x = -Math.PI / 2;
      q.position.set(x, -0.3, 50);
      this.fake.add(q);
    }
    this.root.add(this.fake);
    this.setQuality(tier);
  }

  resize(w: number, h: number): void {
    this.size.set(w, h);
    if (this.tier === 'high') this.reflector.getRenderTarget().setSize(Math.round(w / 2), Math.round(h / 2));
    else this.reflector.getRenderTarget().setSize(512, 320);
  }

  update(ctx: FrameContext): void {
    (this.reflector.material as THREE.ShaderMaterial).uniforms.uTime!.value = ctx.reducedMotion ? 0 : ctx.time % 3600;
  }

  setQuality(t: QualityTier): void {
    this.tier = t;
    this.reflector.visible = t !== 'low';
    this.fake.visible = t === 'low';
    this.resize(this.size.x, this.size.y);
  }

  dispose(): void {
    this.reflector.dispose();
    disposeTree(this.root);
  }
}
