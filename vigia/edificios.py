"""Genera app/public/edificios/*.json con los contornos libres de Microsoft (ODbL). Alturas decorativas."""
import sys,csv,gzip,json,math,urllib.request,io,random
from concurrent.futures import ThreadPoolExecutor
from analisis import LUGARES
import os
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","app","public","edificios","")
os.makedirs(OUT,exist_ok=True); os.makedirs("msb",exist_ok=True)
def qk(la,lo,z=9):
    n=2**z; x=int((lo+180)/360*n); y=int((1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*n)
    return "".join(str(((x>>i)&1)+2*((y>>i)&1)) for i in range(z-1,-1,-1))
idx=urllib.request.urlopen("https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv",timeout=60).read().decode()
R=480 # m: solo el centro, que es lo que se dibuja
need={}
for k,(n,la,lo) in LUGARES.items():
    d=R/111000
    for a in(-d,d):
        for o in(-d,d): need.setdefault(qk(la+a,lo+o),set()).add(k)
rows=[r for r in csv.DictReader(io.StringIO(idx)) if r["Location"] in("Ecuador","Peru") and r["QuadKey"].lstrip("0") in {q.lstrip("0") for q in need}]
print([(r["Location"],r["QuadKey"],r["Size"]) for r in rows])
def baja(r):
    f="msb/"+r["Location"]+r["QuadKey"]+".gz"
    if not os.path.exists(f): open(f,"wb").write(urllib.request.urlopen(r["Url"],timeout=100).read())
    return f
with ThreadPoolExecutor(4) as ex: fs=list(ex.map(baja,rows))
C={k:[] for k in LUGARES}
for f in fs:
    for l in gzip.open(f,"rt",encoding="utf-8"):
        c=json.loads(l)["geometry"]["coordinates"][0]; x,y=c[0]
        for k,(n,la,lo) in LUGARES.items():
            dx=(x-lo)*111000;dy=(y-la)*110600
            if dx*dx+dy*dy<R*R: C[k].append((math.hypot(dx,dy),c)); break
for k,(n,la,lo) in LUGARES.items():
    sal=[]; rnd=random.Random(k)
    for d,c in sorted(C[k],key=lambda q:q[0])[:9000]:
        p=[(round((x-lo)*1e6),round((y-la)*1e6)) for x,y in c[:-1]]
        area=abs(sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(p,p[1:]+p[:1])))/2*0.0123
        if area<25: continue
        # altura decorativa: mas alto hacia el centro, con variacion
        cen=max(0,1-d/1100); h=rnd.uniform(5,10)+rnd.random()**2.2*42*cen**1.3
        if area>900: h=min(h,rnd.uniform(9,16))
        sal.append([round(h),rnd.randrange(6)]+[q for v in p for q in v])
    t=json.dumps({"c":[lo,la],"e":sal},separators=(",",":")); open(OUT+k+".json","w").write(t)
    print(k,len(C[k]),len(sal),len(t)//1024,"KB gz",len(gzip.compress(t.encode()))//1024)
