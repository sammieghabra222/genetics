export const COMMON = /* glsl */ `
precision highp float;
uniform vec4 uVP;            // 2/W, 2/H, centre offset px
uniform vec2 uShOff; uniform float uShadow; uniform vec3 uShCol;
uniform vec4 uWave;          // amplitude, time, energy, view width
vec4 proj(vec3 p){
  p.xy *= 1. + p.z*.00035;
  float z = p.z;
  if(uShadow>.5){ p.xy += uShOff; z = -2300.; }
  return vec4((p.xy+uVP.zw)*uVP.xy, clamp(-z*.0004,-.99,.99), 1.);
}
float strandY(float x){
  float t=uWave.y;
  return uWave.x*(sin(x*.0042+t*.5)+.5*sin(x*.0091-t*.37+1.3))
    + uWave.z*22.*sin(x*.019-t*13.)*cos(clamp(x/uWave.w,-.5,.5)*3.14159);
}`;

export const NOISE = /* glsl */ `
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
const vec3 LIGHT = vec3(-.42,.62,.66);
vec3 dyeShade(vec3 c, float l){           // matte wool: deep, warm-shifted shade to a soft lit tone, never white
  vec3 lo = c*mix(vec3(.60,.50,.66),c,.35);
  vec3 hi = mix(c, vec3(1.,.985,.95), .2);
  return l<.62 ? mix(lo,c,smoothstep(-.12,.6,l)) : mix(c,hi,smoothstep(.6,1.,l));
}`;

// ---- Yarn: instanced tube segments whose centre line lives in a float texture ------------------------------
export const YARN_V = COMMON + /* glsl */ `
uniform sampler2D uPath; uniform sampler2D uXf;
uniform int uW; uniform int uBase; uniform float uShell; uniform float uLobe; uniform float uXform; uniform float uPly; uniform float uSkip;
out vec3 vN; out vec3 vB; out float vAng; out float vTw; out float vAl; out float vRad; out vec3 vAux;
vec4 tx(int i,int k){ i=max(i,0)*3+k; return texelFetch(uPath, ivec2(i%uW,i/uW),0); }
vec3 xf(vec3 p, vec4 a, vec4 b){
  float k=(b.z-p.y)/max(1.,2.*b.z);
  p.x+=b.x*k*k; p.y-=b.y*k;
  float c=cos(a.w), s=sin(a.w);
  p.xy=mat2(c,s,-s,c)*p.xy;
  return vec3(a.xy,0.)+p*a.z;
}
void main(){
  int i=gl_InstanceID+uBase+int(position.x);
  vec4 P=tx(i,0), N0=tx(i,1), A=tx(i,2);
  vec3 a=tx(i-1,0).xyz, b=tx(i+1,0).xyz, p=P.xyz, n=N0.xyz; float r=P.w;
  if(uXform>.5){
    vec4 m0=texelFetch(uXf,ivec2(int(A.y),0),0), m1=texelFetch(uXf,ivec2(int(A.y),1),0);
    p=xf(p,m0,m1); a=xf(a,m0,m1); b=xf(b,m0,m1); r*=m0.z;
    float c=cos(m0.w), s=sin(m0.w); n.xy=mat2(c,s,-s,c)*n.xy;
  }
  vec3 T=normalize(b-a+vec3(1e-5,0,0));
  n=normalize(n-T*dot(n,T)+vec3(0,0,1e-6)); vec3 B=cross(T,n);
  float ph=position.y-N0.w, c=abs(cos(ph)), s=sin(ph);
  float rho=mix(1., .46*c+sqrt(max(0.,.2916-.2116*s*s)), uLobe*uPly*(1.-.6*max(0.,A.z)));
  float R=r*rho*(1.+uShell*.2)+uShell*min(1.6,r*.25);
  if(r<.01 || (uXform>.5 && abs(mod(A.y,24.)-uSkip)<.5)) R=0.;
  vN=n; vB=B; vAng=position.y; vTw=N0.w; vAl=A.w; vRad=r; vAux=vec3(A.x, uXform>.5?mod(A.y,24.)+(A.y>=48.?100.:0.):A.y, A.z);
  gl_Position=proj(p+R*(cos(position.y)*n+sin(position.y)*B));
}`;

