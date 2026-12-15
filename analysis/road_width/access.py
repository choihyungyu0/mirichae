import json,numpy as np,pandas as pd,time
from shapely.geometry import shape
from shapely.affinity import scale
from shapely.ops import unary_union
from shapely.strtree import STRtree
import os
HERE=os.path.dirname(os.path.abspath(__file__)); D=os.path.join(HERE,'..','..','data')+os.sep  # 이 저장소 기준
OUT=HERE+os.sep  # 결과는 이 폴더에
g=json.load(open(D+'namgu_parcels.geojson',encoding='utf-8'))
kx=111320*np.cos(np.radians(35.84)); ky=110540
P={}; roads=[]
for f in g['features']:
    jb=f['properties']['jibun']; jm=jb.split()[-1] if ' ' in jb else ''
    s=scale(shape(f['geometry']),xfact=kx,yfact=ky,origin=(0,0)).buffer(0)
    P[f['properties']['pnu']]=s
    if jm=='도': roads.append(s)
U=unary_union([s.buffer(0.15) for s in roads]).buffer(-0.15)
W=U.buffer(-2.0).buffer(2.0)           # 폭 4m 이상인 도로 면(열림 연산)
wparts=list(getattr(W,'geoms',[W])); wt=STRtree(wparts)
aparts=list(getattr(U,'geoms',[U])); at=STRtree(aparts)
def touch(s,parts,tree,tol):
    b=s.buffer(tol)
    return any(parts[j].intersects(b) for j in tree.query(b))
T=pd.read_csv(D+'namgu_title.csv',dtype=str,encoding='utf-8-sig'); T=T[T.main_atch=='주건축물']
J=pd.read_csv(D+'gosi_judge.csv',dtype=str,encoding='utf-8-sig').drop_duplicates(['pilot_zone','pnu'])
def score(r):
    for th,s in ((0.4,10),(0.5,8),(0.6,6),(0.7,4),(0.8,2)):
        if r<=th: return s
    return 0
rows=[]; allres={}
for tol in (0.5,1.0):
    w={p:touch(P[p],wparts,wt,tol) for p in T.pnu.unique() if p in P}
    a={p:touch(P[p],aparts,at,tol) for p in T.pnu.unique() if p in P}
    Tm=T[T.pnu.isin(w)].copy(); Tm['wide']=Tm.pnu.map(w); Tm['any']=Tm.pnu.map(a)
    allres[tol]=w  # 필지별 4m 이상 도로 접함 (화면용, collect/build_road_web.py)
    print(f'허용 {tol}m · 남구 전체 주건축물 {len(Tm)}동: 4m 이상 도로 접함 {Tm.wide.mean():.3f}, 도로 지목 필지 접함 {Tm["any"].mean():.3f}')
    for z,gz in J.groupby('pilot_zone'):
        zt=Tm[Tm.pnu.isin(gz.pnu)]
        if len(zt)<5: rows.append((tol,z,len(zt),None,None,None)); continue
        r=zt.wide.mean(); rows.append((tol,z,len(zt),round(float(r),3),score(r),round(float(zt['any'].mean()),3)))
Z=pd.DataFrame(rows,columns=['허용거리','구역','주건축물','4m 이상 접도율','배점','도로 필지 접함 비율']); print(Z.to_string(index=False))
Z.to_csv(OUT+'access_zone.csv',index=False,encoding='utf-8-sig')
pd.DataFrame({'pnu':list(allres[0.5]),'wide4m':[int(v) for v in allres[0.5].values()]}).sort_values('pnu').to_csv(OUT+'access_pnu.csv',index=False,encoding='utf-8-sig')
