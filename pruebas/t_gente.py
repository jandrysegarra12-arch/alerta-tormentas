# lluvia confirmada por cinco personas y aciertos de los avisos
import sys,json; sys.path.insert(0, "vigia")
import os; os.environ.setdefault("APP_URL","x"); os.environ.setdefault("CLAVE_VIGIA","x")
import ajuste, vigia
from collections import defaultdict
from datetime import datetime,timezone,timedelta
H=1_800_000_000; conf=defaultdict(lambda:.8); R=lambda q,v,ip,m=5,l="machala",o="app",z=None: dict(quien=q,v=v,ip=ip,t=H-m*60,lugar=l,origen=o,z=z)
ok=lambda n,a,b: print("BIEN" if a==b else "MAL ",n,a)
C=lambda f,c=conf: ajuste.confirmada(f,"machala",H,c)
cinco=[R("a",2,"1"),R("b",2,"2"),R("c",2,"3"),R("d",2,"1"),R("e",2,"2")]
ok("cinco fuertes, tres redes",C(cinco),5); ok("solo cuatro",C(cinco[:4]),0); ok("solo tres",C(cinco[:3]),0); ok("misma red",C([dict(x,ip="1") for x in cinco]),0); ok("dos redes",C([dict(x,ip=str(i%2)) for i,x in enumerate(cinco)]),0)
ok("una persona cinco veces",C([R("a",2,str(i),i) for i in (1,9,16,25,31)]),0); ok("llueve poco no cuenta",C([dict(x,v=1) for x in cinco]),0)
ok("cinco si y cinco no",C(cinco+[R(q,0,"9") for q in "vwxyz"]),0); ok("viejos",C([dict(x,t=H-3000) for x in cinco]),0); ok("otra ciudad",C([dict(x,lugar="pasaje") for x in cinco]),0)
ok("se arrepiente",C(cinco+[R("a",0,"1",1)]),0); mala=defaultdict(lambda:.8,a=.1); ok("quien siempre falla no cuenta",C(cinco,mala),0)
Z=lambda av: json.dumps(dict(tope=-50,r15=0,r30=0,pm=.2,av=av)); h=lambda n: n*60
f=[R("a",1,"1",h(1),z=Z(1)),R("b",1,"1",h(1)-2,z=Z(0)),R("a",0,"1",h(3),z=Z(1)),R("a",2,"1",h(5),z=Z(0)),R("a",0,"1",h(7),z=Z(0)),R("a",1,"1",h(9),z=json.dumps(dict(tope=-50,r15=0,r30=0,pm=.2)))]
r=ajuste.aciertos(f); ok("aciertos",{k:r[k] for k in("casos","llovio","avisaba","ambas")},dict(casos=4,llovio=2,avisaba=2,ambas=1)); ok("sin datos",ajuste.aciertos([])["casos"],0)
now=datetime(2026,12,29,18,0,tzinfo=timezone.utc)
def est(conf=0,niv=1): 
    return dict(lugares={k:dict(nivel=niv if k=="machala" else 1,tipo="aqui" if niv>1 and k=="machala" else "nada",eta=0 if niv>1 else None,rayos30=0,rayo_km=99,titulo=f"T {k}",texto="x",**({"confirma":3} if conf and k=="machala" else {})) for k in vigia.LUGARES},pronostico={},inamhi={},inundacion={})