export const YARN_F = COMMON + NOISE + /* glsl */ `
uniform sampler2D uBands; uniform float uRows; uniform float uShell; uniform float uLobe; uniform float uDim; uniform float uPlyTint;
in vec3 vN; in vec3 vB; in float vAng; in float vTw; in float vAl; in float vRad; in vec3 vAux;
out vec4 o;
void main(){
  if(uShadow>.5){ o=vec4(uShCol,1.); return; }
  float ph=vAng-vTw; vec2 d=vec2(cos(ph),sin(ph)); vec2 n2=d; float side=d.x>=0.?1.:-1.; float crease=1.;
  vec3 n0=normalize(cos(vAng)*vN+sin(vAng)*vB);
  if(uLobe>.5){ float c=abs(d.x); float rho=.46*c+sqrt(max(0.,.2916-.2116*d.y*d.y));
    n2=normalize(d*rho-vec2(side*.46,0.)); crease=smoothstep(.0,.42,c); }
  float psi=atan(n2.y,n2.x*side);
  float fine=smoothstep(3.5,10.,vRad);
  // fibres lie at an angle across each ply
  vec2 fc=vec2(psi*2.6+vAl*1.15, vAl*.42-psi*.5);
  float f1=vn(fc*vec2(1.25,.45)+side*17.), f2=vn(fc*vec2(2.9,.6)+side*31.), f3=vn(fc*vec2(5.6,.8)+side*47.);
  float fib=((f1-.5)*.9+(f2-.5)*1.1*smoothstep(5.,12.,vRad)+(f3-.5)*.9*smoothstep(10.,20.,vRad))*fine;
  n2=normalize(n2+vec2(-n2.y,n2.x)*fib*.8);
  float ct=cos(vTw), st=sin(vTw);
  vec2 nr=vec2(ct*n2.x-st*n2.y, st*n2.x+ct*n2.y);
  vec3 n=normalize(nr.x*vN+nr.y*vB);
  vec3 col = vAux.y>99. ? vec3(.21,.13,.32) : texture(uBands, vec2(clamp(vAux.x,0.,1.),(vAux.y+.5)/uRows)).rgb;
  if(uPlyTint>.5 && vAux.z<0.) col=mix(col,vec3(1.),.34);
  float l=clamp((dot(n,normalize(LIGHT))+.42)/1.42,0.,1.);
  float out_=dot(n,vN);
  float ao=mix(1., .42+.58*smoothstep(-.15,.75,out_), max(0.,vAux.z));
  ao*=mix(.52,1.,crease);
  l*=ao; l+=fib*.36;
  float rim=pow(1.-clamp(n.z,0.,1.),2.4);
  vec3 c=dyeShade(col, clamp(l,0.,1.));
  c=mix(c, mix(col,vec3(1.),.35), rim*.3*smoothstep(.2,.7,l));
  if(uShell>.5){
    // stray hairs: thin across the yarn's length, starting at its outline and thinning outwards
    float hair=vn(vec2(vAl*7.+vAng*1.6, vAng*1.7+vAl*.6)), h2=vn(vec2(vAl*4.3-vAng*2.1, vAng*1.3+9.));
    float e=1.-abs(n0.z);
    float a=(smoothstep(.56,.8,hair)+.7*smoothstep(.6,.85,h2))*smoothstep(.12,.42,e)*(1.-smoothstep(.42,.9,e))*.34*smoothstep(4.,9.,vRad);
    if(a<.01) discard;
    o=vec4(mix(c,mix(col,vec3(1.),.3),.55),a); return;
  }
  o=vec4(c,1.);
}`;

