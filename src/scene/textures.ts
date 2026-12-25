import * as THREE from 'three';

/** Procedural materials are painted once on the GPU, so nothing has to be downloaded. */
const LIB = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float seed;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; mat2 m=mat2(.8,.6,-.6,.8); for(int i=0;i<6;i++){ s+=a*noise(p); p=m*p*2.03+17.1; a*=.5; } return s; }
vec3 hex(int c){ return pow(vec3(float((c>>16)&255),float((c>>8)&255),float(c&255))/255.,vec3(2.2)); }
/** straight-sawn timber, grain along v */
vec3 timber(vec2 p, vec3 dark, vec3 mid, vec3 pale, float rings, float curl){
  p+=seed*3.17;
  float w=fbm(vec2(p.x*1.3,p.y*.35))*1.1+fbm(vec2(p.x*5.,p.y*.9))*.18;
  float r=fract((p.x+w)*rings); r=smoothstep(0.,.7,r)*(1.-smoothstep(.86,1.,r));
  float fibre=noise(vec2(p.x*260.,p.y*7.))*.6+noise(vec2(p.x*90.,p.y*3.))*.4;
  float pore=smoothstep(.72,.95,noise(vec2(p.x*330.,p.y*11.)));
  float figure=fbm(vec2(p.x*2.2+w,p.y*8.));
  vec3 c=mix(mid,pale,r*.55+fibre*.25);
  c=mix(c,dark,(1.-r)*.32+pore*.35);
  return c*(1.+curl*(figure-.5)*1.5);
}
/** burr walnut: tight swirls around knots */
vec3 burl(vec2 p, vec3 dark, vec3 mid, vec3 pale){
  p=p*3.1+seed*7.7;
  vec2 w=vec2(fbm(p+1.7),fbm(p+9.2)), r=vec2(fbm(p+2.8*w+vec2(1.7,9.2)),fbm(p+2.8*w+vec2(8.3,2.8)));
  float f=fbm(p+3.*r);
  float ring=.5+.5*sin((f*5.5+r.x*4.)*6.283);
  float speck=smoothstep(.6,.9,noise(p*26.+r*14.));
  vec3 c=mix(dark,mid,smoothstep(.22,.62,f)); c=mix(c,pale,smoothstep(.45,.8,r.y)*.75);
  c=mix(c,dark,ring*.3*smoothstep(.2,.6,w.x)); c=mix(c,dark,speck*.28);
  return c*(.93+.14*noise(p*70.));
}
float vein(vec2 p,float sharp){ vec2 w=vec2(fbm(p*1.1+3.1),fbm(p*1.1+7.7)); float n=fbm(p+2.2*w); return pow(1.-abs(2.*n-1.),sharp); }
`;

export type Paint = 'burl' | 'ebony' | 'boxwood' | 'rosewood' | 'walnut' | 'carrara' | 'nero' | 'statuario' | 'obsidian' | 'slate' | 'frost' | 'smoke' | 'bronze' | 'velvet' | 'floor' | 'wall' | 'brushed';

const PAINT: Record<Paint, string> = {
  burl: `gl_FragColor.rgb=burl(vUv*1.25,hex(0x5a3318),hex(0xa8713c),hex(0xd6a566));`,
  ebony: `gl_FragColor.rgb=timber(vUv*vec2(1.5,1.),hex(0x1c100a),hex(0x3a2417),hex(0x57381f),9.,.5);`,
  boxwood: `gl_FragColor.rgb=timber(vUv*vec2(.8,.6),hex(0xa87840),hex(0xd8b27a),hex(0xeed5a6),9.,.16);`,
  rosewood: `gl_FragColor.rgb=timber(vUv*vec2(.6,.6),hex(0x120605),hex(0x37140d),hex(0x5b2616),8.,.35);`,
  walnut: `gl_FragColor.rgb=timber(vUv*vec2(1.6,1.),hex(0x25140b),hex(0x4d2e1a),hex(0x74492a),8.,.45);`,
  carrara: `vec2 p=vUv*3.+seed; float a=vein(p,9.),b=vein(p*2.3+4.,14.); float cl=fbm(p*.9);
    vec3 c=mix(hex(0xe9e7e2),hex(0xc3c5c5),cl*.95); c=mix(c,hex(0x73787c),a*.72); c=mix(c,hex(0x666b70),b*.4); gl_FragColor.rgb=c;`,
  statuario: `vec2 p=vUv*vec2(1.6,1.6)+seed; float a=vein(p*1.2,16.); vec3 c=mix(hex(0xf4f1ea),hex(0xdedcd6),fbm(p*2.)*.7); gl_FragColor.rgb=mix(c,hex(0x85847f),a*.6);`,
  nero: `vec2 p=vUv*3.2+seed; float a=vein(p,26.),b=vein(p*2.7+2.,34.); vec3 c=mix(hex(0x24262a),hex(0x34363b),fbm(p*2.)); c=mix(c,hex(0xc9c4ba),a*.55*smoothstep(.42,.62,fbm(p*.8+5.))); gl_FragColor.rgb=mix(c,hex(0x9a968e),b*.24);`,
  obsidian: `vec2 p=vUv*1.8+seed; float a=vein(p*1.3,40.); vec3 c=mix(hex(0x101116),hex(0x26272f),fbm(p*2.4)); gl_FragColor.rgb=mix(c,hex(0x7d7264),a*.35);`,
  slate: `vec2 p=vUv*6.+seed; float n=fbm(p)*.6+fbm(p*vec2(5.,1.2))*.4; gl_FragColor.rgb=mix(hex(0x2b2f33),hex(0x52575b),n)*(.9+.2*noise(p*60.));`,
  frost: `vec2 p=vUv*3.+seed; float n=fbm(p+fbm(p*2.)); gl_FragColor.rgb=mix(hex(0x9fadac),hex(0xeaece7),smoothstep(.25,.75,n))*(.97+.06*noise(p*90.));`,
  smoke: `vec2 p=vUv*2.6+seed; float n=fbm(p+2.*vec2(fbm(p+1.),fbm(p+5.))); gl_FragColor.rgb=mix(hex(0x1c1612),hex(0x53422f),smoothstep(.3,.8,n));`,
  bronze: `vec2 p=vUv*vec2(2.,2.)+seed; gl_FragColor.rgb=mix(hex(0x1a1512),hex(0x322a22),fbm(p*2.))*(.92+.16*noise(p*vec2(240.,5.)));`,
  velvet: `vec2 p=vUv*8.; float n=fbm(p)*.5+noise(p*50.)*.5; gl_FragColor.rgb=mix(vec3(.55),vec3(1.),n);`,
  brushed: `float n=noise(vec2(vUv.x*700.,vUv.y*6.))*.6+noise(vec2(vUv.x*260.,vUv.y*3.))*.4; gl_FragColor.rgb=vec3(.78+.22*n);`,
  // herringbone parquet under a pool of light, seen from above the table
  floor: `vec2 p=(vUv-.5)*62.; float L=5.,W=1.; vec2 q=mat2(.7071,-.7071,.7071,.7071)*p/W; vec2 g=floor(q); float k=mod(g.x-g.y,2.*L);
    bool h=k<L; vec2 o=h?vec2(g.x-k,g.y):vec2(g.x,g.y-(2.*L-1.-k)); vec2 l=h?vec2(q.y-g.y,(q.x-o.x)/L):vec2(q.x-g.x,(q.y-o.y)/L);
    float id=hash(o+3.3); vec3 c=timber(vec2(l.x*.16+id*9.,l.y*.9+id*5.),hex(0x21130b),hex(0x4a2d1a),hex(0x6b4427),7.,.5)*(.65+.6*id);
    float e=min(min(l.x,1.-l.x),min(l.y,1.-l.y)*L); c*=smoothstep(0.,.07,e)*.6+.4;
    float d=length(p);
    if(d<21.){ float a=atan(p.y,p.x); float band=smoothstep(20.2,20.,d)*smoothstep(18.6,18.8,d); float band2=smoothstep(17.9,17.8,d)*smoothstep(17.5,17.6,d);
      vec3 rug=hex(0x2b1512)*(.7+.6*fbm(p*3.)); float m=sin(a*36.)*sin(d*2.4); rug=mix(rug,hex(0x4b2a1c),smoothstep(.2,.7,m)*.35); rug=mix(rug,hex(0x8a6a3e),(band*.35+band2*.5)); c=mix(rug,c,smoothstep(20.6,21.,d)); }
    gl_FragColor.rgb=c*(.10+.95*exp(-d*d/620.));`,
  // panelled gallery wall, painted slightly out of focus; u wraps the room, v runs floor to ceiling
  wall: `float n=10.; float x=vUv.x*n, id=floor(x), u=fract(x)-.5, y=vUv.y; float bay=mod(id,2.);
    vec3 base=wallA*(.7+.6*fbm(vec2(vUv.x*90.,y*5.)));
    float s=.012;
    #define BOX(cx,cy,hx,hy,w) (smoothstep(w,0.,max(abs(u-(cx))-(hx),(abs(y-(cy))-(hy))*1.9)))
    float dado=smoothstep(.30-s,.30,y)*smoothstep(.325+s,.325,y), base0=smoothstep(.08+s,.08,y), cor=smoothstep(.93,.95,y);
    float low=BOX(0.,.19,.40,.075,s)-BOX(0.,.19,.375,.062,s), up=BOX(0.,.62,.42,.265,s)-BOX(0.,.62,.395,.252,s);
    vec3 c=base; c=mix(c,base*1.9,dado*.8+(low+up)*.55); c=mix(c,base*.5,base0*.6); c=mix(c,base*1.6,cor*.6);
    float pil=smoothstep(.455,.475,abs(u)); c=mix(c,base*1.35,pil*.6);
    // light falling from the picture lamps and sconces
    float lamp=exp(-pow(u/.22,2.))*exp(-pow((y-.66)/.2,2.)); float sc=exp(-pow((abs(u)-.5)/.1,2.))*exp(-pow((y-.62)/.16,2.));
    vec3 lit=lampC*(lamp*(bay<.5?1.5:.5)+sc*1.1+.10);
    c*=lit*2.;
    if(bay<.5){ float fr=BOX(0.,.62,.27,.155,.01), im=BOX(0.,.62,.235,.133,.008);
      vec2 a=vec2(u*4.+id*7.,y*7.+id*3.); vec3 art=mix(hex(0x2a2320),hex(0x8c7a5c),smoothstep(.35,.7,fbm(a*1.2+fbm(a*2.)))); art=mix(art,artC,smoothstep(.5,.62,fbm(a*.8+id*5.))*.8);
      float lip=BOX(0.,.62,.247,.142,.004)-BOX(0.,.62,.238,.1355,.004); c=mix(c,hex(0x8a6a38)*(.16+lamp*.62)*(.8+.4*noise(vec2(u*160.,y*90.))),fr); c=mix(c,hex(0xe0bd7a)*(.2+lamp*.8),max(lip,0.)); c=mix(c,art*(.12+lamp*.95),im);
      float bar=BOX(0.,.80,.10,.006,.008); c=mix(c,vec3(1.,.8,.5)*2.4,bar); }
    else { float niche=BOX(0.,.6,.2,.2,.012); vec3 v=hex(0x8a7a62)*.35*(.4+1.3*exp(-pow((y-.74)/.1,2.))); c=mix(c,v*lampC,niche*.9);
      float k=clamp((y-.45)/.235,0.,1.), r=.020+.050*pow(max(0.,sin(3.1416*clamp(.07+.93*pow(k,.86),0.,1.))),.75)*(1.-.18*k)+.010*smoothstep(.9,1.,k)+.006*smoothstep(.06,0.,k), nx=u/r;
      float vase=smoothstep(.004,-.004,abs(u)-r)*smoothstep(.446,.452,y)*smoothstep(.689,.683,y);
      float shade=.10+.62*pow(clamp(.62-.62*nx,0.,1.),1.5)+.16*exp(-pow((nx+.42)/.16,2.))*smoothstep(.2,.7,k);
      c*=1.-.55*exp(-pow((u-.035)/.07,2.))*smoothstep(.46,.44,y)*smoothstep(.405,.43,y);
      c=mix(c,vaseC*shade*(.55+.6*k),vase);
      float plinth=BOX(0.,.425,.075,.018,.006); c=mix(c,base*1.5*(.5+smoothstep(.41,.44,y)),plinth*.8); }
    float glow=exp(-(pow((abs(u)-.5)/.022,2.)+pow((y-.66)/.03,2.))); c+=vec3(1.,.72,.4)*glow*2.2;
    c*=mix(.35,1.,smoothstep(0.,.35,y))*mix(1.,.3,smoothstep(.8,1.,y));
    gl_FragColor.rgb=c*1.7;`,
};

const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

export class TextureStudio {
  private cache = new Map<string, THREE.Texture>();
  constructor(private r: THREE.WebGLRenderer, private scale = 1) {}

  paint(kind: Paint, w = 1024, h = w, seed = 1, uniforms: Record<string, THREE.Color> = {}, repeat = 1): THREE.Texture {
    const key = [kind, w, h, seed, repeat, ...Object.values(uniforms).map((c) => c.getHexString())].join();
    const hit = this.cache.get(key);
    if (hit) return hit;
    w = Math.round(w * this.scale); h = Math.round(h * this.scale);
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping, colorSpace: THREE.SRGBColorSpace, anisotropy: Math.min(8, this.r.capabilities.getMaxAnisotropy()) });
    const u: Record<string, THREE.IUniform> = { seed: { value: seed } };
    let decl = '';
    for (const [k, c] of Object.entries(uniforms)) { u[k] = { value: c }; decl += `uniform vec3 ${k};\n`; }
    const mat = new THREE.ShaderMaterial({
      uniforms: u, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: LIB + decl + `void main(){ gl_FragColor=vec4(0.,0.,0.,1.); ${PAINT[kind]} }`,
    });
    quad.material = mat;
    rt.texture.repeat.setScalar(repeat);
    const old = this.r.getRenderTarget();
    this.r.setRenderTarget(rt);
    this.r.render(quad, cam);
    this.r.setRenderTarget(old);
    mat.dispose();
    this.cache.set(key, rt.texture);
    return rt.texture;
  }
}

/** Soft radial sprite used for contact shadows. */
export function blobTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,.95)'); gr.addColorStop(0.45, 'rgba(0,0,0,.72)'); gr.addColorStop(0.72, 'rgba(0,0,0,.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
