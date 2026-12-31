# ajuste automatico con los reportes: aprende solo cuando hay motivo
import sys,json; sys.path.insert(0, "vigia")
import numpy as np, ajuste as a
a.PESOS=(-1.5,.5,.95,-.2,.1)
L=["santa-rosa","machala","cuenca"]; g=np.random.default_rng(3)
def crear(sesgo,dias,ruido=0.05,mentiroso=False,personas=4):
    F=[];t0=1_790_000_000
    for d in range(dias):
        for h in range(5):
            t=t0+d*86400+h*5400; k=L[g.integers(3)]; z=dict(tope=float(g.uniform(-75,0)),r15=int(g.integers(0,5)),r30=int(g.integers(0,12)),pm=float(g.uniform(.03,.5)))
            llueve=g.random()<a._s(a.partida(z)+sesgo.get(k,0))
            for q in range(g.integers(1,personas+1)): F.append(dict(t=t+int(g.integers(0,900)),lugar=k,quien=f"p{q}",v=int(llueve!=(g.random()<ruido)),origen="aviso",z=json.dumps(z)))
            if mentiroso: F.append(dict(t=t+30,lugar=k,quien="malo",v=int(not llueve),origen="aviso",z=json.dumps(z)))
    return F
r=a.aprender([],L); assert not r["activo"] and r["corre"]["machala"]==0
r=a.aprender(crear({},4),L); assert not r["activo"],r        # pocos dias: no toca nada
R=[a.aprender(crear({},25),L) for _ in range(12)]; print("sin sesgo: se activa",sum(x["activo"] for x in R),"de 12; mayor corrimiento %.2f"%max(max(map(abs,x["corre"].values())) if x["activo"] else 0 for x in R))
R=[a.aprender(crear({"machala":-1.5,"santa-rosa":-.2},30),L) for _ in range(12)]; print("machala exagera: activa",sum(x["activo"] for x in R),"de 12",{k:round(np.mean([x["corre"][k] for x in R if x["activo"]]),2) for k in L},"perdida",R[0].get("antes"),R[0].get("despues"))
r=a.aprender(crear({},20,mentiroso=True,personas=5),L); print("confianza del que siempre miente %.2f, de una persona normal %.2f"%(r["conf"]["malo"],r["conf"]["p0"])); assert r["conf"]["malo"]<.15<.6<r["conf"]["p0"]
r=a.aprender(crear({"santa-rosa":-1.5},10),L); assert not r["activo"],r        # con diez dias todavia no se corrige, aunque parezca que hace falta
# un solo desacuerdo con el aeropuerto a los 12 minutos no quita la confianza; varios seguidos si
D=lambda n: a.confianza([x for i in range(n) for x in (dict(t=1_790_000_000+i*7200,lugar="santa-rosa",quien="aeropuerto",v=1,origen="aeropuerto",z=None),dict(t=1_790_000_720+i*7200,lugar="santa-rosa",quien="yo",v=0,origen="app",z=None))])["yo"]
print("confianza despues de 1, 3 y 8 desacuerdos: %.2f %.2f %.2f"%(D(1),D(3),D(8))); assert D(1)>=.55 and D(3)<.4 and D(8)<.05
# respuestas recientes
T=2_000_000_000; f=lambda q,v,m,o="app",k="machala":dict(t=T-m*60,lugar=k,quien=q,v=v,origen=o,z=None); c=r["conf"].__class__(lambda:.8)
e,n=a.recientes([f("a",0,2),f("b",0,5),f("c",0,8),f("a",1,20),f("x",1,60),f("y",1,3,k="cuenca")],"machala",T,c); print("tres dicen que no: empuje %.2f"%e,n); assert n==dict(n=3,si=0,fuerte=0) and e<-1.8
p0=a.proxima_hora([-65]*7,1,4,[.4]*7); p1=a.proxima_hora([-65]*7,1,4,[.4]*7,0,e); print([round(100*x) for x in p0],[round(100*x) for x in p1]); assert p1[0]<p0[0]/2 and p1[6]>p1[0]
e,n=a.recientes([f("a",2,2),f("b",2,5),f("c",1,1)],"machala",T,c); assert n["fuerte"]==2 and e>2
# lluvia en los alrededores del aeropuerto: no suma ni resta, y deja sin efecto a la observacion seca de antes
X=lambda m,cerca=False,z=None: dict(t=T-m*60,lugar="machala",quien="aeropuerto",v=0,origen="aeropuerto",z=z,cerca=cerca); P=lambda *l: a.recientes(list(l),"machala",T,c)[0]
assert P(X(5))<-1.5 and P(X(5,True))==0 and P(X(50),X(5,True))==0 and P(X(5,z='{"cerca":1}'))==0 and P(f("a",2,3),X(5,True))==P(f("a",2,3))>0
N=lambda z: a.confianza([dict(X(12*i),z=z) for i in range(1,9)]+[f("yo",1,12*i) for i in range(1,9)])["yo"]
assert N(None)<.05 and N('{"cerca":1}')==.8        # reportar lluvia mientras el aeropuerto la ve al lado no quita confianza
print("ok")
