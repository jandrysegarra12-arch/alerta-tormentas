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