tip=lambda e:[x["tipo"] for x in e if x["tipo"]!="resumen"]
e1=est(1); a=vigia.decidir_avisos(e1,None,now); ok("sale el aviso",tip(a),["gente"]); 
b=vigia.decidir_avisos(est(1),e1,now+timedelta(minutes=10)); ok("no se repite a los 10 min",tip(b),[])
e2=est(1);e2["otros"]=e1["otros"];e2["avisos"]=e1["avisos"]; ok("otra vez a las 3 h",tip(vigia.decidir_avisos(est(1),e2,now+timedelta(minutes=185))),["gente"])
P=lambda u,h=13,l=a: vigia.para(dict(dict(lugares=["machala"]),**u),l,h)
ok("le llega",P({}),["gente"]); ok("solo fuertes tambien",P({"minimo":3}),["gente"]); ok("otra ciudad no",P({"lugares":["cuenca"]}),[]); ok("en silencio no",P({"silencio":[22,6]},23),[])
ok("con aviso de tormenta no se duplica",P({},13,a+[dict(tipo="tormenta",lugar="machala",nivel=3,imp=2)]),["tormenta"])
# reporte de lluvia fuerte del dueño: basta si hay una tormenta encima. Los numeros son los de Santa Rosa el 31 de diciembre de 2026 a las 15:34
SR,nom="santa-rosa","Santa Rosa"
def hoy(filas,at=now,previo=None,**q):
    e=dict(nivel=2,grado=1,tipo="aqui",eta=0,clase="exterior",activa=None,tope=-56.1,rayos15=0,rayos30=0,rayo_km=47,mmh=2,h60=[8,10,11,12,13,14,15],nombre=nom,frase60="",titulo="Nube",texto="Zona exterior de una tormenta sobre la ciudad.",frase="Continuará al menos hasta 16:00."); e.update(q)
    s=at.timestamp(); g=ajuste.recientes(filas,SR,s,conf)[1]; vigia.rematar(e,nom,None,g,at); vigia.confirmar(e,SR,nom,g,filas,conf,at)
    x=est(); x["lugares"][SR]=e; return e,vigia.decidir_avisos(x,previo,at),x
def rep(v,m,quien="jefe",dueno=1,at=now): return dict(quien=quien,v=v,ip="1",t=at.timestamp()-m*60,lugar=SR,origen="app",z=None,**({"dueno":1} if dueno else {}))
e,a,x=hoy([rep(2,3)]); ok("dueño: sale el aviso",[(q["tipo"],q["imp"]) for q in a if q["tipo"]=="tormenta"],[("tormenta",2)]); ok("dueño: titulo",e["titulo"],"Llueve fuerte en Santa Rosa"); ok("dueño: texto",e["texto"].startswith("Lluvia según 1 persona."),True)
Q=lambda u,l=a,h=13: vigia.para(dict(dict(lugares=[SR]),**u),l,h); ok("llega a todos",Q({}),["tormenta"]); ok("y a quien pidio solo fuertes",Q({"minimo":3}),["tormenta"]); ok("a otra ciudad no",Q({"lugares":["cuenca"]}),[])
L=now+timedelta(minutes=10); ok("a los 10 min no se repite el aviso","tormenta" in tip(hoy([rep(2,13,at=L)],L,x)[1]),False)
ok("otra persona sola no basta",tip(hoy([rep(2,3,"ana",0)])[1]),[]); ok("cuatro personas tampoco",tip(hoy([rep(2,3,q,0) for q in "abcd"])[1]),[]); ok("dueño: llueve poco no basta",tip(hoy([rep(1,3)])[1]),[]); ok("dueño: reporte viejo no",tip(hoy([rep(2,45)])[1]),[]); ok("dueño: se corrige",tip(hoy([rep(2,20),rep(0,3)])[1]),[])
ok("sin tormenta encima no",tip(hoy([rep(2,3)],nivel=1,tipo="nada",eta=None,grado=0)[1]),[]); ok("tormenta en camino no",tip(hoy([rep(2,3)],tipo="viene",eta=25)[1]),[])
e,a,_=hoy([rep(2,3),rep(0,2,"ana",0)]); ok("una persona en contra no lo quita",(tip(a),e["titulo"],e["llueve"]["fuerte"],e["frase"].startswith("Ya llueve.")),(["tormenta"],"Llueve fuerte en Santa Rosa",True,True))
e,a,_=hoy([rep(2,3)],grado=3,titulo="Tormenta fuerte en Santa Rosa",clase="nucleo"); ok("conserva el titulo de tormenta fuerte",(tip(a),e["titulo"]),(["tormenta"],"Tormenta fuerte en Santa Rosa"))
