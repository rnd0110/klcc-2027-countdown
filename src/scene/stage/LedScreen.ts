import * as THREE from 'three';
import { FASCIA, SCREEN, WING } from './layout';

const BARS = 48;
/**
 * Centre height of the centre wall. The video layer always draws over WebGL, so its bottom edge
 * must clear the tallest raised arm on a beat (about 3.8) by two units.
 */
export const SCREEN_Y = SCREEN.y;

export interface LedShow {
  pair: readonly [THREE.Color, THREE.Color];
  /** 0 before midnight, 1 at full festival. */
  energy: number;
  /** The rig's rate-limited strobe envelope. */
  blind: number;
}

const VERT = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

/** Wing IMAG content: EQ bars, rings and waves from the hub, LED pixel grid. */
const WING_FRAG = `uniform sampler2D uData;uniform float uTime,uBeat,uBass,uEnergy,uBlind,uSide;uniform vec3 uA,uB;varying vec2 vUv;
void main(){
  vec2 uv=vec2(uSide>0.?1.-vUv.x:vUv.x,vUv.y);
  float n=26.,i=floor(uv.x*n);vec4 d=texture2D(uData,vec2((floor(i/n*${BARS}.)+.5)/${BARS}.,.5));
  float gap=step(.16,fract(uv.x*n))*step(fract(uv.x*n),.84);
  vec3 c=vec3(.004,.004,.008);
  float h=d.r*(.42+.3*uEnergy);
  c+=mix(uA,uB,clamp(uv.y/max(h,.01),0.,1.))*gap*step(uv.y,h)*(.35+.75*uEnergy);
  c+=mix(uB,vec3(1.),.4)*gap*step(abs(uv.y-d.g*(.42+.3*uEnergy)-.02),.008);
  vec2 q=(vUv-vec2(.5,.6))*vec2(13./8.5,1.);float r=length(q);
  float ring=pow(max(0.,sin(r*26.-uTime*(3.+4.*uEnergy))),12.);
  c+=mix(uA,uB,step(.5,fract(r*2.-uTime*.3)))*ring*(.12+.75*uBeat*uEnergy+.1*uBeat)*(1.-smoothstep(.3,.95,r));
  float ang=atan(q.y,q.x);
  float ray=pow(max(0.,cos(ang*9.+uTime*1.4*uSide)),18.)*smoothstep(.12,.4,r);
  c+=uB*ray*uEnergy*(.1+.5*uBass)*(1.-smoothstep(.4,1.,r));
  float wave=exp(-abs(vUv.y-.6-.2*sin(vUv.x*9.+uTime*3.)*(.3+uBass))*55.);
  c+=mix(uA,vec3(1.),.25)*wave*(.15+.55*uEnergy);
  c+=uA*exp(-r*r*40.)*(.25+1.3*uBeat);
  // the warm strobe shares the rig's limiter
  c+=vec3(1.,.72,.42)*uBlind*.55;
  vec2 px=fract(vUv*vec2(156.,102.))-.5;
  float fine=clamp(fwidth(vUv.x*156.)*1.5-.4,0.,1.);
  c*=mix(1.-smoothstep(.3,.62,length(px))*.55,.86,fine);
  gl_FragColor=vec4(c,1.);
}`;

/** Header fascia: kinetic light bars either side of the lit festival name. */
const FASCIA_FRAG = `uniform sampler2D uText;uniform float uTime,uBeat,uEnergy,uBlind;uniform vec3 uA,uB;varying vec2 vUv;
void main(){
  float x=vUv.x*2.-1.;
  float cell=abs(x)*46.;
  float bar=step(.2,fract(cell))*step(fract(cell),.8);
  float chase=pow(max(0.,cos(floor(cell)*.55-uTime*(3.+7.*uEnergy))),6.);
  float tall=step(abs(vUv.y-.5),.12+.3*chase*(.4+.6*uBeat));
  float outside=smoothstep(.34,.37,abs(x));
  vec3 c=vec3(.004,.004,.007);
  c+=mix(uA,uB,step(.5,fract(floor(cell)/8.)))*bar*tall*outside*(.12+chase*(.5+.8*uEnergy)+.3*uBeat);
  float t=texture2D(uText,vec2((x/.34)*.5+.5,vUv.y)).a*(1.-outside);
  c+=mix(vec3(1.,.78,.4),uA,.25*uEnergy)*t*(.75+.9*uBeat+.5*uBlind);
  c+=uB*(step(vUv.y,.07)+step(.93,vUv.y))*(.35+.6*uBeat);
  gl_FragColor=vec4(c,1.);
}`;

/** The centre wall, the two angled wing screens and the header fascia. */
export class LedScreen {
  readonly root = new THREE.Group();
  private data = new Uint8Array(BARS * 4);
  private tex: THREE.DataTexture;
  private banner: THREE.CanvasTexture;
  private canvas = document.createElement('canvas');
  private bannerMesh: THREE.Mesh;
  private levels = new Float32Array(BARS);
  private peaks = new Float32Array(BARS);
  private text = '';
  private year = '2027';
  private fascia: THREE.ShaderMaterial;
  private shared = {
    uTime: { value: 0 }, uBeat: { value: 0 }, uBass: { value: 0 }, uEnergy: { value: 0 }, uBlind: { value: 0 },
    uA: { value: new THREE.Color(1, 0.72, 0.28) }, uB: { value: new THREE.Color(0.16, 0.82, 1) },
  };

