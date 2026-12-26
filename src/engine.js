/* ============================================================
   墨 ink engine — WebGL2
   State (sim px, 1 px ≈ 0.25–0.45 mm of paper):
     W  wet layer   rgb = pigment in suspension (absorbance), a = free water
     D  dry layer   rgb = pigment bound to fibres (absorbance), a = paper dampness
     C  coverage of the stroke being written (R8)
     M  metal       r = 金・銀 lying on the sheet (opacity), g = the silver part of it. Opaque and heavy: it hides
                    what is under it, does not spread with the water, and ink written over it hides it in turn.
                    b = 白墨 and the other opaque paints of a dark sheet (紺・黒): the paint is white, tinted by D,
                    which on a dark sheet is laid over like M (never added up), so D / M.b is the paint's colour
     P  paper       r = fibre, g = formation (cloud), b = grain, a = laid lines
   Undo: copy-on-write 32 px tiles into an atlas, one record per stroke.
   ============================================================ */
const TS = 32, STEP = 1 / 60;

const GLH = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
`;
const GLHASH = `
uint pcg(uint v){uint s=v*747796405u+2891336453u;uint w=((s>>((s>>28u)+4u))^s)*277803737u;return (w>>22u)^w;}
float h1(int x){return float(pcg(uint(x+1000000)))*(1.0/4294967295.0);}
float h2(ivec2 p){return float(pcg(uint(p.x+50000)+pcg(uint(p.y+70000))))*(1.0/4294967295.0);}
float vn(float x){float i=floor(x),f=x-i;f=f*f*(3.0-2.0*f);return mix(h1(int(i)),h1(int(i)+1),f);}
`;

const VS_TILE = GLH + `
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aRect;
layout(location=2) in vec2 aSrc;
uniform vec2 uTarget;
out vec2 vOff;
void main(){
  vec2 p=aRect.xy+aCorner*aRect.zw;
  vOff=aSrc-aRect.xy;
  gl_Position=vec4(p/uTarget*2.0-1.0,0.0,1.0);
}`;

/* wet-layer step: capillary flow gated by fibre thresholds, pigment filtered
   behind the water front, absorption into paper, edge deposition, glue stain */
const FS_SIM = GLH + `
uniform sampler2D uW,uD,uP;
uniform ivec2 uMax;
uniform float uFlow,uTheta,uPhi,uPhiF,uAbs,uAbsMin,uDep,uDepAbs,uEdge,uDampGain,uDampDecay,uGlue,uGrav;
uniform vec3 uGlueTint;
layout(location=0) out vec4 oW;
layout(location=1) out vec4 oD;
const ivec2 OFF[8]=ivec2[8](ivec2(1,0),ivec2(-1,0),ivec2(0,1),ivec2(0,-1),ivec2(1,1),ivec2(-1,1),ivec2(1,-1),ivec2(-1,-1));
float th(vec4 p){return uTheta*mix(1.75,0.28,smoothstep(0.04,0.55,p.r))*(0.72+0.56*p.g);}
float pm(vec4 p){return 0.3+1.0*smoothstep(0.04,0.55,p.r);}
void main(){
  ivec2 ip=ivec2(gl_FragCoord.xy);
  vec4 w=texelFetch(uW,ip,0),d=texelFetch(uD,ip,0),P=texelFetch(uP,ip,0);
  float wi=w.a; vec3 ci=w.rgb/max(wi,1e-3);
  float thi=th(P),pmi=pm(P);
  float dw=0.0,dry=0.0; vec3 dm=vec3(0.0);
  for(int k=0;k<8;k++){
    ivec2 o=OFF[k]; float wt=k<4?1.0:0.7071;
    ivec2 q=clamp(ip+o,ivec2(0),uMax);
    vec4 wj4=texelFetch(uW,q,0),Pj=texelFetch(uP,q,0);
    float wj=wj4.a,g=1.0,ph=uPhi,pr=1.0;
    // inside the wet area water moves freely; into dry paper it creeps along fibres
    if(min(wi,wj)<1e-3){float t=wi<wj?thi:th(Pj);g=smoothstep(t,t*1.25+0.015,max(wi,wj));ph=uPhiF;pr=0.5*(pmi+pm(Pj));}
    dry+=wt*step(wj,1e-3);
    float f=uFlow*wt*pr*g*(wj-wi)*clamp(0.45+0.3*(wi+wj),0.45,1.0);
    if(o.y>0) f-=uGrav*wt*g*wi; else if(o.y<0) f+=uGrav*wt*g*wj;
    dw+=f;
    dm+=ph*f*(f>0.0?wj4.rgb/max(wj,1e-3):ci);
  }
  float w1=max(wi+dw,0.0); vec3 m1=max(w.rgb+dm,vec3(0.0));
  float cap=clamp(1.0-d.a,0.0,1.0);
  float a=min(w1,uAbs*(0.55+0.9*P.g)*cap+uAbsMin);
  w1-=a;
  float edge=dry/6.8284*(1.0-smoothstep(0.25,0.8,d.a));
  // binding: by concentration (uniform halo tone), with absorption, and piling up at the front
  vec3 c1=m1/max(w1+a,0.05);
  vec3 dep=min(m1,c1*uDep*(0.6+0.8*P.r)+m1*(uDepAbs*a/max(w1+a,1e-3)+uEdge*edge));
  m1-=dep;
  vec3 dn=d.rgb+dep+uGlueTint*(uGlue*a*(0.35+edge));
  if(w1<0.004){dn+=m1;m1=vec3(0.0);w1=0.0;}
  float damp=max(0.0,d.a+a*uDampGain-uDampDecay);
  oW=vec4(m1,w1); oD=vec4(dn,damp);
}`;

const FS_FLUSH = GLH + `
uniform sampler2D uW,uD;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 w=texelFetch(uW,p,0),d=texelFetch(uD,p,0);o0=vec4(0.0);o1=vec4(d.rgb+w.rgb,0.0);}`;

const FS_SAVE = GLH + `
in vec2 vOff; uniform sampler2D uW,uD;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){ivec2 s=ivec2(floor(gl_FragCoord.xy+vOff));o0=texelFetch(uW,s,0);o1=texelFetch(uD,s,0);}`;
const FS_COPY = GLH + `
in vec2 vOff; uniform sampler2D uI; out vec4 o;
void main(){o=texelFetch(uI,ivec2(floor(gl_FragCoord.xy+vOff)),0);}`;

const FS_RESTORE = GLH + `
in vec2 vOff; uniform sampler2D uAW,uAD;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;layout(location=2) out vec4 o2;layout(location=3) out vec4 o3;
void main(){ivec2 s=ivec2(floor(gl_FragCoord.xy+vOff));vec4 w=texelFetch(uAW,s,0),d=texelFetch(uAD,s,0);o0=w;o1=d;o2=w;o3=d;}`;

const FS_MERGE = GLH + `
uniform sampler2D uC; uniform vec3 uA; uniform float uOver; out vec4 o;
void main(){float c=texelFetch(uC,ivec2(gl_FragCoord.xy),0).r;o=vec4(uA*c,uOver*c);}`;
/* a finished stroke onto the metal layer (blended over): uM = opacity as metal or paint, 1 for 銀, opacity as ink, 1 for paint */
const FS_METAL = GLH + `
uniform sampler2D uC; uniform vec4 uM; out vec4 o;
void main(){float c=texelFetch(uC,ivec2(gl_FragCoord.xy),0).r;o=vec4(c*uM.x,c*uM.x*uM.y,c*uM.x*uM.w,c*max(uM.x,uM.z));}`;

/* brush segment: analytic contact time of a moving (elliptic) footprint,
   bristle lanes for かすれ, fibre-ragged edges */
const VS_STAMP = GLH + `
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aA; layout(location=2) in vec4 aB; layout(location=3) in vec4 aC; layout(location=4) in vec4 aE;
uniform vec2 uSim; uniform float uPad,uAniso;
out vec2 vQ; flat out vec4 vA; flat out vec4 vB; flat out vec4 vC; flat out vec4 vE;
void main(){
  vec2 p0=aA.xy,p1=aA.zw,d=p1-p0; float L=length(d);
  vec2 ax=L>1e-4?d/L:vec2(1.0,0.0), ay=vec2(-ax.y,ax.x);
  float R=max(aB.x,aB.y)*uAniso+uPad;
  vec2 c=aCorner*2.0-1.0;
  vec2 q=0.5*(p0+p1)+ax*c.x*(0.5*L+R)+ay*c.y*R;
  vQ=q; vA=aA; vB=aB; vC=aC; vE=aE;
  gl_Position=vec4(q/uSim*2.0-1.0,0.0,1.0);
}`;
const FS_STAMP = GLH + GLHASH + `
in vec2 vQ; flat in vec4 vA; flat in vec4 vB; flat in vec4 vC; flat in vec4 vE;
uniform sampler2D uP,uWp; uniform vec2 uSim; uniform mat2 uM; uniform vec2 uE1; uniform vec2 uAx;
uniform float uLanes,uSeed,uTau,uRough,uMode,uWK,uWmax,uKas,uTorn,uTear; uniform vec3 uWet;
out vec4 o;
float vq(vec2 p){ivec2 i=ivec2(floor(p));vec2 f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h2(i),h2(i+ivec2(1,0)),f.x),mix(h2(i+ivec2(0,1)),h2(i+ivec2(1,1)),f.x),f.y);}
void main(){
  vec2 q=vQ,p0=vA.xy,p1=vA.zw;
  vec4 P=texture(uP,q/uSim);
  float e=((P.r-0.4)*0.9+(P.b-0.5)*0.8)*uRough;
  float R0=max(vB.x+e,0.0),R1=max(vB.y+e,0.0),dR=R1-R0;
  vec2 A=uM*(p0-q),B=uM*(p1-p0);
  float qa=dot(B,B)-dR*dR,qb=2.0*(dot(A,B)-R0*dR),qc=dot(A,A)-R0*R0;
  float len=0.0,sm=0.5;
  if(abs(qa)<1e-5){
    if(abs(qb)<1e-5){ if(qc<=0.0){len=1.0;} }
    else{float r=-qc/qb;float s0=qb>0.0?0.0:clamp(r,0.0,1.0),s1=qb>0.0?clamp(r,0.0,1.0):1.0;len=s1-s0;sm=0.5*(s0+s1);}
  }else{
    float disc=qb*qb-4.0*qa*qc;
    if(qa>0.0){ if(disc>0.0){float sq=sqrt(disc);float s0=clamp((-qb-sq)/(2.0*qa),0.0,1.0),s1=clamp((-qb+sq)/(2.0*qa),0.0,1.0);len=s1-s0;sm=0.5*(s0+s1);} }
    else if(disc<=0.0){len=1.0;}
    else{float sq=sqrt(disc);float ra=(-qb+sq)/(2.0*qa),rb=(-qb-sq)/(2.0*qa);float l1=clamp(ra,0.0,1.0),l2=1.0-clamp(rb,0.0,1.0);len=l1+l2;sm=l1>l2?0.5*l1:1.0-0.5*l2;}
  }
  if(len<=0.0) discard;
  // vB.z < 0 marks a footprint pressed in place (a slanted stadium, not a sweep): every pixel it covers
  // gets the full time, so its edge is as crisp as a moving stroke's
  float tC=vB.z<0.0?-vB.z:len*vB.z;
  vec2 dv=p1-p0; float dl=length(dv);
  // direction eased from the previous segment's (vC.z) to this one's (vC.w): continuous along the curve
  float ang=mix(vC.z,vC.w,sm);
  vec2 dir=vec2(cos(ang),sin(ang)), nrm=vec2(-dir.y,dir.x);
  vec2 cen=p0+dv*sm;
  float Rm=max(R0+dR*sm,1e-3);
  float rho=length(uM*(q-cen))/Rm;
  float a1=dot(nrm,uE1),a2=dot(nrm,vec2(-uE1.y,uE1.x));
  float hw=Rm*sqrt(uAx.x*uAx.x*a1*a1+uAx.y*uAx.y*a2*a2);
  float u=clamp(dot(q-cen,nrm)/max(hw,1e-3),-1.0,1.0);
  float arc=vE.x+vE.y*sm;
  float lx=(u*0.5+0.5)*uLanes;
  float wan=(vn(arc*0.012+uSeed*3.7)-0.5)*1.5+(vn(arc*0.05+uSeed*9.1)-0.5)*0.5;
  float n=vn(lx+wan+uSeed*17.0)*0.5+vn(lx*2.7+wan*1.9+uSeed*5.3)*0.3+vn(lx*6.1+uSeed*2.1)*0.2;
  n=clamp((n-0.5)*1.6+0.5,0.0,1.0);
  float dry=mix(vC.x,vC.y,sm);
  float th=dry*(0.6+0.4*u*u)+dry*dry*0.25-0.12+smoothstep(0.78,1.0,abs(u))*(0.22+0.5*dry);
  float gate=smoothstep(th-0.035,th+0.035,n*0.82+P.b*0.18);
  if(uKas>0.5){
    // かすれ (new brush): hairs gather and split as they go, drag in patches, and skip over the paper's grain
    float wild=uKas-1.0, s=arc/uRough*(1.0-0.45*wild), g=(u*0.5+0.5)*uLanes*(0.8+0.35*wild);
    g+=(vn(s*0.013+uSeed*2.3)-0.5)*3.0+(vn(s*0.045+u*1.7+uSeed*6.1)-0.5)*1.6;
    float hair=vn(g+uSeed*11.0)*0.5+vn(g*2.3+(vn(s*0.09+uSeed)-0.5)*1.4+uSeed*4.7)*0.32+vn(g*5.7+s*0.02+uSeed*2.9)*0.18;
    float patch_=vn(s*0.05+u*1.3+uSeed*8.0)*0.6+vn(s*0.16+u*2.6+uSeed*5.0)*0.4;
    float grain=clamp(P.r*0.9+P.b*0.35+(P.g-0.5)*0.4,0.0,1.0);
    float m=clamp((hair*0.52+patch_*0.2+grain*0.28-0.5)*2.1+0.5,0.0,1.0);
    // wild: long torn streaks — clumps of hair part from each other and the outer ones run on alone
    if(wild>0.0) m=mix(m,clamp((hair*0.44+vn(g*0.42+uSeed*3.3+(vn(s*0.02+uSeed)-0.5)*1.2)*0.24+patch_*0.1+grain*0.22-0.5)*2.5+0.5,0.0,1.0),wild);
    float t2=dry*(0.72+0.3*u*u)+dry*dry*0.22-0.13+smoothstep(0.8-0.25*wild,1.0,abs(u))*0.55*dry;
    gate=smoothstep(t2-0.07,t2+0.07,m);
  }
  float aa=clamp((1.0-rho)*Rm+0.5,0.0,1.0);
  if(uTorn>0.0){
    // 躍動: the rim is torn, not cut. Judged mostly on noise fixed to the sheet, so every overlapping footprint
    // agrees and the tear stays sharp; ragged in patches on the heel side (below, right), nearly clean on the other.
    // How deep follows かすれ: at 0 the rim is smooth and plump
    vec2 w=q-cen; float side=0.5+0.5*dot(w/max(length(w),1e-3),vec2(0.45,0.89));
    float cell=max(uTorn*0.30,3.0), px=max(Rm,1.0);
    vec2 g2=q/cell; g2+=(vec2(vq(g2*0.7+7.0),vq(g2*0.7+31.0))-0.5)*1.4;
    float N=vq(g2+uSeed)*0.50+vq(g2*2.6+uSeed*3.0)*0.20+vq(g2*7.0)*0.06+vn(u*7.0+arc/uTorn*0.35+uSeed*4.0)*0.24;
    float patch2=smoothstep(0.30,0.62,vq(q/(uTorn*1.5)+uSeed*1.7));
    float depth=uTear*(0.05+0.33*side*side*patch2)*smoothstep(0.12,0.6,Rm/uTorn);
    float lim=1.0-depth*clamp((0.60-N)*4.0,0.0,1.0);
    aa*=clamp((lim-rho)*px+0.5,0.0,1.0);
  }
  if(uMode<0.5){
    float prof=1.0-0.5*smoothstep(0.55,1.0,rho);
    o=vec4((1.0-exp(-tC*prof/uTau))*gate*aa,0.0,0.0,1.0);
  }else{
    float wNow=texture(uWp,q/uSim).a;
    float wa=uWK*vB.w*tC*mix(1.0,gate,0.85)*(1.0-0.4*rho*rho)*aa*clamp(1.0-wNow/uWmax,0.0,1.0);
    o=vec4(uWet*wa,wa);
  }
}`;

/* drops, splatter, drips: capsule with wobbly rim, straight into W and D */
const VS_SPLAT = GLH + `
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aA; layout(location=2) in vec4 aB; layout(location=3) in vec4 aC; layout(location=4) in vec4 aD;
uniform vec2 uSim;
out vec2 vQ; flat out vec4 vA; flat out vec4 vB; flat out vec4 vC; flat out vec4 vD;
void main(){
  vec2 p0=aA.xy,p1=aA.zw,d=p1-p0; float L=length(d);
  vec2 ax=L>1e-4?d/L:vec2(1.0,0.0), ay=vec2(-ax.y,ax.x);
  float R=aB.x*(1.0+aC.y)+3.0;
  vec2 c=aCorner*2.0-1.0;
  vec2 q=0.5*(p0+p1)+ax*c.x*(0.5*L+R)+ay*c.y*R;
  vQ=q; vA=aA; vB=aB; vC=aC; vD=aD;
  gl_Position=vec4(q/uSim*2.0-1.0,0.0,1.0);
}`;
const FS_SPLAT = GLH + `
in vec2 vQ; flat in vec4 vA; flat in vec4 vB; flat in vec4 vC; flat in vec4 vD;
uniform sampler2D uP; uniform vec2 uSim; uniform float uMetal;
layout(location=0) out vec4 oW; layout(location=1) out vec4 oD;
void main(){
  vec2 p0=vA.xy,p1=vA.zw,pa=vQ-p0,ba=p1-p0;
  float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-6),0.0,1.0);
  vec2 dv=pa-ba*h; float dist=length(dv);
  float an=atan(dv.y,dv.x);
  float wob=vC.y*(0.6*sin(an*vC.x+vB.w*6.2832)+0.4*sin(an*(vC.x*1.7+1.0)+vB.w*13.0));
  vec4 P=texture(uP,vQ/uSim);
  float r=vB.x*(1.0+wob)+((P.r-0.4)*1.1+(P.b-0.5)*0.9)*min(1.0+vB.x*0.08,2.5);
  float prof=smoothstep(r+0.8,r-0.8,dist);
  if(prof<=0.0) discard;
  float core=1.0-0.35*clamp(dist/max(r,1e-3),0.0,1.0);
  float wa=vB.y*prof*core;
  if(uMetal>0.5){ // the same drop on the metal layer: vC.z = 1 金, 2 銀, 3 paint, 0 ink
    float a=min(vB.z*1.1,1.0)*prof,k=vC.z>0.5?a:0.0;
    if(uMetal>1.5){ oW=vec4(vC.z>2.5?vD.rgb*a:vec3(0.0),vC.z>0.5?a:0.0); oD=vec4(0.0); return; } // dark sheet: the paint's colour
    oW=vec4(k,vC.z>1.5&&vC.z<2.5?k:0.0,vC.z>2.5?k:0.0,vC.z>0.5?a:a*(1.0-exp(-(vD.r+vD.g+vD.b)/3.0))); oD=vec4(0.0); return;
  }
  vec3 dye=vC.z>0.5?vec3(0.0):vD.rgb;
  oW=vec4(dye*vD.a*wa,wa);
  oD=vec4(dye*vB.z*prof,0.0);
}`;

/* keep/restore the sheet between visits: total pigment → 8-bit (A = -2·ln(1-e)) */
const FS_ENC = GLH + `
uniform sampler2D uW,uD,uMt; uniform float uH; out vec4 o;
void main(){ ivec2 q=ivec2(gl_FragCoord.xy);
  if(gl_FragCoord.y>uH){ o=vec4(texelFetch(uMt,q-ivec2(0,int(uH)),0).rgb,1.0); return; } // a sheet with 金・銀: twice as tall, the metal after the ink
  vec3 A=max(texelFetch(uD,q,0).rgb+texelFetch(uW,q,0).rgb,0.0);
  o=vec4(1.0-exp(-0.5*A),1.0); }`;
const FS_DEC = GLH + `
uniform sampler2D uI; uniform vec2 uSim; uniform float uMetal,uTwo;
layout(location=0) out vec4 oW; layout(location=1) out vec4 oD;
void main(){
  vec2 uv=gl_FragCoord.xy/uSim;
  if(uTwo>0.5){ float h=0.75/float(textureSize(uI,0).y); uv.y=uMetal>0.5?0.5+max(uv.y*0.5,h):min(uv.y*0.5,0.5-h); }
  if(uMetal>0.5){ oW=uTwo>0.5?vec4(texture(uI,uv).rgb,1.0):vec4(0.0); oD=vec4(0.0); return; }
  vec3 e=min(texture(uI,uv).rgb,vec3(0.996));
  oW=vec4(0.0); oD=vec4(-2.0*log(1.0-e),0.0); }`;
const VS_FULL = GLH + `void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0.0,1.0);}`;
/* screen: desk, paper, お手本 seen through the paper, ink, wet sheen */
const FS_COMP = GLH + GLHASH + `
uniform sampler2D uW,uD,uC,uP,uG,uS,uMt;
uniform vec2 uCanvas,uSim; uniform vec4 uRect;
uniform vec3 uStrokeA,uPaper,uBg,uGuideTint;
uniform float uGuide,uGrid,uShadow,uMode,uBorder,uDark,uSeal,uUnify,uMatte,uHasM,uDarkP; uniform vec4 uMet; uniform vec3 uGridTint;
out vec4 o;
vec3 met(vec2 uv){ // 金・銀・白墨 on the sheet, with the stroke being written
  vec3 m=texture(uMt,uv).rgb;
  if(uMode<0.5){float c=texture(uC,uv).r;m=m*(1.0-c*max(uMet.x,uMet.z))+c*uMet.x*vec3(1.0,uMet.yw);}
  return m;
}
vec3 srgb(vec3 c){c=clamp(c,0.0,1.0);return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c));}
void main(){
  vec2 fc=vec2(gl_FragCoord.x,uCanvas.y-gl_FragCoord.y);
  vec2 uv=(fc-uRect.xy)/uRect.zw;
  float pxs=uRect.z/uSim.x;
  vec3 col=uBg;
  if(uMode<0.5){
    vec2 hs=uRect.zw*0.5;
    vec2 dd=abs(fc-(uRect.xy+hs+vec2(0.0,3.0)))-hs;
    float sd=length(max(dd,0.0))+min(max(dd.x,dd.y),0.0);
    col*=1.0-uShadow*(0.55*exp(-max(sd,0.0)/2.5)+0.45*exp(-max(sd,0.0)/16.0));
    if(uv.x<0.0||uv.y<0.0||uv.x>1.0||uv.y>1.0){o=vec4(srgb(col),1.0);return;}
  }
  vec4 P=texture(uP,uv);
  float fine=(h2(ivec2(fc))-0.5)*clamp(pxs-1.0,0.0,1.0);
  vec3 paper=uPaper*(1.0+(P.r-0.25)*0.06+(P.g-0.5)*0.055+(P.b-0.5)*0.03+(P.a-0.5)*0.022+fine*0.018);
  if(uDarkP>0.5) paper=uPaper*max(1.0+(P.r-0.25)*0.55+(P.g-0.5)*0.75+(P.b-0.5)*0.30+(P.a-0.5)*0.16+fine*0.10,0.2)+vec3(0.0035)*max(P.r-0.3,0.0); // dyed: uneven colour, paler fibres
  if(uBorder>0.0){
    vec2 mm=min(uv,1.0-uv)*uSim/uSim.x*242.0;
    float b=1.0-smoothstep(2.3,2.9,min(mm.x,mm.y));
    float glint=0.75+0.5*h2(ivec2(fc/max(pxs*0.6,1.0)))*b;
    paper=mix(paper,vec3(0.62,0.44,0.16)*glint,b*uBorder);
  }
  vec4 Wv=texture(uW,uv),Dv=texture(uD,uv);
  vec3 A=Dv.rgb+Wv.rgb;
  float wet=0.0;
  if(uMode<0.5){
    vec2 gt=1.6/uSim;
    vec4 G=texture(uG,uv)*0.4+(texture(uG,uv+vec2(gt.x,0.0))+texture(uG,uv-vec2(gt.x,0.0))+texture(uG,uv+vec2(0.0,gt.y))+texture(uG,uv-vec2(0.0,gt.y)))*0.15;
    paper*=mix(vec3(1.0),uGuideTint,clamp(G.r*uGuide,0.0,1.0));
    paper*=mix(vec3(1.0),uGridTint,G.g*uGrid);
    A+=uStrokeA*texture(uC,uv).r;
    wet=Wv.a;
  }
  // 重なり (new): thick ink is one black however many strokes lie on it; thin ink (淡墨) still layers
  if(uUnify>0.5){ float m=max(A.r,max(A.g,A.b)); if(m>2.2) A*=(2.2+4.6*(1.0-exp(-(m-2.2)*0.95)))/m; }
  vec3 c=paper*exp(-A);
  float dens=clamp((A.r+A.g+A.b)/9.0,0.0,1.0);
  c+=uPaper*((P.b-0.5)*0.012+(P.r-0.3)*0.008)*dens;
  if(uMode<0.5){
    c*=1.0-0.075*smoothstep(0.0,0.6,wet)-0.04*clamp(Dv.a,0.0,1.0);
    vec2 tx=1.0/uSim;
    float hl=texture(uW,uv-vec2(tx.x,0.0)).a,hr=texture(uW,uv+vec2(tx.x,0.0)).a;
    float hu=texture(uW,uv-vec2(0.0,tx.y)).a,hd=texture(uW,uv+vec2(0.0,tx.y)).a;
    vec3 n=normalize(vec3((hl-hr)*2.2,(hu-hd)*2.2,1.0));
    vec3 hv=normalize(normalize(vec3(-0.42,-0.58,0.7))+vec3(0.0,0.0,1.0));
    float sp=pow(max(dot(n,hv),0.0),48.0)*smoothstep(0.03,0.32,wet);
    c+=(vec3(0.36)*sp+vec3(0.03)*smoothstep(0.08,0.7,wet)*dens)*(1.0-uMatte);
  }
  // 金・銀: fine metal flakes in glue. A slow sheen across the sheet, flakes that catch the light one by one,
  // and a slightly raised edge, lit from the upper left; the shaded side also keeps silver readable on white
  if(uHasM>0.5){
    vec3 m=met(uv);
    if(m.x>0.003){
      vec2 e=1.4/uSim, mm=uv*uSim/uSim.x;
      vec2 g=vec2(met(uv-vec2(e.x,0.0)).x-met(uv+vec2(e.x,0.0)).x,met(uv-vec2(0.0,e.y)).x-met(uv+vec2(0.0,e.y)).x);
      float rim=clamp(-0.59*g.x-0.81*g.y,-1.0,1.0);
      float flake=h2(ivec2(floor(uv*uSim))),sheen=0.5+0.5*sin(dot(mm,vec2(5.2,3.6))*1.6+(P.g-0.5)*3.0);
      float t=0.47+0.46*(sheen-0.5)+0.28*(P.g-0.5)+0.26*(flake-0.5)+0.40*rim-0.10*length(g)+smoothstep(0.975,1.0,flake)*0.5*sheen;
      t=clamp(t,0.0,1.0);
      vec3 au=t<0.5?mix(vec3(0.17,0.085,0.008),vec3(0.50,0.28,0.035),t*2.0):mix(vec3(0.50,0.28,0.035),vec3(0.95,0.73,0.30),t*2.0-1.0);
      vec3 ag=t<0.5?mix(vec3(0.07,0.078,0.09),vec3(0.27,0.285,0.31),t*2.0):mix(vec3(0.27,0.285,0.31),vec3(0.82,0.85,0.88),t*2.0-1.0);
      float ks=clamp(m.y/m.x,0.0,1.0),kw=clamp(m.z/m.x,0.0,1.0);
      vec3 body=vec3(0.0);
      if(kw>0.0){ // 白墨: matt ground-shell white, a little uneven, coloured by what D holds
        float cc=uMode<0.5?texture(uC,uv).r*uMet.x:0.0;
        vec3 D=(Dv.rgb*(1.0-cc)+uStrokeA*cc)/max(m.z,0.02);
        body=vec3(0.87,0.85,0.81)*exp(-D)*(1.0+0.16*(P.g-0.5)+0.10*(P.r-0.3)+0.05*(flake-0.5)+0.16*rim);
      }
      c=mix(c,au*max(1.0-ks-kw,0.0)+ag*ks+body*kw,m.x);
    }
  }
  // 落款: the seal is pressed last, in vermilion paste that takes the paper's grain; ink under it shows through
  if(uSeal>0.5){
    float sa=texture(uS,uv).r;
    if(sa>0.003){
      vec3 sc=vec3(0.56,0.05,0.028)*(1.0+(P.r-0.25)*0.16+(P.g-0.5)*0.12);
      c=mix(c,sc*clamp(c/uPaper,0.0,1.0),sa*0.95);
    }
  }
  o=vec4(srgb(c),1.0);
}`;

/* ---------- helpers ---------- */
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const srgbToLin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const linToSrgb = (c) => { c = clamp(c, 0, 1); return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); };

/* procedural 半紙: formation clouds, fibres, grain, laid lines */
function makePaper(W, H, ppm, kind, seed) {
  const R = mulberry(seed);
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const cloud = cv(W, H), cx = cloud.getContext('2d', { willReadFrequently: true });
  cx.fillStyle = '#808080'; cx.fillRect(0, 0, W, H);
  for (const [mm, al] of [[24, 0.55], [9, 0.45], [3.2, 0.32], [1.1, 0.22]]) {
    const cell = mm * ppm, gw = Math.ceil(W / cell) + 3, gh = Math.ceil(H / cell) + 3;
    const s = cv(gw, gh), sx = s.getContext('2d'), id = sx.createImageData(gw, gh);
    for (let i = 0; i < gw * gh; i++) { const v = R() * 255 | 0; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
    sx.putImageData(id, 0, 0);
    cx.globalAlpha = al; cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
    cx.drawImage(s, -cell * (1 + R()), -cell * (1 + R()), gw * cell, gh * cell);
  }
  const fib = cv(W, H), fx = fib.getContext('2d', { willReadFrequently: true });
  fx.fillStyle = '#000'; fx.fillRect(0, 0, W, H);
  fx.globalCompositeOperation = 'lighter'; fx.lineCap = 'round';
  const nF = Math.min(70000, (W / ppm) * (H / ppm) * kind.fib);
  const groups = 12;
  for (let g = 0; g < groups; g++) {
    fx.beginPath();
    for (let i = 0; i < nF / groups; i++) {
      const x = R() * W, y = R() * H, L = (0.7 + Math.pow(R(), 2.3) * 11) * ppm;
      const a = (R() - 0.5) * Math.PI * (R() < 0.6 ? 0.7 : 2);
      const dx = Math.cos(a) * L * 0.5, dy = Math.sin(a) * L * 0.5, b = (R() - 0.5) * 0.9;
      fx.moveTo(x - dx, y - dy);
      fx.quadraticCurveTo(x - dy * b, y + dx * b, x + dx, y + dy);
    }
    fx.lineWidth = (0.45 + R() * 0.8) * Math.max(1, ppm / 3.2);
    fx.strokeStyle = `rgba(255,255,255,${(0.16 + R() * 0.34).toFixed(3)})`;
    fx.stroke();
  }
  const cd = cx.getImageData(0, 0, W, H).data, fd = fx.getImageData(0, 0, W, H).data;
  const out = new Uint8Array(W * H * 4);
  const laidP = 1.25 * ppm, chainP = 24 * ppm, chainOff = R() * chainP;
  for (let y = 0; y < H; y++) {
    const laid = kind.laid ? Math.cos(y / laidP * 6.2832) * 0.5 : 0;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const cdist = Math.abs(((x + chainOff) % chainP) - chainP / 2) / ppm;
      const chain = kind.laid ? Math.exp(-(cdist - 0) * (cdist - 0) / 0.08) : 0;
      out[i] = fd[i];
      out[i + 1] = cd[i];
      out[i + 2] = (R() * 0.7 + R() * 0.3) * 255 | 0;
      out[i + 3] = clamp(128 + 22 * laid * (0.6 + cd[i] / 320) + 30 * chain, 0, 255) | 0;
    }
  }
  return out;
}

/* ---------- engine ---------- */
class InkEngine {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('float');
    if (gl.getParameter(gl.MAX_DRAW_BUFFERS) < 4 || gl.getParameter(gl.MAX_COLOR_ATTACHMENTS) < 4) throw new Error('mrt');
    this.gl = gl;
    const P = (vs, fs) => this._prog(vs, fs);
    this.pSim = P(VS_TILE, FS_SIM); this.pFlush = P(VS_TILE, FS_FLUSH); this.pSave = P(VS_TILE, FS_SAVE);
    this.pRestore = P(VS_TILE, FS_RESTORE); this.pMerge = P(VS_TILE, FS_MERGE);
    this.pMetal = P(VS_TILE, FS_METAL); this.pCopy = P(VS_TILE, FS_COPY);
    this.pStamp = P(VS_STAMP, FS_STAMP); this.pSplat = P(VS_SPLAT, FS_SPLAT); this.pComp = P(VS_FULL, FS_COMP);
    this.pEnc = P(VS_FULL, FS_ENC); this.pDec = P(VS_FULL, FS_DEC);
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.tileBuf = gl.createBuffer(); this.vTile = this._vao(this.tileBuf, [4, 2]);
    this.segBuf = gl.createBuffer(); this.vSeg = this._vao(this.segBuf, [4, 4, 4, 4]);
    this.splBuf = gl.createBuffer(); this.vSpl = this._vao(this.splBuf, [4, 4, 4, 4]);
    this.vFull = gl.createVertexArray();
    this.tmp = new Float32Array(6 * 512);
    this.params = {};
    this.strokeA = [0, 0, 0];
  }
  _prog(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  _vao(buf, sizes) {
    const gl = this.gl, v = gl.createVertexArray();
    gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const stride = sizes.reduce((a, b) => a + b, 0) * 4;
    let off = 0;
    sizes.forEach((s, i) => { gl.enableVertexAttribArray(i + 1); gl.vertexAttribPointer(i + 1, s, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(i + 1, 1); off += s * 4; });
    gl.bindVertexArray(null);
    return v;
  }
  _tex(w, h, fmt, filter) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this._owned.push(t);
    return t;
  }
  _fbo(texs) {
    const gl = this.gl, fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const bufs = texs.map((t, i) => { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); return gl.COLOR_ATTACHMENT0 + i; });
    gl.drawBuffers(bufs);
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo ' + st);
    this._fbos.push(fb);
    return fb;
  }
  _free() {
    const gl = this.gl;
    (this._owned || []).forEach(t => gl.deleteTexture(t));
    (this._fbos || []).forEach(f => gl.deleteFramebuffer(f));
    this._owned = []; this._fbos = [];
  }

  /* new sheet of paper */
  setup(kind, ppm, opts) {
    this._free();
    const gl = this.gl;
    this.kind = kind; this.ppm = ppm;
    const W = this.W = Math.round(kind.w * ppm), H = this.H = Math.round(kind.h * ppm);
    this.tx = Math.ceil(W / TS); this.ty = Math.ceil(H / TS); this.nT = this.tx * this.ty;
    const F = gl.RGBA16F;
    this.Wt = [this._tex(W, H, F, gl.LINEAR), this._tex(W, H, F, gl.LINEAR)];
    this.Dt = [this._tex(W, H, F, gl.LINEAR), this._tex(W, H, F, gl.LINEAR)];
    this.Ct = this._tex(W, H, gl.R8, gl.LINEAR);
    this.Pt = this._tex(W, H, gl.RGBA8, gl.LINEAR);
    this.Mt = this._tex(W, H, gl.RGBA8, gl.LINEAR); this.hasMetal = false; // stays off, and costs nothing, until 金 or 銀 is used
    this.GW = Math.ceil(W / 2); this.GH = Math.ceil(H / 2);
    this.Gt = this._tex(this.GW, this.GH, gl.RGBA8, gl.LINEAR);
    this.St = this._tex(W, H, gl.R8, gl.LINEAR); this.hasSeal = 0; // 落款 (seal) coverage, full resolution
    const pdata = makePaper(W, H, ppm, kind, opts.seed || 7);
    gl.bindTexture(gl.TEXTURE_2D, this.Pt);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pdata);
    this.fbS = [this._fbo([this.Wt[0], this.Dt[0]]), this._fbo([this.Wt[1], this.Dt[1]])];
    this.fbAll = this._fbo([this.Wt[0], this.Dt[0], this.Wt[1], this.Dt[1]]);
    this.fbW = [this._fbo([this.Wt[0]]), this._fbo([this.Wt[1]])];
    this.fbD = [this._fbo([this.Dt[0]]), this._fbo([this.Dt[1]])];
    this.fbC = this._fbo([this.Ct]);
    this.fbM = this._fbo([this.Mt]);
    this.fbG = this._fbo([this.Gt]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbAll); gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbC); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbG); gl.clear(gl.COLOR_BUFFER_BIT);
    this._clearMetal(); this.hasMetal = !!kind.dark; // a dark sheet takes only metal and opaque paint
    this.cur = 0; this.simTime = 0;
    this.activeUntil = new Float64Array(this.nT); this.wasActive = new Uint8Array(this.nT);
    this.mark = new Uint8Array(this.nT);
    this.records = []; this.redoStack = []; this.held = []; this.rec = null;
    this.pages = []; this.freeSlots = []; this.slotsUsed = 0;
    this.maxSlots = Math.max(this.nT * 3, Math.floor((opts.undoMB || 96) * 1048576 / (TS * TS * 16)));
    this.grid = null; this.drips = [];
    this.inStroke = false;
    this.dirty = true;
  }

  /* ---------- undo storage ---------- */
  _alloc() {
    if (!this.freeSlots.length) {
      if ((this.pages.length + 1) * 256 > this.maxSlots) return -1;
      const gl = this.gl, pi = this.pages.length;
      const aw = this._tex(512, 512, gl.RGBA16F, gl.NEAREST), ad = this._tex(512, 512, gl.RGBA16F, gl.NEAREST), am = this._tex(512, 512, gl.RGBA8, gl.NEAREST);
      this.pages.push({ aw, ad, am, fb: this._fbo([aw, ad]), fbM: this._fbo([am]) });
      for (let i = 255; i >= 0; i--) this.freeSlots.push(pi * 256 + i);
    }
    this.slotsUsed++;
    return this.freeSlots.pop();
  }
  _release(s) { if (s >= 0) { this.freeSlots.push(s); this.slotsUsed--; } }
  _slotPos(s) { const k = s & 255; return [s >> 8, (k & 15) * TS, (k >> 4) * TS]; }
  _dropRecord(r) { for (const s of r.tiles.values()) this._release(s); }
  _allocOrEvict() {
    let s = this._alloc();
    while (s < 0) {
      if (this.redoStack.length) this._dropRecord(this.redoStack.shift());
      else if (this.held.length) this._dropRecord(this.held.shift());
      else if (this.records.length > 1) this._dropRecord(this.records.shift());
      else return -1;
      s = this._alloc();
    }
    return s;
  }
  _tileJobs(jobs, toAtlas) {
    if (!jobs.length) return;
    const gl = this.gl, byPage = new Map();
    for (const [t, s] of jobs) { if (s < 0) continue; const pg = s >> 8; if (!byPage.has(pg)) byPage.set(pg, []); byPage.get(pg).push([t, s]); }
    gl.disable(gl.BLEND);
    for (const [pg, list] of byPage) {
      const page = this.pages[pg];
      const d = this._rects(list.length);
      list.forEach(([t, s], i) => {
        const [, ax, ay] = this._slotPos(s), tx = (t % this.tx) * TS, ty = Math.floor(t / this.tx) * TS;
        const o = i * 6;
        if (toAtlas) { d[o] = ax; d[o + 1] = ay; d[o + 4] = tx; d[o + 5] = ty; } else { d[o] = tx; d[o + 1] = ty; d[o + 4] = ax; d[o + 5] = ay; }
        d[o + 2] = TS; d[o + 3] = TS;
      });
      if (toAtlas) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, page.fb); gl.viewport(0, 0, 512, 512);
        this._use(this.pSave, { uTarget: [512, 512] }, { uW: this.Wt[this.cur], uD: this.Dt[this.cur] });
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbAll); gl.viewport(0, 0, this.W, this.H);
        this._use(this.pRestore, { uTarget: [this.W, this.H] }, { uAW: page.aw, uAD: page.ad });
      }
      this._drawTiles(d, list.length);
      // the metal goes along (saved even before any is used: a later undo reads it back)
      if (toAtlas) { gl.bindFramebuffer(gl.FRAMEBUFFER, page.fbM); this._use(this.pCopy, { uTarget: [512, 512] }, { uI: this.Mt }); this._drawTiles(d, list.length); }
      else if (this.hasMetal) { gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbM); this._use(this.pCopy, { uTarget: [this.W, this.H] }, { uI: page.am }); this._drawTiles(d, list.length); }
    }
    this.dirty = true;
  }
  _clearMetal() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbM); gl.viewport(0, 0, this.W, this.H);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  }
  _rects(n) { if (this.tmp.length < n * 6) this.tmp = new Float32Array(n * 6 * 2); return this.tmp; }
  _drawTiles(d, n) {
    const gl = this.gl;
    gl.bindVertexArray(this.vTile);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tileBuf);
    gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, n * 6), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.bindVertexArray(null);
  }
  _ensureSaved(tiles) {
    const r = this.rec; if (!r) return;
    const jobs = [];
    for (const t of tiles) {
      if (r.tiles.has(t)) continue;
      const s = this._allocOrEvict();
      r.tiles.set(t, s); r.act.set(t, Math.max(0, this.activeUntil[t] - this.simTime));
      if (s >= 0) jobs.push([t, s]);
    }
    this._tileJobs(jobs, true);
  }
  _swapIn(src) {
    // save the present state of src's tiles, then bring src's saved state back
    const dst = { tiles: new Map(), act: new Map() }, jobs = [];
    for (const t of src.tiles.keys()) {
      const s = this._allocOrEvict();
      dst.tiles.set(t, s); dst.act.set(t, Math.max(0, this.activeUntil[t] - this.simTime));
      if (s >= 0) jobs.push([t, s]);
    }
    this._tileJobs(jobs, true);
    this._tileJobs([...src.tiles].filter(([, s]) => s >= 0), false);
    for (const [t, rem] of src.act) { this.activeUntil[t] = this.simTime + rem; this.wasActive[t] = rem > 0 ? 1 : 0; }
    this._dropRecord(src);
    this.drips.length = 0; if (this.grid) this.grid.w.fill(0);
    return dst;
  }
  beginRecord() {
    // the redo steps are only set aside: a finger landing first in a three-finger tap (やり直し) starts a
    // stroke that is then cancelled, and must not cost them. Finishing the stroke lets them go.
    this._dropHeld(); this.held = this.redoStack; this.redoStack = [];
    this.rec = { tiles: new Map(), act: new Map() };
    this.records.push(this.rec);
  }
  _dropHeld() { for (const r of this.held || []) this._dropRecord(r); this.held = []; }
  canUndo() { return this.records.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  undo() {
    const r = this.records.pop(); if (!r) return false;
    this.redoStack.push(this._swapIn(r));
    this.rec = this.records[this.records.length - 1] || null;
    return true;
  }
  redo() {
    const r = this.redoStack.pop(); if (!r) return false;
    const back = this._swapIn(r);
    this.records.push(back); this.rec = back;
    return true;
  }
  cancelRecord() {
    // drop the stroke in progress without leaving a redo step
    const r = this.records.pop(); if (!r) return;
    const gl = this.gl;
    this._tileJobs([...r.tiles].filter(([, s]) => s >= 0), false);
    for (const [t, rem] of r.act) { this.activeUntil[t] = this.simTime + rem; this.wasActive[t] = rem > 0 ? 1 : 0; }
    this._dropRecord(r);
    if (this.held && this.held.length) { this.redoStack = this.held; this.held = []; }
    this.rec = this.records[this.records.length - 1] || null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbC); gl.viewport(0, 0, this.W, this.H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this.inStroke = false; this.drips.length = 0;
    this.dirty = true;
  }
  // blank every layer without keeping an undo copy (the replay starting over)
  wipe() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbAll); gl.viewport(0, 0, this.W, this.H);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this._clearMetal();
    this.activeUntil.fill(0); this.wasActive.fill(0); this.drips.length = 0;
    if (this.grid) this.grid.w.fill(0);
    this.dirty = true;
  }
  clearSheet() {
    this.beginRecord(); this._dropHeld();
    const all = []; for (let t = 0; t < this.nT; t++) all.push(t);
    this._ensureSaved(all);
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbAll); gl.viewport(0, 0, this.W, this.H);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this._clearMetal();
    this.activeUntil.fill(0); this.wasActive.fill(0); this.drips.length = 0;
    if (this.grid) this.grid.w.fill(0);
    this.dirty = true;
  }

  /* ---------- tiles touched by a box ---------- */
  _boxTiles(x0, y0, x1, y1, out, margin) {
    const m = margin || 0;
    const a = clamp(Math.floor(x0 / TS) - m, 0, this.tx - 1), b = clamp(Math.floor(x1 / TS) + m, 0, this.tx - 1);
    const c = clamp(Math.floor(y0 / TS) - m, 0, this.ty - 1), d = clamp(Math.floor(y1 / TS) + m, 0, this.ty - 1);
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) { const t = y * this.tx + x; if (!this.mark[t]) { this.mark[t] = 1; out.push(t); } }
  }
  _activate(x0, y0, x1, y1, dur, extra) {
    const m = (this.params.margin || 1) + (extra || 0);
    const a = clamp(Math.floor(x0 / TS) - m, 0, this.tx - 1), b = clamp(Math.floor(x1 / TS) + m, 0, this.tx - 1);
    const c = clamp(Math.floor(y0 / TS) - m, 0, this.ty - 1), d = clamp(Math.floor(y1 / TS) + m, 0, this.ty - 1);
    const until = this.simTime + dur;
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) { const t = y * this.tx + x; if (this.activeUntil[t] < until) this.activeUntil[t] = until; }
  }
  isBusy() {
    if (this.inStroke || this.drips.length) return true;
    for (let t = 0; t < this.nT; t++) if (this.activeUntil[t] > this.simTime || this.wasActive[t]) return true;
    return false;
  }

  _use(pr, u, tex) {
    const gl = this.gl;
    gl.useProgram(pr.p);
    let unit = 0;
    for (const k in tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex[k]); gl.uniform1i(pr.u[k], unit); unit++; }
    for (const k in u) {
      const loc = pr.u[k]; if (loc == null) continue;
      const v = u[k];
      if (typeof v === 'number') gl.uniform1f(loc, v);
      else if (v.i) gl.uniform2i(loc, v.i[0], v.i[1]);
      else if (v.m) gl.uniformMatrix2fv(loc, false, v.m);
      else if (v.length === 2) gl.uniform2fv(loc, v);
      else if (v.length === 3) gl.uniform3fv(loc, v);
      else gl.uniform4fv(loc, v);
    }
  }

  /* ---------- stroke ---------- */
  beginStroke(st) {
    // st: {A (abs rgb), dens, wet rgb, wk, tau, lanes, rough, aniso, angle, seed}
    this.beginRecord();
    this.stroke = st; this.inStroke = true;
    this.strokeA = st.A.map(v => v * st.dens);
    // [opacity as metal or paint, 1 for silver, opacity as ink over metal, 1 for paint]
    if (st.metal) this.hasMetal = true;
    this.strokeM = st.metal ? [Math.min(1, 0.8 + 0.3 * st.dens), st.metal === 2 ? 1 : 0, 0, 0] : [0, 0, 1 - Math.exp(-(this.strokeA[0] + this.strokeA[1] + this.strokeA[2]) / 3), 0];
    if (st.metal === 3) { const op = Math.min(1, 0.25 + 0.82 * st.dens); this.strokeM = [op, 0, 0, 1]; this.strokeA = st.A.map(v => v * op); }
    this.sBox = [1e9, 1e9, -1e9, -1e9];
  }
  stamp(segs, n) {
    if (!n) return;
    const gl = this.gl, st = this.stroke, tiles = [];
    let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    for (let i = 0; i < n; i++) {
      const o = i * 16, r = Math.max(segs[o + 4], segs[o + 5]) * st.aniso * 1.04 + st.rough * 1.6 + 3;
      const x0 = Math.min(segs[o], segs[o + 2]) - r, x1 = Math.max(segs[o], segs[o + 2]) + r;
      const y0 = Math.min(segs[o + 1], segs[o + 3]) - r, y1 = Math.max(segs[o + 1], segs[o + 3]) + r;
      this._boxTiles(x0, y0, x1, y1, tiles, 0);
      this._activate(x0, y0, x1, y1, this.params.settle + segs[o + 15] * 0.5, Math.floor(segs[o + 15] * this.params.spreadRate / TS));
      if (this.grid) this._gridAdd(segs, o);
      bx0 = Math.min(bx0, x0); by0 = Math.min(by0, y0); bx1 = Math.max(bx1, x1); by1 = Math.max(by1, y1);
    }
    for (const t of tiles) this.mark[t] = 0;
    this._ensureSaved(tiles);
    const b = this.sBox; b[0] = Math.min(b[0], bx0); b[1] = Math.min(b[1], by0); b[2] = Math.max(b[2], bx1); b[3] = Math.max(b[3], by1);
    const c = Math.cos(st.angle), s = Math.sin(st.angle), sa = st.aniso, sb = 1 / st.aniso;
    const M = [c / sa, -s / sb, s / sa, c / sb];
    gl.bindVertexArray(this.vSeg);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.segBuf);
    gl.bufferData(gl.ARRAY_BUFFER, segs.subarray(0, n * 16), gl.STREAM_DRAW);
    const u = { uSim: [this.W, this.H], uPad: st.rough * 1.5 + 2, uAniso: st.aniso, uM: { m: M }, uE1: [c, s], uAx: [sa, sb], uLanes: st.lanes, uSeed: st.seed, uTau: st.tau, uRough: st.rough, uTorn: st.torn || 0, uTear: st.tear || 0, uWK: st.wk, uWmax: this.params.wmax || 2.3, uWet: st.wet, uMode: 0, uKas: +st.kasNew || 0 };
    // pass 1: crisp coverage (screen blend keeps it ≤ 1)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbC); gl.viewport(0, 0, this.W, this.H);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE);
    this._use(this.pStamp, u, { uP: this.Pt, uWp: this.Wt[1 - this.cur] });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    // pass 2: water + suspended pigment
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbW[this.cur]);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform1f(this.pStamp.u.uMode, 1);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    this.dirty = true;
  }
  endStroke() {
    if (!this.inStroke) return;
    this._dropHeld();
    const gl = this.gl, b = this.sBox;
    if (b[2] > b[0]) {
      const tiles = []; this._boxTiles(b[0], b[1], b[2], b[3], tiles, 0);
      for (const t of tiles) this.mark[t] = 0;
      this._ensureSaved(tiles);
      const d = this._rects(tiles.length);
      tiles.forEach((t, i) => { const o = i * 6; d[o] = (t % this.tx) * TS; d[o + 1] = Math.floor(t / this.tx) * TS; d[o + 2] = TS; d[o + 3] = TS; d[o + 4] = d[o]; d[o + 5] = d[o + 1]; });
      // into both ping-pong buffers: where the stroke began may have settled already (a long stroke),
      // and a settled tile that differs between the two shows up as a blinking square
      // on a dark sheet the colour is laid over (alpha = the stroke's opacity) instead of adding up
      const over = this.kind.dark ? this.strokeM[0] : 0;
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, over ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE, gl.ZERO, gl.ONE);
      for (const fb of this.fbD) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, this.W, this.H);
        this._use(this.pMerge, { uTarget: [this.W, this.H], uA: this.strokeA, uOver: over }, { uC: this.Ct });
        this._drawTiles(d, tiles.length);
      }
      if (this.hasMetal) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbM);
        this._use(this.pMetal, { uTarget: [this.W, this.H], uM: this.strokeM }, { uC: this.Ct });
        this._drawTiles(d, tiles.length);
      }
      gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbC); gl.viewport(0, 0, this.W, this.H);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this.inStroke = false;
    this.dirty = true;
  }
  /* drops / splatter / drips: 16 floats each
     [x0,y0,x1,y1, r,water,crisp,seed, lobes,amp,metal,0, Ar,Ag,Ab,wetK] */
  splat(list, n) {
    if (!n) return;
    const gl = this.gl, tiles = [];
    for (let i = 0; i < n; i++) {
      const o = i * 16, r = list[o + 4] * (1 + list[o + 9]) + 4;
      const x0 = Math.min(list[o], list[o + 2]) - r, x1 = Math.max(list[o], list[o + 2]) + r;
      const y0 = Math.min(list[o + 1], list[o + 3]) - r, y1 = Math.max(list[o + 1], list[o + 3]) + r;
      this._boxTiles(x0, y0, x1, y1, tiles, 0);
      this._activate(x0, y0, x1, y1, this.params.settle);
    }
    for (const t of tiles) this.mark[t] = 0;
    this._ensureSaved(tiles);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbS[this.cur]); gl.viewport(0, 0, this.W, this.H);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    this._use(this.pSplat, { uSim: [this.W, this.H], uMetal: 0 }, { uP: this.Pt });
    gl.bindVertexArray(this.vSpl);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.splBuf);
    gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, n * 16), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    if (this.hasMetal) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbM); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(this.pSplat.u.uMetal, 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      if (this.kind.dark) {
        gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.uniform1f(this.pSplat.u.uMetal, 2);
        for (const fb of this.fbD) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); }
      }
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    this.dirty = true;
  }

  /* ---------- 立て掛け: CPU estimate of pooled ink, drips run down ---------- */
  setVertical(on) {
    if (on && !this.grid) {
      const cs = 8, gw = Math.ceil(this.W / cs), gh = Math.ceil(this.H / cs);
      this.grid = { cs, gw, gh, w: new Float32Array(gw * gh), age: new Float32Array(gw * gh), ink: new Float32Array(gw * gh * 4), met: new Uint8Array(gw * gh), cool: new Float32Array(gw) };
    } else if (!on) { this.grid = null; }
  }
  _gridAdd(s, o) {
    const g = this.grid, cs = g.cs, st = this.stroke;
    const x0 = s[o], y0 = s[o + 1], x1 = s[o + 2], y1 = s[o + 3], r = Math.max(s[o + 4], s[o + 5]);
    const len = Math.hypot(x1 - x0, y1 - y0), dw = st.wk * s[o + 7] * Math.abs(s[o + 6]) * (2 * r) / (len + 2 * r);
    if (dw <= 0) return;
    const a = clamp(Math.floor((Math.min(x0, x1) - r) / cs), 0, g.gw - 1), b = clamp(Math.floor((Math.max(x0, x1) + r) / cs), 0, g.gw - 1);
    const c = clamp(Math.floor((Math.min(y0, y1) - r) / cs), 0, g.gh - 1), d = clamp(Math.floor((Math.max(y0, y1) + r) / cs), 0, g.gh - 1);
    const vx = x1 - x0, vy = y1 - y0, vv = vx * vx + vy * vy;
    for (let gy = c; gy <= d; gy++) for (let gx = a; gx <= b; gx++) {
      const px = (gx + 0.5) * cs, py = (gy + 0.5) * cs;
      let h = vv > 1e-6 ? ((px - x0) * vx + (py - y0) * vy) / vv : 0; h = clamp(h, 0, 1);
      const ex = px - x0 - vx * h, ey = py - y0 - vy * h;
      if (ex * ex + ey * ey > r * r) continue;
      const k = gy * g.gw + gx;
      g.w[k] = Math.min(this.params.wmax || 2.3, g.w[k] + dw);
      const thin = st.metal === 3 ? 1 : st.dens * Math.pow(st.dens, 0.9); // 薄墨: the run-off is mostly water
      g.ink[k * 4] = st.A[0] * thin; g.ink[k * 4 + 1] = st.A[1] * thin; g.ink[k * 4 + 2] = st.A[2] * thin; g.met[k] = st.metal || 0;
    }
  }
  _gridStep(rand) {
    const g = this.grid, p = this.params, thr = p.dripThr, loss = p.gridAbs;
    for (let i = 0; i < g.w.length; i++) {
      if (g.w[i] <= 0) continue;
      g.w[i] = Math.max(0, g.w[i] - loss);
      g.age[i] = g.w[i] > thr ? g.age[i] + STEP : 0;
    }
    for (let x = 0; x < g.gw; x++) if (g.cool[x] > 0) g.cool[x] -= STEP;
    if (((this.simTime * 60) | 0) % 3) return;
    const cs = g.cs, span = Math.max(2, Math.round(12 * this.ppm / cs)), side = Math.max(1, Math.round(4 * this.ppm / cs));
    for (let gy = g.gh - 2; gy >= 1; gy--) for (let gx = 1; gx < g.gw - 1; gx++) {
      const k = gy * g.gw + gx;
      if (g.age[k] < 0.3 || g.cool[gx] > 0) continue;
      // the pool's low edge in this column, then gather the excess around it into one drip
      let by = gy; while (by + 1 < g.gh && g.w[(by + 1) * g.gw + gx] > thr * 0.5) by++;
      let vol = 0;
      for (let xx = Math.max(0, gx - side); xx <= Math.min(g.gw - 1, gx + side); xx++)
        for (let yy = Math.max(0, by - 6); yy <= by; yy++) {
          const kk = yy * g.gw + xx, ex = Math.max(0, g.w[kk] - thr * 0.6);
          vol += ex; g.w[kk] -= ex; g.age[kk] = 0;
        }
      if (vol <= 0.2) continue;
      this.drips.push({ x: (gx + 0.25 + rand() * 0.5) * cs, y: (by + 0.9) * cs, v: 0, vol: vol * cs * cs * p.dripVol, ink: [g.ink[k * 4], g.ink[k * 4 + 1], g.ink[k * 4 + 2]], met: g.met[k], age: 0, ph: rand() * 100, lk: 0.6 + rand() * 0.9 });
      for (let j = -span; j <= span; j++) if (gx + j >= 0 && gx + j < g.gw) g.cool[gx + j] = 1.8 + rand() * 1.6;
    }
  }
  _dripStep(out) {
    let n = 0;
    const p = this.params, ppm = this.ppm;
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      d.age += STEP;
      const rw = clamp(0.2 * Math.sqrt(d.vol), 0.45 * ppm, 1.5 * ppm);
      if (!d.r0) d.r0 = rw;
      const vt = clamp(p.dripSpeed * Math.sqrt(d.vol) / ppm, 0, 90 * ppm);
      d.v += (vt - d.v) * 0.12;
      const ds = d.v * STEP;
      const x0 = d.x, y0 = d.y;
      d.y += ds; d.x += (Math.sin(d.ph + d.y * 0.07) * 0.035 + Math.sin(d.ph * 2.3 + d.y * 0.017) * 0.05) * ds;
      d.vol -= 2 * rw * ds * p.dripLoss * d.lk + d.vol * 0.01;
      const end = d.vol < 1.2 * ppm * ppm || (d.age > 0.25 && d.v < 2 * ppm) || d.y > this.H + 4;
      const o = n * 16;
      out[o] = x0; out[o + 1] = y0; out[o + 2] = d.x; out[o + 3] = d.y;
      // each frame lays a capsule from the last position: while the drip is still slow they pile up
      // on the same spot, so scale the deposit by how far it actually moved (else 紅 piles up to black)
      const fr = end ? 1 : clamp(ds / (2 * rw), 0.04, 1);
      out[o + 4] = end ? Math.max(rw * 1.6, d.r0 * 1.05) : rw; out[o + 5] = end ? 1.6 : 0.8 * fr; out[o + 6] = end ? 0.9 : 0.55 * fr; out[o + 7] = Math.random();
      out[o + 8] = 5; out[o + 9] = end ? 0.06 : 0.02; out[o + 10] = d.met || 0; out[o + 11] = 0;
      out[o + 12] = d.ink[0]; out[o + 13] = d.ink[1]; out[o + 14] = d.ink[2]; out[o + 15] = p.wetK;
      n++;
      if (end) this.drips.splice(i, 1);
      if (n * 16 >= out.length) break;
    }
    return n;
  }

  /* ---------- one 1/60 s step of the wet layer ---------- */
  step(rand, scratch) {
    const gl = this.gl, p = this.params;
    if (this.grid) {
      this._gridStep(rand);
      if (this.drips.length) { const n = this._dripStep(scratch); this.splat(scratch, n); }
    }
    const act = [], off = [];
    for (let t = 0; t < this.nT; t++) {
      const a = this.activeUntil[t] > this.simTime;
      if (a) act.push(t); else if (this.wasActive[t]) off.push(t);
      this.wasActive[t] = a ? 1 : 0;
    }
    if (off.length) {
      this._ensureSaved(off);
      const d = this._rects(off.length);
      off.forEach((t, i) => { const o = i * 6; d[o] = (t % this.tx) * TS; d[o + 1] = Math.floor(t / this.tx) * TS; d[o + 2] = TS; d[o + 3] = TS; d[o + 4] = d[o]; d[o + 5] = d[o + 1]; });
      // settled tiles: bind leftover pigment, dry the paper (via the spare buffers, then back)
      const nx = 1 - this.cur;
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbS[nx]); gl.viewport(0, 0, this.W, this.H);
      this._use(this.pFlush, { uTarget: [this.W, this.H] }, { uW: this.Wt[this.cur], uD: this.Dt[this.cur] });
      this._drawTiles(d, off.length);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbS[this.cur]);
      this._use(this.pSave, { uTarget: [this.W, this.H] }, { uW: this.Wt[nx], uD: this.Dt[nx] });
      this._drawTiles(d, off.length);
      this.dirty = true;
    }
    if (act.length) {
      this._ensureSaved(act);
      const d = this._rects(act.length);
      act.forEach((t, i) => { const o = i * 6; d[o] = (t % this.tx) * TS; d[o + 1] = Math.floor(t / this.tx) * TS; d[o + 2] = TS; d[o + 3] = TS; d[o + 4] = d[o]; d[o + 5] = d[o + 1]; });
      gl.disable(gl.BLEND);
      const sub = p.sub || 3, h = STEP / sub;
      const u = {
        uTarget: [this.W, this.H], uMax: { i: [this.W - 1, this.H - 1] },
        uFlow: p.flow, uTheta: p.theta, uPhi: p.phi, uPhiF: p.phiF, uAbs: p.abs * h, uAbsMin: p.absMin * h, uDep: p.dep * h, uDepAbs: p.depAbs,
        uEdge: p.edge * h, uDampGain: p.dampGain, uDampDecay: p.dampDecay * h, uGlue: p.glue, uGrav: this.grid ? p.grav : 0, uGlueTint: p.glueTint,
      };
      for (let k = 0; k < sub; k++) {
        const nx = 1 - this.cur;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbS[nx]); gl.viewport(0, 0, this.W, this.H);
        this._use(this.pSim, u, { uW: this.Wt[this.cur], uD: this.Dt[this.cur], uP: this.Pt });
        this._drawTiles(d, act.length);
        this.cur = nx;
      }
      this.dirty = true;
    }
    this.simTime += STEP;
  }

  /* 落款: a canvas of the sheet's size (this.W × this.H) whose red channel is the seal's coverage; null removes it */
  setSeal(canvas) {
    const gl = this.gl;
    this.hasSeal = canvas ? 1 : 0;
    if (canvas) {
      gl.bindTexture(gl.TEXTURE_2D, this.St);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W, this.H, gl.RED, gl.UNSIGNED_BYTE, canvas);
    }
    this.dirty = true;
  }
  setGuide(canvas) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.Gt);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    this.dirty = true;
  }

  /* view: {rect:[x,y,w,h] device px, bg:[r,g,b] lin, guide, guideTint, grid, shadow} */
  render(v, mode, w, h) {
    const gl = this.gl;
    if (mode) { gl.bindFramebuffer(gl.FRAMEBUFFER, v.fb); gl.viewport(0, 0, w, h); }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height); }
    gl.disable(gl.BLEND);
    this._use(this.pComp, {
      uCanvas: mode ? [w, h] : [this.canvas.width, this.canvas.height], uSim: [this.W, this.H], uRect: mode ? [0, 0, w, h] : v.rect,
      uStrokeA: this.inStroke ? this.strokeA : [0, 0, 0], uPaper: this.kind.paperLin, uBg: v.bg, uGuideTint: v.guideTint,
      uGuide: v.guide, uGrid: v.grid, uShadow: v.shadow, uMode: mode ? 1 : 0, uBorder: this.kind.border ? 1 : 0, uSeal: this.hasSeal, uUnify: this.params.unify ? 1 : 0, uMatte: this.params.matte ? 1 : 0,
      uHasM: this.hasMetal ? 1 : 0, uMet: this.inStroke ? this.strokeM : [0, 0, 0, 0], uDarkP: this.kind.dark ? 1 : 0, uGridTint: v.gridTint || [0, 0, 0],
    }, { uMt: this.Mt, uW: this.Wt[this.cur], uD: this.Dt[this.cur], uC: this.Ct, uP: this.Pt, uG: this.Gt, uS: this.St });
    gl.bindVertexArray(this.vFull);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    if (!mode) this.dirty = false;
  }
  /* the sheet's pigment as 8-bit RGBA rows in GL order (for saving between visits) */
  snapshot() {
    const gl = this.gl, w = this.W, h = this.H * (this.hasMetal ? 2 : 1);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND);
    this._use(this.pEnc, { uH: this.H }, { uMt: this.Mt, uW: this.Wt[this.cur], uD: this.Dt[this.cur] });
    gl.bindVertexArray(this.vFull); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    const px = new Uint8ClampedArray(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.deleteFramebuffer(fb); gl.deleteTexture(t);
    return { w, h, data: px };
  }
  /* load a snapshot (any size: it is resampled) as dry ink; becomes the base that undo can't go past */
  restore(source) {
    const gl = this.gl;
    const two = source.height / source.width > 1.5 * this.H / this.W ? 1 : 0; // see snapshot: the metal follows the ink
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // both ping-pong buffers: the sim swaps them per tile, so a stale one shows up as flickering squares
    gl.disable(gl.BLEND);
    for (const fb of this.fbS) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, this.W, this.H);
      this._use(this.pDec, { uSim: [this.W, this.H], uMetal: 0, uTwo: two }, { uI: t });
      gl.bindVertexArray(this.vFull); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    }
    if (two) this.hasMetal = true;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbM); gl.viewport(0, 0, this.W, this.H);
    this._use(this.pDec, { uSim: [this.W, this.H], uMetal: 1, uTwo: two }, { uI: t });
    gl.bindVertexArray(this.vFull); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    gl.deleteTexture(t);
    this.activeUntil.fill(0); this.wasActive.fill(0); this.drips.length = 0;
    if (this.grid) this.grid.w.fill(0);
    this.dirty = true;
  }
  /* finished piece as RGBA pixels (rows top→bottom) */
  exportPixels(scale) {
    const gl = this.gl, w = Math.round(this.W * scale), h = Math.round(this.H * scale);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    this.render({ fb, rect: [0, 0, w, h], bg: [1, 1, 1], guideTint: [1, 1, 1], guide: 0, grid: 0, shadow: 0 }, 1, w, h);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.deleteFramebuffer(fb); gl.deleteTexture(t);
    // framebuffer row 0 is the bottom of the composite (gl_FragCoord y up, flipped in shader) → flip
    const row = w * 4, outp = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) outp.set(px.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    this.dirty = true;
    return { w, h, data: outp };
  }
}