// ---- Knitted sleeves ---------------------------------------------------------------------------------------
export const SLEEVE_V = COMMON + /* glsl */ `
in vec4 a0;  // x0, x1, radius, y offset
in vec4 a1;  // rgb, kind (0 sleeve, 1 slim, 2 pale exon)
in vec4 a2;  // knit phase px, direction, hover, stitch px
out float vX; out float vAng; out vec3 vCol; out vec4 vK; out float vE; out float vR; out float vTilt;
void main(){
  float w=a0.y-a0.x, rc=min(a0.z*.5, w*.5), l=position.x; // the first and last six rows are the rounded cuff
  float rows=ROWS., i=floor(l*rows+.5), j=min(i,rows-i), sd=i<rows*.5?-1.:1., e=rc, k=1., x; vTilt=0.;
  if(j<5.5){ float th=max(0.,j-1.)*.314159; e=rc*(1.-cos(th)); k=j<.5?0.:.66+.34*sin(th); vTilt=sd*cos(th); }
  x = j<5.5 ? (i<rows*.5 ? a0.x+e : a0.y-e) : mix(a0.x+rc,a0.y-rc,(i-6.)/(rows-12.));
  float slope=(strandY(x+2.)-strandY(x-2.))*.25;
  float R=a0.z*k*(1.+a2.z*.1);
  vec3 p=vec3(x, strandY(x)+a0.w, 0.)+R*vec3(-slope*cos(position.y),cos(position.y),sin(position.y));
  vX=x-a0.x+a2.x; vAng=position.y; vCol=a1.rgb; vK=vec4(a1.w,a2.y,a2.z,a2.w); vE=min(x-a0.x,a0.y-x); vR=a0.z;
  gl_Position=proj(p);
}`;
export const SLEEVE_F = COMMON + NOISE + /* glsl */ `
in float vX; in float vAng; in vec3 vCol; in vec4 vK; in float vE; in float vR; in float vTilt;
out vec4 o;
void main(){
  if(uShadow>.5){ o=vec4(uShCol,1.); return; }
  float st=vK.w, cols=8.;
  float u=vX/st, cx=fract(vAng/6.28318*cols*1.+.25)-.5; // column of stitches
  float ax=abs(cx)*2.;
  float hh=fract(u*vK.y*1.+0.)-0.; float row=u*vK.y+ax*.62; float h=fract(row);
  float leg=sin(3.14159*h);
  float body=pow(max(leg,0.),.55)*(1.-smoothstep(.72,1.,ax)*.55)*(.62+.38*smoothstep(.0,.3,ax));
  float lod=smoothstep(3.5,7.5,st);
  float fib=(vn(vec2(vX*.55+ax*6.,vAng*9.))-.5)*lod;
  vec3 n=normalize(vec3(vTilt*.8,cos(vAng),sin(vAng)));
  n=normalize(n+vec3(cos(3.14159*h)*-.45*vK.y,0.,0.)*lod);
  float l=clamp((dot(n,normalize(LIGHT))+.42)/1.42,0.,1.);
  l*=mix(.9,.5+.5*body,lod);
  float cuff=smoothstep(st*1.25+1.,st*1.25-1.,vE)*step(st*3.4,vR*4.)*lod;
  vec3 col=vCol;
  if(vK.x>1.5) col=mix(col,vec3(1.,.985,.94),.55);
  else if(vK.x>.5) col=mix(col,vec3(1.,.985,.94),.18);
  l*=1.-cuff*.16;
  l+=fib*.22+vK.z*.1;
  o=vec4(dyeShade(col,clamp(l,0.,1.)),1.);
}`;

// ---- Beads: soft pill impostors with printed letters -------------------------------------------------------
export const BEAD_V = COMMON + /* glsl */ `
in vec4 b0;  // centre xyz, half width
in vec4 b1;  // half height, colour index, glyph alpha, kind (0 bead, 1 highlight column, 2 loading)
in vec4 b2;  // brightness, alpha, rotation, which end meets its partner (+1 up, -1 down)
out vec2 vP; flat out vec4 vB; flat out vec4 vC; flat out vec2 vH;
void main(){
  vec2 h=vec2(b0.w,b1.x); vec2 q=position.xy*(h+1.5);
  vP=q; vH=h; vB=b1; vC=b2;
  float c=cos(b2.z), s=sin(b2.z);
  gl_Position=proj(vec3(b0.xy+mat2(c,s,-s,c)*q, b0.z));
}`;
export const BEAD_F = COMMON + NOISE + /* glsl */ `
uniform sampler2D uAtlas; uniform vec3 uCol[5];
in vec2 vP; flat in vec4 vB; flat in vec4 vC; flat in vec2 vH;
out vec4 o;
void main(){
  float g=min(vH.x*1.62, vH.y*1.5); vec2 uv=vP/g+.5, gx=dFdx(uv), gy=dFdy(uv); // before any branch, or edges pick the wrong mip
  float r=min(vH.x,vH.y); r=min(r, max(5.,vH.x));
  float rr = vB.w>.5&&vB.w<1.5 ? min(18.,vH.x) : r;
  vec2 q=vP-clamp(vP,-(vH-rr),vH-rr);
  float sd=length(q)-rr;
  float a=clamp(.5-sd,0.,1.)*vC.y;
  if(a<.01) discard;
  if(uShadow>.5){ if(vB.w>.5&&vB.w<1.5) discard; o=vec4(uShCol,a); return; }
  if(vB.w>.5&&vB.w<1.5){ o=vec4(1.,.965,.913,a*.16); return; }
  vec3 col=uCol[int(vB.y+.5)];
  vec2 e=q/rr; float nz=sqrt(max(0.,1.-dot(e,e)));
  vec3 n=normalize(vec3(e*1.05,nz+.12));
  float l=clamp((dot(n,normalize(LIGHT))+.5)/1.5,0.,1.);
  l=l*.92+.1;
  float seam=smoothstep(0.,7.,vH.y-vP.y*vC.w); l*=mix(.74,1.,seam);
  vec3 c=dyeShade(col,clamp(l*vC.x,0.,1.));
  float sheen=smoothstep(.93,1.,dot(n,normalize(vec3(-.36,.55,.95)))); c+=sheen*.07;
  if(vB.w>1.5) c=mix(vec3(.38,.29,.5),vec3(.52,.43,.64),l)*vC.x;
  if(vB.z>.01){
    if(all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){
      float m=textureGrad(uAtlas, vec2((uv.x+floor(vB.y+.5))/5., uv.y), gx*vec2(.2,1.), gy*vec2(.2,1.)).r;
      c=mix(c, vec3(.169,.09,.267), m*vB.z);
    }
  }
  o=vec4(c,a);
}`;