  constructor() {
    this.tex = new THREE.DataTexture(this.data, BARS, 1);
    this.tex.needsUpdate = true;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h), new THREE.ShaderMaterial({
      uniforms: { uData: { value: this.tex }, ...this.shared },
      vertexShader: VERT,
      fragmentShader: `uniform sampler2D uData;uniform float uBeat,uEnergy;uniform vec3 uA,uB;varying vec2 vUv;void main(){float n=${BARS}.;float i=floor(vUv.x*n);vec4 d=texture2D(uData,vec2((i+.5)/n,.5));float h=d.r*.86,p=d.g*.86;float g=step(.18,fract(vUv.x*n))*step(fract(vUv.x*n),.82);vec3 c=vec3(.004,.004,.007);vec3 bar=mix(vec3(.21,.11,.024),vec3(.93,.8,.46),vUv.y)*1.6;bar=mix(bar,mix(uA,uB,vUv.y)*(.9+.4*uBeat),uEnergy);c=mix(c,bar,g*step(vUv.y,h));c=mix(c,vec3(.66,.7,.78),g*step(abs(vUv.y-p-.02),.008));gl_FragColor=vec4(c*(.82+.18*step(.3,fract(vUv.y*60.))),1.);}`,
    }));
    screen.position.set(0, SCREEN_Y, SCREEN.z);
    this.canvas.width = 1024;
    this.canvas.height = 128;
    this.banner = new THREE.CanvasTexture(this.canvas);
    this.banner.colorSpace = THREE.SRGBColorSpace;
    this.bannerMesh = new THREE.Mesh(new THREE.PlaneGeometry(20, 2.5), new THREE.MeshBasicMaterial({ map: this.banner, transparent: true, depthWrite: false }));
    this.bannerMesh.position.set(0, SCREEN_Y + 3.6, SCREEN.z + 0.05);
    this.root.add(screen, this.bannerMesh);

    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.PlaneGeometry(WING.w, WING.h), new THREE.ShaderMaterial({
        uniforms: { uData: { value: this.tex }, uSide: { value: side }, ...this.shared },
        vertexShader: VERT, fragmentShader: WING_FRAG,
      }));
      wing.position.set(side * WING.x, WING.y, WING.z);
      wing.rotation.y = -side * WING.yaw;
      this.root.add(wing);
    }

    this.fascia = new THREE.ShaderMaterial({
      uniforms: { uText: { value: fasciaText(this.year) }, ...this.shared },
      vertexShader: VERT, fragmentShader: FASCIA_FRAG,
    });
    const fascia = new THREE.Mesh(new THREE.PlaneGeometry(FASCIA.w, FASCIA.h), this.fascia);
    fascia.position.set(0, FASCIA.y, FASCIA.z);
    this.root.add(fascia);
  }
  setBannerText(t: string): void {
    this.text = t;
    const year = t.match(/20\d\d/)?.[0];
    if (year && year !== this.year) {
      this.year = year;
      const uniform = this.fascia.uniforms.uText!;
      (uniform.value as THREE.Texture).dispose();
      uniform.value = fasciaText(year);
    }
    const draw = () => {
      const g = this.canvas.getContext('2d');
      if (!g || this.text !== t) return;
      g.clearRect(0, 0, 1024, 128);
      g.font = "500 76px 'Cormorant Variable', 'Noto Serif TC Variable', serif";
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#f7e7b4';
      g.letterSpacing = '8px';
      g.fillText(t, 512, 68, 990);
      this.banner.needsUpdate = true;
    };
    void document.fonts.load("500 96px 'Cormorant Variable'", t).then(draw, draw);
    void document.fonts.load("500 96px 'Noto Serif TC Variable'", t).then(draw, draw);
  }

  setBannerVisible(v: boolean): void { this.bannerMesh.visible = v; }

  /** `fft` is byte frequency data, or null to use the synthetic envelope. */
  update(time: number, dt: number, bands: { bass: number; mid: number; high: number; beat: number }, fft: Uint8Array | null, show: LedShow, still: boolean): void {
    const u = this.shared;
    u.uTime.value = still ? 0 : time % 3600;
    u.uBeat.value = still ? 0 : bands.beat;
    u.uBass.value = still ? 0 : bands.bass;
    u.uEnergy.value = show.energy;
    u.uBlind.value = show.blind;
    u.uA.value.copy(show.pair[0]);
    u.uB.value.copy(show.pair[1]);
    for (let i = 0; i < BARS; i++) {
      // low bars on the left follow the kick, the middle the synths, the right the hats
      const energy = i < 14 ? bands.bass : i < 34 ? bands.mid : bands.high;
      const synth = 0.08 + energy * (0.4 + 0.45 * Math.abs(Math.sin(i * 0.53 + time * 1.9))) + 0.1 * Math.abs(Math.sin(i * 1.7 - time * 3.1));
      const real = fft ? (fft[Math.floor((i / BARS) * fft.length * 0.8)] ?? 0) / 255 : 0;
      const target = Math.min(1, fft ? Math.max(real, 0.05) : synth);
      this.levels[i] = Math.max(target, this.levels[i]! - dt * 2.4);
      this.peaks[i] = Math.max(this.levels[i]!, this.peaks[i]! - dt * 0.45);
      this.data[i * 4] = this.levels[i]! * 255;
      this.data[i * 4 + 1] = this.peaks[i]! * 255;
      this.data[i * 4 + 3] = 255;
    }
    this.tex.needsUpdate = true;
  }
}

/** 34 × 1.6 fascia, of which the middle 34% carries the lettering. */
function fasciaText(year: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 144;
  const tex = new THREE.CanvasTexture(canvas);
  const draw = () => {
    const g = canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, 1024, 144);
    g.font = "600 104px 'Jost Variable', sans-serif";
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText(`KLCC ${year} LIVE`, 512, 78, 990);
    tex.needsUpdate = true;
  };
  void document.fonts.load("600 104px 'Jost Variable'").then(draw, draw);
  return tex;
}
