import json,numpy as np,pandas as pd
from shapely.geometry import shape
from shapely.affinity import scale
from shapely.ops import unary_union
import os
HERE=os.path.dirname(os.path.abspath(__file__)); D=os.path.join(HERE,'..','..','data')+os.sep  # 이 저장소 기준
OUT=HERE+os.sep  # 결과는 이 폴더에
g=json.load(open(D+'namgu_parcels.geojson',encoding='utf-8'))
kx=111320*np.cos(np.radians(35.84)); ky=110540
rows=[]
for f in g['features']:
    jb=f['properties']['jibun']; jm=jb.split()[-1] if ' ' in jb else ''
    s=scale(shape(f['geometry']),xfact=kx,yfact=ky,origin=(0,0))
    rows.append((f['properties']['pnu'],jm,s))
P=pd.DataFrame(rows,columns=['pnu','jimok','geom'])
R=P[P.jimok=='도'].copy()
def w_ap(s):  # 면적 ÷ (둘레 ÷ 2)
    return 2*s.area/s.length
def w_buf(s): # 안쪽으로 깎아 사라지는 깊이의 두 배 (이분 탐색)
    lo,hi=0.0,60.0
    for _ in range(18):
        m=(lo+hi)/2
        if s.buffer(-m).is_empty: hi=m
        else: lo=m
    return 2*lo
def w_core(s): # 면적의 절반이 남는 깎기 깊이 기반(대표 폭): 띠 모양이면 깊이 d에서 남는 면적 ≈ A(1-2d/w)
    A=s.area; lo,hi=0.0,60.0
    for _ in range(18):
        m=(lo+hi)/2
        if s.buffer(-m).area< A/2: hi=m
        else: lo=m
    return 4*lo
R['area']=R.geom.map(lambda s:s.area); R['per']=R.geom.map(lambda s:s.length)
R['w_ap']=R.geom.map(w_ap); R['w_max']=R.geom.map(w_buf); R['w_core']=R.geom.map(w_core)
R['len']=R.area/R.w_core.clip(lower=0.3)
print('도로 필지',len(R),'전체',len(P))
print(R[['area','w_ap','w_core','w_max']].describe().round(2).loc[['25%','50%','75%','max']])
print('두 방법 상관',round(np.corrcoef(R.w_ap,R.w_core)[0,1],3),'차이 중앙값(m)',round(float(np.median(np.abs(R.w_ap-R.w_core))),2))
for nm in ('w_ap','w_core'):
    m=R[nm]<4; print(nm,'4m 미만 필지 비율',round(m.mean(),3),'길이 기준',round(float(R.len[m].sum()/R.len.sum()),3))
ag=((R.w_ap<4)==(R.w_core<4)).mean(); print('4m 기준 두 방법 일치',round(ag,3))
# 구역별
J=pd.read_csv(D+'gosi_judge.csv',dtype=str,encoding='utf-8-sig').drop_duplicates(['pilot_zone','pnu'])
print('judge rows',len(J),J.pilot_zone.value_counts().to_dict())
out=[]
def score(r):
    for th,s in ((0.5,10),(0.4,8),(0.3,6),(0.2,4),(0.1,2)):
        if r>=th: return s
    return 0
for z,gz in J.groupby('pilot_zone'):
    zr=R[R.pnu.isin(gz.pnu)]
    if len(zr)==0: out.append((z,0,None,None,None,None)); continue
    r1=zr.len[zr.w_core<4].sum()/zr.len.sum(); r2=zr.len[zr.w_ap<4].sum()/zr.len.sum()
    out.append((z,len(zr),round(float(zr.len.sum())),round(float(r1),3),round(float(r2),3),score(r1)))
Z=pd.DataFrame(out,columns=['구역','도로 필지','도로 길이(m)','4m 미만 점유율(깎기)','4m 미만 점유율(면적÷둘레)','배점'])
print(Z.to_string(index=False))
R.drop(columns='geom').to_csv(OUT+'road_width.csv',index=False,encoding='utf-8-sig'); Z.to_csv(OUT+'road_zone.csv',index=False,encoding='utf-8-sig')
json.dump({'n_road':int(len(R)),'median_w_core':round(float(R.w_core.median()),2),'median_w_ap':round(float(R.w_ap.median()),2),'agree_4m':round(float(ag),3),'corr':round(float(np.corrcoef(R.w_ap,R.w_core)[0,1]),3)},open(OUT+'road.json','w'),ensure_ascii=False)