// ---- Sewing pins -------------------------------------------------------------------------------------------
export const PIN_V = COMMON + /* glsl */ `
in vec4 p0;  // tip xy, head xy
in vec4 p1;  // rgb, head radius
in float p2; // hover
out vec2 vP; flat out vec4 vT; flat out vec4 vC; flat out float vHv; flat out float vMany;
void main(){
  float m=p1.w*1.2+3.;
  vec2 lo=min(p0.xy,p0.zw)-m, hi=max(p0.xy,p0.zw)+m;
  vP=mix(lo,hi,position.xy*.5+.5); vT=p0; vC=p1; vHv=mod(p2,2.); vMany=p2>1.5?0.:1.;
  gl_Position=proj(vec3(vP, 60.)/vec3(1.021,1.021,1.));
}`;
export const PIN_F = COMMON + NOISE + /* glsl */ `
in vec2 vP; flat in vec4 vT; flat in vec4 vC; flat in float vHv; flat in float vMany; out vec4 o;
void main(){
  vec2 ba=vT.zw-vT.xy, pa=vP-vT.xy; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);
  float w=mix(.6,1.6,smoothstep(0.,.25,h));
  vec2 dv=pa-ba*h; float s=length(dv)-w;
  float R=vC.w*(1.+vHv*.15); vec2 q=(vP-vT.zw)/R; float b=(length(q)-1.)*R;
  float as=clamp(.5-s,0.,1.), ab=clamp(.5-b,0.,1.);
  if(max(as,ab)<.01) discard;
  if(uShadow>.5){ o=vec4(uShCol,max(as,ab)); return; }
  float side=dot(dv,vec2(ba.y,-ba.x)/length(ba))/w;
  vec3 steel=mix(vec3(.46,.44,.56),vec3(.96,.96,1.),smoothstep(.7,-.7,side));
  vec3 n=normalize(vec3(q,sqrt(max(0.,1.-dot(q,q)))));
  float l=clamp((dot(n,normalize(LIGHT))+.5)/1.5,0.,1.);
  vec3 c=dyeShade(vC.rgb,l+.05);
  c=mix(c,vec3(1.),smoothstep(.955,.985,dot(n,normalize(vec3(-.42,.55,.8))))*.85*vMany); // glass head glint
  c+=vC.rgb*.25*smoothstep(.55,1.,dot(n,normalize(vec3(.5,-.7,.35))));
  o=ab>.0?vec4(mix(steel,c,ab),max(ab,as)):vec4(steel,as);
}`;

export const BG_V = /* glsl */ `out vec2 vU; void main(){ vU=position.xy*.5+.5; gl_Position=vec4(position.xy,.9999,1.); }`;
export const BG_F = NOISE_HEAD() + /* glsl */ `
uniform vec3 uG; in vec2 vU; out vec4 o;
void main(){
  float g=1.-smoothstep(0.,.95,distance(vU,vec2(.36,.68)));
  vec3 c=mix(uG*.985,min(vec3(1.),uG*1.015+.006),g);
  c+=(fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))-.5)/255.;
  o=vec4(c,1.);
}`;
function NOISE_HEAD() { return 'precision highp float;'; }
