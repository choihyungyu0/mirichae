import json,numpy as np,pandas as pd,time
from shapely.geometry import shape
from shapely.affinity import scale
from shapely.ops import unary_union
from shapely.strtree import STRtree
from shapely.prepared import prep
import os
HERE=os.path.dirname(os.path.abspath(__file__)); D=os.path.join(HERE,'..','..','data')+os.sep  # 이 저장소 기준
OUT=HERE+os.sep  # 결과는 이 폴더에
g=json.load(open(D+'namgu_parcels.geojson',encoding='utf-8'))
kx=111320*np.cos(np.radians(35.84)); ky=110540
rows=[]
for f in g['features']:
    jb=f['properties']['jibun']; jm=jb.split()[-1] if ' ' in jb else ''
    if jm=='도': rows.append((f['properties']['pnu'],scale(shape(f['geometry']),xfact=kx,yfact=ky,origin=(0,0)).buffer(0)))
R=pd.DataFrame(rows,columns=['pnu','geom'])
t=time.time(); U=unary_union([s.buffer(0.15) for s in R.geom]).buffer(-0.15); print('union',round(time.time()-t),'s', U.geom_type, len(getattr(U,'geoms',[U])))
depths=[1.0,1.5,2.0,3.0,4.0,6.0]
loc=np.zeros(len(R))
for d in depths:
    E=U.buffer(-d); parts=list(getattr(E,'geoms',[E])); tree=STRtree(parts)
    hit=np.zeros(len(R),bool)
    for i,s in enumerate(R.geom):
        for j in tree.query(s):
            if parts[j].intersects(s): hit[i]=True; break
    loc[hit]=2*d; print('깊이',d,'→ 폭',2*d,'m 이상인 필지',int(hit.sum()))
R['w_merged_ge']=loc
old=pd.read_csv(OUT+'road_width.csv',dtype={'pnu':str}); R=R.merge(old[['pnu','area','w_core','w_ap','len']],on='pnu')
R['narrow_parcel']=R.w_core<4; R['narrow_merged']=R.w_merged_ge<4
print('필지 단독 기준 4m 미만(길이)',round(float(R.len[R.narrow_parcel].sum()/R.len.sum()),3),'병합 기준',round(float(R.len[R.narrow_merged].sum()/R.len.sum()),3))
print('필지 단독으론 좁지만 병합하면 4m 이상',int((R.narrow_parcel&~R.narrow_merged).sum()),'필지 /',len(R))
# 길이는 면적 ÷ 병합 폭 하한(최소 1m)로 다시
R['len2']=R.area/np.where(R.w_merged_ge>0,np.maximum(R.w_merged_ge,R.w_core),R.w_core.clip(lower=0.5))
J=pd.read_csv(D+'gosi_judge.csv',dtype=str,encoding='utf-8-sig').drop_duplicates(['pilot_zone','pnu'])
def score(r):
    for th,s in ((0.5,10),(0.4,8),(0.3,6),(0.2,4),(0.1,2)):
        if r>=th: return s
    return 0
out=[]
for z,gz in J.groupby('pilot_zone'):
    zr=R[R.pnu.isin(gz.pnu)]
    a=zr.len[zr.narrow_parcel].sum()/zr.len.sum(); b=zr.len2[zr.narrow_merged].sum()/zr.len2.sum(); c=zr.area[zr.narrow_merged].sum()/zr.area.sum()
    out.append((z,len(zr),round(float(a),3),score(a),round(float(b),3),score(b),round(float(c),3)))
Z=pd.DataFrame(out,columns=['구역','도로 필지','필지 단독 점유율','배점','병합 후 점유율(길이)','배점2','병합 후 면적 비율'])
print(Z.to_string(index=False))
Z.to_csv(OUT+'road_zone2.csv',index=False,encoding='utf-8-sig'); R.drop(columns='geom').to_csv(OUT+'road_width2.csv',index=False,encoding='utf-8-sig')
