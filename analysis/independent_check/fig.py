import json,numpy as np,pandas as pd,matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt, matplotlib.font_manager as fm
from sklearn.metrics import roc_auc_score
fp=[f for f in fm.findSystemFonts() if 'NotoSansCJK-Regular' in f][0]; fm.fontManager.addfont(fp); plt.rcParams['font.family']=fm.FontProperties(fname=fp).get_name(); plt.rcParams['axes.unicode_minus']=False
r=json.load(open('out/res.json')); pb=np.load('out/pb.npy'); y=np.load('out/y.npy')
d=pd.read_pickle('out/d.pkl'); d=d[d.x.notna()].reset_index(drop=True); lab=d[d.old.notna()].reset_index(drop=True)
g=lab.grnd_flr.fillna(lab.grnd_flr.median()).values
r['층수만(낮을수록 노후)']={'auc':round(roc_auc_score(y,-g),4)}
for th in (1,2,3):
    m=g<=th; r[f'규칙: 지상 {th}층 이하면 노후']={'acc':round(float(((m).astype(int)==y).mean()),4)}
json.dump(r,open('out/res.json','w'),ensure_ascii=False,indent=1)
print({k:v for k,v in r.items() if '층' in k})
names=['전부 노후로 찍기','이웃 8동 비율','층수만(낮을수록 노후)','로지스틱 (격자)','신경망 (격자)','랜덤포레스트 (격자)','부스팅 (격자)']
vals=[r[n]['auc'] for n in names]
fig,ax=plt.subplots(figsize=(7,3.6)); c=['#b0b0b0']*3+['#7fa7d9']*3+['#1f5fbf']
ax.barh([n.replace(' (격자)','') for n in names],vals,color=c); ax.set_xlim(0.45,1); ax.set_xlabel('AUC (250m 격자 5겹 교차검증)')
for i,v in enumerate(vals): ax.text(v+0.005,i,f'{v:.3f}',va='center')
ax.set_title('남구 건물 노후 여부 추정: 모델 비교 (23,152동)'); plt.tight_layout(); plt.savefig('out/fig1_models.png',dpi=160); plt.close()
fig,ax=plt.subplots(figsize=(4.2,3.8)); cal=[c for c in r['calibration'] if c[2] is not None]
ax.plot([0,1],[0,1],'--',color='#999'); ax.plot([c[0]+0.05 for c in cal],[c[2] for c in cal],'o-',color='#1f5fbf')
ax.set_xlabel('모델이 말한 노후 확률'); ax.set_ylabel('실제 노후 비율'); ax.set_title('확률 보정 곡선'); plt.tight_layout(); plt.savefig('out/fig2_calibration.png',dpi=160); plt.close()
KO={'grnd':'지상 층수','ugrnd':'지하 층수','area_log':'연면적','hhld':'세대·가구 수','main':'주건축물 여부','pu_04':'용도: 제2종근린생활','nb8_old':'이웃 8동 노후 비율','far':'연면적÷필지면적'}
imp=r['importance'][::-1]; fig,ax=plt.subplots(figsize=(6,3.4)); ax.barh([KO.get(a,a) for a,b in imp],[b for a,b in imp],color='#1f5fbf'); ax.set_xlabel('빼면 떨어지는 AUC (순열 중요도)'); ax.set_title('무엇을 보고 판단하나'); plt.tight_layout(); plt.savefig('out/fig3_importance.png',dpi=160); plt.close()
fig,ax=plt.subplots(figsize=(5.2,3.2)); nm=['격자 분할\n(엄격)','무작위 분할','격자, 이웃 통계 제외','격자, 이웃 통계만']; vv=[r['부스팅 (격자)']['auc'],r['부스팅 (무작위 분할)']['auc'],r['부스팅: 이웃 통계 제외']['auc'],r['부스팅: 이웃 통계만']['auc']]
ax.bar(nm,vv,color=['#1f5fbf','#7fa7d9','#7fa7d9','#b0b0b0']); ax.set_ylim(0.45,1)
for i,v in enumerate(vv): ax.text(i,v+0.008,f'{v:.3f}',ha='center')
ax.set_ylabel('AUC'); ax.set_title('검증 방식과 입력을 바꿔 보면'); plt.tight_layout(); plt.savefig('out/fig4_ablation.png',dpi=160); plt.close()
